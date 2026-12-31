import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { signToken } from '../src/middleware/auth.js';
import { allocateInvoiceNumber } from '../src/utils/lifecycle.js';
import operationsRouter from '../src/routes/operations.js';

describe('Wave 1 — Slice 8e-2: advisory-lock serialization for invoice & donation receipt numbers', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8e2_rls_${nonce}`;
  const tempPrefix = `T${nonce.slice(-4).toUpperCase()}`;

  let templeA;
  let staffA;
  let devA;
  let staffToken;
  let origBillingSettingRow = null;
  let expiredPendingId;

  const createdTempleIds = [];
  const createdUserIds = [];
  const createdInvoiceNos = [];
  const createdDonationIds = [];
  const createdLedgerRefs = [];

  async function reqJson(method, urlPath, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8e2] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const bRes = await pool.query(`SELECT value, updated_by FROM platform_settings WHERE key = 'billing_settings'`);
    origBillingSettingRow = bRes.rows[0] || null;

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, receipt_tax_settings, temple_settings)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified', $3::jsonb, $4::jsonb)
       RETURNING id`,
      [
        `S8E2 Temp A ${nonce}`,
        `s8e2-a-${nonce}`.toLowerCase(),
        JSON.stringify({ receipt_prefix: tempPrefix, next_receipt_number: 5001 }),
        JSON.stringify({ receipts_tax: { receipt_prefix: tempPrefix, next_receipt_number: 5001 } }),
      ]
    );
    templeA = ta.rows[0].id;
    createdTempleIds.push(templeA);

    const sRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'temple_admin', TRUE)
       RETURNING id, temple_id, role, full_name, email`,
      [templeA, `S8E2 Staff ${nonce}`, `s8e2_staff_${nonce}@example.test`]
    );
    staffA = sRes.rows[0];
    createdUserIds.push(staffA.id);
    staffToken = signToken(staffA);

    const dRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'devotee', TRUE)
       RETURNING id`,
      [templeA, `S8E2 Dev ${nonce}`, `s8e2_dev_${nonce}@example.test`]
    );
    devA = dRes.rows[0];
    createdUserIds.push(devA.id);

    // Expired pending donation for verifying delayed reconciliation + shared receipt lock.
    const pendRes = await pool.query(
      `INSERT INTO donations (
         temple_id, receipt_no, devotee_user_id, donor_name, cause, amount, payment_method,
         status, paid_at, payment_expires_at, is_80g, is_anonymous, show_on_donor_wall
       )
       VALUES ($1, $2, $3, 'Delayed UPI Donor', 'General', 301.00, 'UPI', 'pending', NULL, NOW() - INTERVAL '2 hours', TRUE, FALSE, FALSE)
       RETURNING id`,
      [templeA, `PEND-S8E2-${nonce.slice(-8).toUpperCase()}`, devA.id]
    );
    expiredPendingId = pendRes.rows[0].id;
    createdDonationIds.push(expiredPendingId);

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    for (const sig of [
      'auth_lookup_user_by_email(TEXT)',
      'auth_lookup_refresh_token(TEXT)',
      'auth_lookup_session_by_jti(TEXT)',
      'auth_lookup_temple_status(INT)',
      'public_lookup_temple_by_slug(TEXT)',
      'public_list_verified_temples()',
      'public_list_temple_priests(INT)',
      'auth_register_devotee(INT, TEXT, TEXT, TEXT, TEXT, TEXT)',
      'auth_log_failed_login(TEXT, TEXT, TEXT)',
      'touch_temple_activity(INT)',
      'public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)',
      'increment_festival_registered_count(INT, INT, INT)',
    ]) {
      await pool.query(`GRANT EXECUTE ON FUNCTION public.${sig} TO ${rlsRole}`);
    }

    origConnect = pool.connect.bind(pool);
    pool.connect = async (...args) => {
      if (typeof args[0] === 'function') return origConnect(...args);
      const client = await origConnect(...args);
      const rawQuery = client.query.bind(client);
      const rawRelease = client.release.bind(client);
      client.query = async (text, params) => {
        const res = await rawQuery(text, params);
        if (typeof text === 'string' && text.trim().toUpperCase() === 'BEGIN') {
          await rawQuery(`SET LOCAL ROLE ${rlsRole}`);
        }
        return res;
      };
      client.release = (err) => {
        client.query = rawQuery;
        client.release = rawRelease;
        return rawRelease(err);
      };
      return client;
    };

    const app = express();
    app.use(express.json());
    app.use('/api', operationsRouter);
    app.use((err, _req, res, _next) => {
      console.error('[wave1-slice8e2] error:', err);
      res.status(err.status || 500).json({ error: err.message || 'Server error' });
    });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (origConnect) pool.connect = origConnect;

      if (createdInvoiceNos.length) {
        await pool.query(`DELETE FROM platform_invoices WHERE invoice_no = ANY($1::text[])`, [createdInvoiceNos]).catch(() => {});
      }
      if (origBillingSettingRow) {
        await pool.query(
          `INSERT INTO platform_settings (key, value, updated_by, updated_at)
           VALUES ('billing_settings', $1::jsonb, $2, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [JSON.stringify(origBillingSettingRow.value), origBillingSettingRow.updated_by || 'system']
        ).catch(() => {});
      } else {
        await pool.query(`DELETE FROM platform_settings WHERE key = 'billing_settings'`).catch(() => {});
      }

      if (createdLedgerRefs.length) {
        await pool.query(
          `DELETE FROM ledger_entries WHERE temple_id = ANY($1::int[]) AND reference_code = ANY($2::text[])`,
          [createdTempleIds, createdLedgerRefs]
        ).catch(() => {});
      }
      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE id = ANY($1::int[])`, [createdDonationIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log('[wave1-slice8e2] audit_logs rows retained (append-only trg_audit_logs_immutable)');
    }
    await closeDb();
  });

  it('serializes concurrent allocateInvoiceNumber() calls under NOBYPASSRLS with zero 23505 collisions', async () => {
    const runOne = () =>
      withTenantContext(pool, { roleScope: 'platform' }, async (client) => {
        const invNo = await allocateInvoiceNumber({ client });
        await client.query(
          `INSERT INTO platform_invoices (invoice_no, temple_id, subtotal, gst_pct, gst_amount, amount, status, notes)
           VALUES ($1, $2, 100, 0, 0, 100, 'pending', 'S8E2 concurrency probe')`,
          [invNo, templeA]
        );
        return invNo;
      });

    const [inv1, inv2] = await Promise.all([runOne(), runOne()]);
    createdInvoiceNos.push(inv1, inv2);
    assert.notEqual(inv1, inv2, 'concurrent invoice allocations must produce distinct numbers');
    const n1 = Number(inv1.split('-').pop());
    const n2 = Number(inv2.split('-').pop());
    assert.equal(Math.abs(n1 - n2), 1, `expected consecutive sequence numbers, got ${inv1} and ${inv2}`);
  });

  it('serializes concurrent counter POST /donations and expired-pending PATCH /donations/:id/status receipt_no allocation', async () => {
    const [d1, d2, d3] = await Promise.all([
      reqJson('POST', '/api/donations', {
        token: staffToken,
        body: { donor_name: 'Concurrent A', cause: 'General', amount: 101, payment_method: 'Cash' },
      }),
      reqJson('POST', '/api/donations', {
        token: staffToken,
        body: { donor_name: 'Concurrent B', cause: 'General', amount: 102, payment_method: 'UPI' },
      }),
      reqJson('PATCH', `/api/donations/${expiredPendingId}/status`, {
        token: staffToken,
        body: { status: 'completed', payment_reference: 'UTR-DELAYED-8E2' },
      }),
    ]);

    assert.equal(d1.status, 201, JSON.stringify(d1.json));
    assert.equal(d2.status, 201, JSON.stringify(d2.json));
    assert.equal(d3.status, 200, JSON.stringify(d3.json));

    const rNos = [d1.json.donation.receipt_no, d2.json.donation.receipt_no, d3.json.donation.receipt_no];
    assert.equal(new Set(rNos).size, 3, `expected 3 distinct receipt numbers, got ${JSON.stringify(rNos)}`);
    for (const r of rNos) {
      assert.ok(r.startsWith(`${tempPrefix}-`), `expected prefix ${tempPrefix}-, got ${r}`);
      createdLedgerRefs.push(r);
    }
    createdDonationIds.push(d1.json.donation.id, d2.json.donation.id);

    const nums = rNos.map((r) => Number(r.split('-').pop())).sort((a, b) => a - b);
    assert.deepEqual(nums, [5001, 5002, 5003]);
    assert.equal(d3.json.donation.payment_reference, 'UTR-DELAYED-8E2');
    assert.equal(d3.json.donation.status, 'completed');
  });
});
