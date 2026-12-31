import { getPgPool, query } from '../db/pool.js';
import { withTenantContext } from '../db/tenantContext.js';
import { writeAuditLog } from './audit.js';

export async function getBillingSettings({ client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const { rows } = await exec(`SELECT value FROM platform_settings WHERE key = 'billing_settings'`);
  return (
    rows[0]?.value || {
      invoice_prefix: 'INV',
      next_invoice_number: 1001,
      reminder_days_before: 7,
      show_maintenance_on_suspended_site: false,
      maintenance_message: 'Temple portal is temporarily paused for billing renewal.',
    }
  );
}

/**
 * Allocates the next sequential platform invoice number (INV-YYYY-NNNN).
 * Callers MUST pass a transactional `client` (e.g., from withTenantContext)
 * so the transaction-scoped advisory lock holds until COMMIT/ROLLBACK and
 * prevents concurrent 23505 collisions on platform_invoices_invoice_no_key.
 */
export async function allocateInvoiceNumber({ client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  // Built-in Postgres advisory lock; callable by NOBYPASSRLS app_runtime roles.
  await exec(`SELECT pg_advisory_xact_lock(hashtext('platform_invoice_number'))`);

  const cfg = await getBillingSettings({ client });
  const prefix = cfg.invoice_prefix || 'INV';
  const year = new Date().getFullYear();
  const invPrefix = `${prefix}-${year}-`;

  // Guard against counter drift behind existing invoices (e.g., seeded INV-YYYY-1001..1003).
  const maxRes = await exec(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(invoice_no FROM '[0-9]+$') AS INTEGER)), 0) AS max_seq
     FROM platform_invoices
     WHERE invoice_no LIKE $1 AND invoice_no ~ ('^' || $2 || '[0-9]+$')`,
    [`${invPrefix}%`, invPrefix]
  );
  const maxExisting = Number(maxRes.rows[0]?.max_seq || 0);
  const cfgNum = Number(cfg.next_invoice_number || 1001);
  const num = Math.max(cfgNum, maxExisting + 1);
  const nextCfg = { ...cfg, next_invoice_number: num + 1 };
  await exec(
    `INSERT INTO platform_settings (key, value, updated_by, updated_at)
     VALUES ('billing_settings', $1::jsonb, 'system', NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(nextCfg)]
  );
  return `${invPrefix}${num}`;
}

/**
 * Internal server-initiated subscription lifecycle job.
 * Runs under explicit `roleScope: 'platform'` inside a single transaction client
 * so cross-tenant reads/updates and audit_logs inserts work under NOBYPASSRLS.
 */
export async function runSubscriptionLifecycle({ req = null } = {}) {
  const pool = await getPgPool();

  return withTenantContext(pool, { roleScope: 'platform' }, async (client) => {
    const cfgRes = await client.query(`SELECT value FROM platform_settings WHERE key = 'billing_settings'`);
    const cfg = cfgRes.rows[0]?.value || {
      invoice_prefix: 'INV',
      next_invoice_number: 1001,
      reminder_days_before: 7,
      show_maintenance_on_suspended_site: false,
      maintenance_message: 'Temple portal is temporarily paused for billing renewal.',
    };
    const reminderDays = Number(cfg.reminder_days_before || 7);

    const { rows: subs } = await client.query(`
      SELECT ts.*, t.name AS temple_name, t.email AS temple_email, t.phone AS temple_phone, t.status AS temple_status
      FROM temple_subscriptions ts
      JOIN temples t ON t.id = ts.temple_id
      WHERE ts.status IN ('trial', 'active', 'grace')
        AND ts.end_date IS NOT NULL
    `);

    const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const dayMs = 86400000;

    let movedToGrace = 0;
    let expired = 0;
    let suspended = 0;
    let remindersSent = 0;
    const details = [];

    for (const s of subs) {
      const endStr = new Date(s.end_date).toISOString().slice(0, 10);
      const endMs = new Date(endStr).getTime();
      const graceDays = Number(s.grace_days ?? 0);
      const graceEndMs = endMs + graceDays * dayMs;
      const daysLeft = Math.round((endMs - todayMs) / dayMs);

      if (s.status === 'trial' && endMs < todayMs) {
        await client.query(`UPDATE temple_subscriptions SET status = 'expired' WHERE id = $1`, [s.id]);
        expired++;
        details.push({ subscriptionId: s.id, templeId: s.temple_id, action: 'trial_expired' });
        await writeAuditLog(
          req,
          {
            action: 'subscription.trial_expired',
            entityType: 'subscription',
            entityId: s.id,
            templeId: s.temple_id,
            oldValue: { status: 'trial' },
            newValue: { status: 'expired' },
          },
          { client }
        );
        continue;
      }

      if ((s.status === 'active' || s.status === 'grace') && graceEndMs < todayMs) {
        await client.query(`UPDATE temple_subscriptions SET status = 'suspended', payment_failed = TRUE WHERE id = $1`, [s.id]);
        await client.query(
          `UPDATE temples
           SET status = 'suspended',
               suspension_type = 'payment',
               suspended_reason = 'Subscription expired (non-payment)',
               suspended_at = NOW()
           WHERE id = $1`,
          [s.temple_id]
        );
        suspended++;
        details.push({ subscriptionId: s.id, templeId: s.temple_id, action: 'suspended_non_payment' });
        await writeAuditLog(
          req,
          {
            action: 'subscription.lifecycle_suspended',
            entityType: 'subscription',
            entityId: s.id,
            templeId: s.temple_id,
            oldValue: { status: s.status, temple_status: s.temple_status },
            newValue: { status: 'suspended', temple_status: 'suspended', reason: 'Subscription expired (non-payment)' },
          },
          { client }
        );
        continue;
      }

      if (s.status === 'active' && endMs < todayMs && graceEndMs >= todayMs) {
        await client.query(`UPDATE temple_subscriptions SET status = 'grace' WHERE id = $1`, [s.id]);
        movedToGrace++;
        details.push({ subscriptionId: s.id, templeId: s.temple_id, action: 'moved_to_grace' });
        await writeAuditLog(
          req,
          {
            action: 'subscription.moved_to_grace',
            entityType: 'subscription',
            entityId: s.id,
            templeId: s.temple_id,
            oldValue: { status: 'active' },
            newValue: { status: 'grace', grace_days: graceDays },
          },
          { client }
        );
        continue;
      }

      if (daysLeft >= 0 && daysLeft <= reminderDays) {
        const existingReminder = await client.query(
          `SELECT id FROM notification_logs
           WHERE temple_id = $1 AND template_name = 'subscription_expiry_reminder'
             AND created_at::date = CURRENT_DATE`,
          [s.temple_id]
        );
        if (existingReminder.rows.length === 0) {
          await client.query(
            `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
             VALUES ($1, $2, $3, 'Email', 'subscription_expiry_reminder', $4, 'delivered')`,
            [
              s.temple_id,
              s.temple_name,
              s.temple_phone || s.temple_email || 'Admin',
              `Subscription expires in ${daysLeft} day(s) on ${endStr}. Please renew to avoid interruption.`,
            ]
          );
          remindersSent++;
        }
      }
    }

    return {
      checked: subs.length,
      movedToGrace,
      expired,
      suspended,
      remindersSent,
      details,
    };
  });
}
