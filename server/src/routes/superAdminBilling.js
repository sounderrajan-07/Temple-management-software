import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requirePlatformPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { allocateInvoiceNumber, getBillingSettings, runSubscriptionLifecycle } from '../utils/lifecycle.js';

const router = express.Router();

// Enforce Billing permissions on all /subscriptions, /invoices, and /revenue routes
router.use(['/subscriptions', '/subscriptions/*', '/invoices', '/invoices/*', '/revenue'], (req, res, next) => {
  const action = req.method === 'GET' ? 'can_view' : 'can_edit';
  return requirePlatformPermission('Billing', action)(req, res, next);
});

// GET /api/super/subscriptions — Operations list + Action Queue
router.get('/subscriptions', async (req, res, next) => {
  try {
    const { status = '', plan_id = '', expiring_within = '', payment_failed = '', is_free_pilot = '', q = '' } = req.query;
    const conditions = [];
    const params = [];

    if (status) {
      params.push(status);
      conditions.push(`ts.status = $${params.length}`);
    }
    if (plan_id) {
      params.push(Number(plan_id));
      conditions.push(`ts.plan_id = $${params.length}`);
    }
    if (expiring_within) {
      params.push(Number(expiring_within));
      conditions.push(`ts.end_date IS NOT NULL AND ts.end_date <= (CURRENT_DATE + ($${params.length} * INTERVAL '1 day')) AND ts.end_date >= CURRENT_DATE`);
    }
    if (payment_failed === 'true') {
      conditions.push(`ts.payment_failed = TRUE`);
    }
    if (is_free_pilot === 'true') {
      conditions.push(`ts.is_free_pilot = TRUE`);
    }
    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(t.name ILIKE $${params.length} OR t.city ILIKE $${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const listRes = await client.query(
        `SELECT ts.*, t.name AS temple_name, t.city, t.state, t.country, t.status AS temple_status,
                t.receipt_tax_settings, sp.name AS plan_name, sp.price_monthly, sp.price_yearly
         FROM temple_subscriptions ts
         JOIN temples t ON t.id = ts.temple_id
         LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
         ${whereClause}
         ORDER BY ts.id DESC`,
        params
      );
      const queueRes = await client.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active' AND end_date IS NOT NULL AND end_date <= CURRENT_DATE + INTERVAL '7 days' AND end_date >= CURRENT_DATE)::int AS expiring_soon,
          COUNT(*) FILTER (WHERE status = 'grace')::int AS grace_ending,
          COUNT(*) FILTER (WHERE payment_failed = TRUE)::int AS failed_payments,
          COUNT(*) FILTER (WHERE status = 'trial')::int AS trials_ending
        FROM temple_subscriptions
      `);
      return { items: listRes.rows, actionQueue: queueRes.rows[0] };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/run-lifecycle
// runSubscriptionLifecycle() manages its own withTenantContext({ roleScope: 'platform' }) transaction.
router.post('/subscriptions/run-lifecycle', async (req, res, next) => {
  try {
    const summary = await runSubscriptionLifecycle({ req });
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/subscriptions/:id — Update end_date, grace_days, status
router.patch('/subscriptions/:id', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const { end_date, grace_days, status, payment_failed } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE temple_subscriptions
         SET end_date = COALESCE($1::date, end_date),
             grace_days = COALESCE($2, grace_days),
             status = COALESCE($3, status),
             payment_failed = COALESCE($4, payment_failed)
         WHERE id = $5 RETURNING *`,
        [end_date || null, grace_days !== undefined ? Number(grace_days) : null, status || null, payment_failed ?? null, subId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/renew — Record manual payment, extend, generate invoice, reactivate if suspended
router.post('/subscriptions/:id/renew', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const { amount, payment_mode = 'UPI', payment_ref = '', payment_date, billing_cycle } = req.body;
    const pool = await getPgPool();

    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const subRes = await client.query(
        `SELECT ts.*, t.receipt_tax_settings, t.status AS temple_status
         FROM temple_subscriptions ts JOIN temples t ON t.id = ts.temple_id
         WHERE ts.id = $1`,
        [subId]
      );
      const sub = subRes.rows[0];
      if (!sub) return { status: 404, body: { error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' } };

      const payAmt = Number(amount ?? sub.amount ?? 0);
      if (payAmt < 0) return { status: 400, body: { error: 'Invalid payment amount' } };

      const cycle = billing_cycle || sub.billing_cycle || 'monthly';
      const monthsToAdd = cycle === 'yearly' ? 12 : 1;

      const baseDateRes = await client.query(
        `SELECT GREATEST(COALESCE($1::date, CURRENT_DATE), CURRENT_DATE) AS base_dt`,
        [sub.end_date]
      );
      const nextEndRes = await client.query(
        `SELECT ($1::date + ($2 || ' months')::interval)::date AS next_end`,
        [baseDateRes.rows[0].base_dt, String(monthsToAdd)]
      );
      const nextEndDate = nextEndRes.rows[0].next_end;

      const { rows: updatedSub } = await client.query(
        `UPDATE temple_subscriptions
         SET status = 'active',
             billing_cycle = $1,
             amount = $2,
             payment_failed = FALSE,
             end_date = $3,
             last_payment_at = COALESCE($4::timestamptz, NOW()),
             last_payment_mode = $5,
             last_payment_ref = $6
         WHERE id = $7 RETURNING *`,
        [cycle, payAmt, nextEndDate, payment_date || null, payment_mode, payment_ref, subId]
      );

      if (sub.temple_status === 'suspended' || sub.temple_status === 'inactive') {
        await client.query(
          `UPDATE temples SET status = 'verified', suspended_reason = NULL, suspended_at = NULL, suspension_type = NULL WHERE id = $1`,
          [sub.temple_id]
        );
      }

      const taxCfg = sub.receipt_tax_settings || {};
      const gstPct = taxCfg.enable_gst ? Number(taxCfg.default_tax_pct || 0) : 0;
      const gstAmount = gstPct > 0 ? Math.round((payAmt * gstPct) / (100 + gstPct)) : 0;
      const subtotal = payAmt - gstAmount;
      const invNo = await allocateInvoiceNumber({ client });

      const { rows: invRows } = await client.query(
        `INSERT INTO platform_invoices (
           invoice_no, temple_id, subscription_id, subtotal, gst_pct, gst_amount, amount,
           status, payment_mode, payment_ref, paid_at, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'paid', $8, $9, COALESCE($10::timestamptz, NOW()), $11)
         RETURNING *`,
        [
          invNo,
          sub.temple_id,
          subId,
          subtotal,
          gstPct,
          gstAmount,
          payAmt,
          payment_mode,
          payment_ref || null,
          payment_date || null,
          `Renewal (${cycle}) via ${payment_mode}`,
        ]
      );

      await writeAuditLog(
        req,
        {
          action: 'subscription.renewed_manual_payment',
          entityType: 'subscription',
          entityId: subId,
          templeId: sub.temple_id,
          oldValue: { status: sub.status, end_date: sub.end_date },
          newValue: { status: 'active', end_date: nextEndDate, amount: payAmt, payment_mode, invoice_no: invNo },
        },
        { client, rethrow: true }
      );

      return { status: 200, body: { subscription: updatedSub[0], invoice: invRows[0] } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/extend-trial
router.post('/subscriptions/:id/extend-trial', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const days = Number(req.body.days || 7);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM temple_subscriptions WHERE id = $1`, [subId]);
      const oldSub = oldRes.rows[0];
      if (!oldSub) return null;

      const { rows } = await client.query(
        `UPDATE temple_subscriptions
         SET status = 'trial',
             trial_days = trial_days + $1,
             end_date = (COALESCE(end_date, CURRENT_DATE) + ($2 || ' days')::interval)::date
         WHERE id = $3 RETURNING *`,
        [days, String(days), subId]
      );

      await writeAuditLog(
        req,
        {
          action: 'subscription.trial_extended',
          entityType: 'subscription',
          entityId: subId,
          templeId: oldSub.temple_id,
          oldValue: { end_date: oldSub.end_date, trial_days: oldSub.trial_days },
          newValue: { end_date: rows[0].end_date, trial_days: rows[0].trial_days },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/add-grace
router.post('/subscriptions/:id/add-grace', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const days = Number(req.body.days || 7);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM temple_subscriptions WHERE id = $1`, [subId]);
      const oldSub = oldRes.rows[0];
      if (!oldSub) return null;

      const { rows } = await client.query(
        `UPDATE temple_subscriptions SET grace_days = grace_days + $1 WHERE id = $2 RETURNING *`,
        [days, subId]
      );

      await writeAuditLog(
        req,
        {
          action: 'subscription.grace_added',
          entityType: 'subscription',
          entityId: subId,
          templeId: oldSub.temple_id,
          oldValue: { grace_days: oldSub.grace_days },
          newValue: { grace_days: rows[0].grace_days },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/change-plan
router.post('/subscriptions/:id/change-plan', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const { plan_id, billing_cycle = 'monthly', effective_mode = 'immediate', proration_note = '' } = req.body;
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM temple_subscriptions WHERE id = $1`, [subId]);
      const oldSub = oldRes.rows[0];
      if (!oldSub) return { status: 404, body: { error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' } };

      const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1`, [Number(plan_id)]);
      const plan = planRes.rows[0];
      if (!plan) return { status: 404, body: { error: 'Plan not found', code: 'RESOURCE_NOT_FOUND' } };

      const newAmt = billing_cycle === 'yearly' ? Number(plan.price_yearly) : Number(plan.price_monthly);
      const { rows } = await client.query(
        `UPDATE temple_subscriptions
         SET plan_id = $1, billing_cycle = $2, amount = $3,
             notes = COALESCE($4, notes)
         WHERE id = $5 RETURNING *`,
        [Number(plan_id), billing_cycle, newAmt, proration_note || `Changed (${effective_mode})`, subId]
      );

      if (effective_mode === 'immediate') {
        await client.query(`UPDATE temples SET plan_id = $1 WHERE id = $2`, [Number(plan_id), oldSub.temple_id]);
      }

      await writeAuditLog(
        req,
        {
          action: 'subscription.plan_changed',
          entityType: 'subscription',
          entityId: subId,
          templeId: oldSub.temple_id,
          oldValue: { plan_id: oldSub.plan_id, amount: oldSub.amount },
          newValue: { plan_id: Number(plan_id), amount: newAmt, effective_mode, proration_note },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: rows[0] };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/pause | cancel | reactivate
router.post('/subscriptions/:id/pause', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(`UPDATE temple_subscriptions SET status = 'paused' WHERE id = $1 RETURNING *`, [subId]);
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        { action: 'subscription.paused', entityType: 'subscription', entityId: subId, templeId: rows[0].temple_id },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/subscriptions/:id/cancel', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const { reason = '', end_of_period = true } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE temple_subscriptions
         SET status = CASE WHEN $1::boolean THEN status ELSE 'cancelled' END,
             cancel_at_period_end = $1::boolean,
             cancel_reason = $2
         WHERE id = $3 RETURNING *`,
        [Boolean(end_of_period), reason, subId]
      );
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        {
          action: 'subscription.cancelled',
          entityType: 'subscription',
          entityId: subId,
          templeId: rows[0].temple_id,
          newValue: { reason, end_of_period },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/subscriptions/:id/reactivate', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE temple_subscriptions SET status = 'active', cancel_at_period_end = FALSE, payment_failed = FALSE WHERE id = $1 RETURNING *`,
        [subId]
      );
      if (!rows[0]) return null;
      await client.query(
        `UPDATE temples SET status = 'verified', suspended_reason = NULL, suspended_at = NULL, suspension_type = NULL WHERE id = $1`,
        [rows[0].temple_id]
      );
      await writeAuditLog(
        req,
        { action: 'subscription.reactivated', entityType: 'subscription', entityId: subId, templeId: rows[0].temple_id },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/generate-invoice
router.post('/subscriptions/:id/generate-invoice', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const subRes = await client.query(
        `SELECT ts.*, t.receipt_tax_settings FROM temple_subscriptions ts JOIN temples t ON t.id = ts.temple_id WHERE ts.id = $1`,
        [subId]
      );
      const sub = subRes.rows[0];
      if (!sub) return null;

      const base = Number(sub.amount || 0);
      const taxCfg = sub.receipt_tax_settings || {};
      const gstPct = taxCfg.enable_gst ? Number(taxCfg.default_tax_pct || 0) : 0;
      const gstAmount = gstPct > 0 ? Math.round((base * gstPct) / 100) : 0;
      const total = base + gstAmount;
      const invNo = await allocateInvoiceNumber({ client });

      const { rows } = await client.query(
        `INSERT INTO platform_invoices (invoice_no, temple_id, subscription_id, subtotal, gst_pct, gst_amount, amount, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 'Generated subscription invoice') RETURNING *`,
        [invNo, sub.temple_id, subId, base, gstPct, gstAmount, total]
      );

      await writeAuditLog(
        req,
        {
          action: 'invoice.generated',
          entityType: 'invoice',
          entityId: rows[0].id,
          templeId: sub.temple_id,
          newValue: { invoice_no: invNo, amount: total, gstAmount },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });

    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/subscriptions/:id/send-reminder
router.post('/subscriptions/:id/send-reminder', async (req, res, next) => {
  try {
    const subId = Number(req.params.id);
    const pool = await getPgPool();
    const found = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const subRes = await client.query(
        `SELECT ts.*, t.name AS temple_name, t.phone, t.email FROM temple_subscriptions ts JOIN temples t ON t.id = ts.temple_id WHERE ts.id = $1`,
        [subId]
      );
      const sub = subRes.rows[0];
      if (!sub) return false;

      await client.query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'Email', 'payment_link_reminder', $4, 'delivered')`,
        [sub.temple_id, sub.temple_name, sub.phone || sub.email || 'Admin', `Payment reminder for ₹${sub.amount} (${sub.billing_cycle}) subscription.`]
      );

      await writeAuditLog(
        req,
        { action: 'subscription.reminder_sent', entityType: 'subscription', entityId: subId, templeId: sub.temple_id },
        { client, rethrow: true }
      );
      return true;
    });
    if (!found) return res.status(404).json({ error: 'Subscription not found', code: 'RESOURCE_NOT_FOUND' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Invoices List & Actions
router.get('/invoices', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`
        SELECT pi.*, t.name AS temple_name, t.city, t.state, t.country, t.receipt_tax_settings
        FROM platform_invoices pi
        JOIN temples t ON t.id = pi.temple_id
        ORDER BY pi.created_at DESC, pi.id DESC
      `);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/invoices/:id/mark-paid', async (req, res, next) => {
  try {
    const invId = Number(req.params.id);
    const { payment_mode = 'UPI', payment_ref = '' } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE platform_invoices SET status = 'paid', payment_mode = $1, payment_ref = $2, paid_at = NOW() WHERE id = $3 RETURNING *`,
        [payment_mode, payment_ref, invId]
      );
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        { action: 'invoice.marked_paid', entityType: 'invoice', entityId: invId, templeId: rows[0].temple_id, newValue: { payment_mode, payment_ref } },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Invoice not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/invoices/:id/mark-unpaid', async (req, res, next) => {
  try {
    const invId = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE platform_invoices SET status = 'unpaid', paid_at = NULL WHERE id = $1 RETURNING *`,
        [invId]
      );
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        { action: 'invoice.marked_unpaid', entityType: 'invoice', entityId: invId, templeId: rows[0].temple_id },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Invoice not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/invoices/:id/refund', async (req, res, next) => {
  try {
    const invId = Number(req.params.id);
    const { refund_amount, refund_reason = '' } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM platform_invoices WHERE id = $1`, [invId]);
      const inv = oldRes.rows[0];
      if (!inv) return null;

      const refAmt = Number(refund_amount ?? inv.amount);
      const { rows } = await client.query(
        `UPDATE platform_invoices SET status = 'refunded', refund_amount = $1, refund_reason = $2, refunded_at = NOW() WHERE id = $3 RETURNING *`,
        [refAmt, refund_reason, invId]
      );
      await writeAuditLog(
        req,
        {
          action: 'invoice.refunded',
          entityType: 'invoice',
          entityId: invId,
          templeId: inv.temple_id,
          newValue: { refund_amount: refAmt, refund_reason },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Invoice not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// GET /api/super/revenue — Real DB-computed MRR, ARR, Collections, Breakups
router.get('/revenue', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const { activeSubsRes, paidInvRes, dueRes, churnRes, billingCfg } = await withTenantContext(
      pool,
      tenantContextFromReq(req),
      async (client) => {
        const aRes = await client.query(`
          SELECT ts.id, ts.temple_id, t.name AS temple_name, t.country, sp.name AS plan_name,
                 ts.billing_cycle, ts.amount, ts.is_free_pilot
          FROM temple_subscriptions ts
          JOIN temples t ON t.id = ts.temple_id
          LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
          WHERE ts.status = 'active' AND ts.is_free_pilot = FALSE
        `);
        const pRes = await client.query(`
          SELECT pi.*, t.name AS temple_name, t.country, sp.name AS plan_name
          FROM platform_invoices pi
          JOIN temples t ON t.id = pi.temple_id
          LEFT JOIN temple_subscriptions ts ON ts.id = pi.subscription_id
          LEFT JOIN subscription_plans sp ON sp.id = COALESCE(ts.plan_id, t.plan_id)
          WHERE pi.status IN ('paid', 'refunded')
          ORDER BY pi.paid_at DESC NULLS LAST, pi.created_at DESC
        `);
        const dRes = await client.query(`
          SELECT ts.id, ts.temple_id, t.name AS temple_name, ts.end_date, ts.amount, sp.name AS plan_name
          FROM temple_subscriptions ts
          JOIN temples t ON t.id = ts.temple_id
          LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
          WHERE ts.status IN ('active', 'grace') AND ts.end_date IS NOT NULL
            AND ts.end_date <= CURRENT_DATE + INTERVAL '30 days'
        `);
        const cRes = await client.query(`
          SELECT ts.id, ts.temple_id, t.name AS temple_name, ts.status, ts.cancel_reason
          FROM temple_subscriptions ts
          JOIN temples t ON t.id = ts.temple_id
          WHERE ts.status IN ('cancelled', 'expired', 'suspended')
        `);
        const bCfg = await getBillingSettings({ client });
        return { activeSubsRes: aRes, paidInvRes: pRes, dueRes: dRes, churnRes: cRes, billingCfg: bCfg };
      }
    );

    const mrrCalculation = activeSubsRes.rows.map((s) => {
      const raw = Number(s.amount || 0);
      const monthlyEq = s.billing_cycle === 'yearly' ? Math.round((raw / 12) * 100) / 100 : raw;
      return {
        subscription_id: s.id,
        temple_id: s.temple_id,
        temple_name: s.temple_name,
        plan_name: s.plan_name || 'Custom',
        billing_cycle: s.billing_cycle,
        raw_amount: raw,
        monthly_equivalent: monthlyEq,
      };
    });

    const mrr = Math.round(mrrCalculation.reduce((sum, r) => sum + r.monthly_equivalent, 0) * 100) / 100;
    const arr = Math.round(mrr * 12 * 100) / 100;

    const nowMonth = new Date().toISOString().slice(0, 7);
    const collectionsThisMonthList = paidInvRes.rows.filter(
      (i) => i.paid_at && new Date(i.paid_at).toISOString().slice(0, 7) === nowMonth
    );
    const collectionsThisMonth = collectionsThisMonthList.reduce(
      (sum, i) => sum + (Number(i.amount || 0) - Number(i.refund_amount || 0)),
      0
    );

    const planMap = {};
    for (const r of mrrCalculation) {
      if (!planMap[r.plan_name]) planMap[r.plan_name] = { plan_name: r.plan_name, active_subs: 0, mrr: 0, collected: 0 };
      planMap[r.plan_name].active_subs += 1;
      planMap[r.plan_name].mrr += r.monthly_equivalent;
    }
    for (const i of paidInvRes.rows) {
      const pName = i.plan_name || 'Other';
      if (!planMap[pName]) planMap[pName] = { plan_name: pName, active_subs: 0, mrr: 0, collected: 0 };
      planMap[pName].collected += Number(i.amount || 0) - Number(i.refund_amount || 0);
    }

    const countryMap = {};
    for (const i of paidInvRes.rows) {
      const c = i.country || 'India';
      if (!countryMap[c]) countryMap[c] = { country: c, invoices: 0, collected: 0 };
      countryMap[c].invoices += 1;
      countryMap[c].collected += Number(i.amount || 0) - Number(i.refund_amount || 0);
    }

    const dailyMap = {};
    for (const i of paidInvRes.rows) {
      const dt = (i.paid_at || i.created_at) ? new Date(i.paid_at || i.created_at).toISOString().slice(0, 10) : null;
      if (!dt) continue;
      dailyMap[dt] = (dailyMap[dt] || 0) + (Number(i.amount || 0) - Number(i.refund_amount || 0));
    }
    const dailyCollections = Object.entries(dailyMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, amount]) => ({ date, amount }));

    res.json({
      definitions: {
        mrr: 'Sum of monthly-equivalent amounts of all active, non-pilot subscriptions (yearly ÷ 12).',
        arr: 'MRR × 12.',
        collectionsThisMonth: 'Net paid invoices (amount − refunds) with paid_at in the current calendar month.',
        renewalsDue: 'Active or grace subscriptions with end_date within the next 30 days.',
        churned: 'Subscriptions currently in cancelled, expired, or suspended status.',
      },
      kpis: {
        mrr,
        arr,
        collectionsThisMonth,
        renewalsDueCount: dueRes.rows.length,
        churnedCount: churnRes.rows.length,
      },
      mrrCalculation,
      collectionsThisMonthList,
      renewalsDueList: dueRes.rows,
      churnedList: churnRes.rows,
      planWise: Object.values(planMap),
      countryWise: Object.values(countryMap),
      dailyCollections,
      billingSettings: billingCfg,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
