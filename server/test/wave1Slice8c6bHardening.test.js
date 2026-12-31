import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import { validateUploadUrlOrDataUrl } from '../src/utils/templeConfig.js';
import superAdminRouter from '../src/routes/superAdmin.js';

describe('Wave 1 — Slice 8c-6b: superAdmin customization, users, billing, plans & secret redaction under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c6b_rls_${nonce}`;
  let tempTempleId;
  let tempDemoTempleId;
  let tempTempleSlug;
  let tempDemoSlug;
  let tempSubId;
  let tempInvId;
  let tempPlanId;
  let tempGrantId;
  const createdUserIds = [];
  const createdSessionIds = [];
  const createdIdemKeys = [];
  let superUser;
  let otherSuperUser;
  let financeUser;
  let templeAdminUser;
  let tokens = {};

  async function reqJson(method, urlPath, { token, body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8c6b] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    tempTempleSlug = `s8c6b-live-${nonce}`.toLowerCase();
    tempDemoSlug = `s8c6b-demo-${nonce}`.toLowerCase();

    const t1 = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, payment_settings, temple_settings)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified', $3::jsonb, '{}'::jsonb)
       RETURNING id`,
      [`S8c6b Temp Live ${nonce}`, tempTempleSlug, JSON.stringify({ provider: 'razorpay', mode: 'live', key_id: 'rzp_test_1', secret_encrypted: 'iv:tag:cipher_secret_value', upi_id: 'test@upi', display_upi: true })]
    );
    tempTempleId = t1.rows[0].id;

    const t2 = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, payment_settings, temple_settings)
       VALUES ($1, $2, 'Shiva', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified', $3::jsonb, '{"demo_mode_enabled":true}'::jsonb)
       RETURNING id`,
      [`S8c6b Temp Demo ${nonce}`, tempDemoSlug, JSON.stringify({ provider: 'razorpay', mode: 'test', key_id: 'rzp_test_2', secret_encrypted: 'iv:tag:demo_secret_value', upi_id: 'demo@upi', display_upi: true })]
    );
    tempDemoTempleId = t2.rows[0].id;

    const mkUser = async (role, tid, label) => {
      const email = `s8c6b_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [tid, `S8c6b ${label} ${nonce}`, email, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    superUser = await mkUser('super_admin', null, 'sa1');
    otherSuperUser = await mkUser('super_admin', null, 'sa2');
    financeUser = await mkUser('platform_finance', null, 'pfin');
    templeAdminUser = await mkUser('temple_admin', tempTempleId, 'tadmin');

    tokens.sa = signToken(superUser, {}, '30m');
    tokens.pfin = signToken(financeUser, {}, '30m');

    // Seed formula-injection rows on tempDemoTempleId (never touch live temple 1!)
    await pool.query(
      `INSERT INTO devotees (temple_id, full_name, phone, email)
       VALUES ($1, '=cmd|''/C calc''!A0', '+1+1', '@SUM(A1)')`,
      [tempDemoTempleId]
    );
    await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, status)
       VALUES ($1, $2, '+1+1', '9000600001', 'Demo Seva', CURRENT_DATE, '07:00 AM', 101.00, 'UPI', 'pending')`,
      [tempDemoTempleId, `S86B-${nonce.slice(-4)}`]
    );
    await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, cause, amount, payment_method, is_anonymous)
       VALUES ($1, $2, 'Demo Donor', 'Annadhanam', 501.00, 'UPI', FALSE)`,
      [tempDemoTempleId, `S86B-D-${nonce.slice(-4)}`]
    );
    await pool.query(
      `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
       VALUES ($1, CURRENT_DATE, 'income', 'Donations', 'Demo Ledger', $2, 501.00, 'UPI', 'reconciled')`,
      [tempDemoTempleId, `S86B-L-${nonce.slice(-4)}`]
    );

    // Seed subscription + paid invoice on tempTempleId
    const subRes = await pool.query(
      `INSERT INTO temple_subscriptions (temple_id, plan_id, billing_cycle, status, amount, end_date)
       VALUES ($1, 1, 'monthly', 'active', 1000.00, CURRENT_DATE + 10) RETURNING id`,
      [tempTempleId]
    );
    tempSubId = subRes.rows[0].id;
    const invRes = await pool.query(
      `INSERT INTO platform_invoices (invoice_no, temple_id, subscription_id, subtotal, amount, status, paid_at)
       VALUES ($1, $2, $3, 1000.00, 1000.00, 'paid', NOW()) RETURNING id`,
      [`INV-S86B-${nonce.slice(-6)}`, tempTempleId, tempSubId]
    );
    tempInvId = invRes.rows[0].id;

    // Seed an active session to confirm GET /sessions masks jti
    const rawJti = `secret-jti-${nonce}`;
    const sRes = await pool.query(
      `INSERT INTO user_sessions (jti, user_id, user_email, user_role, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour') RETURNING id`,
      [rawJti, superUser.id, superUser.email, superUser.role]
    );
    createdSessionIds.push(sRes.rows[0].id);

    // Seed an approved OTP-verified support_grants row (maker != checker) for tempTempleId
    const gRes = await pool.query(
      `INSERT INTO support_grants (temple_id, reason, approved_by, assigned_exec_id, otp_verified_at, finance_locked, expires_at)
       VALUES ($1, 'S8c6b approved grant', $2, $3, NOW(), TRUE, NOW() + INTERVAL '30 minutes') RETURNING id`,
      [tempTempleId, otherSuperUser.id, superUser.id]
    );
    tempGrantId = gRes.rows[0].id;

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    for (const sig of [
      'auth_lookup_user_by_email(TEXT)',
      'auth_lookup_refresh_token(TEXT)',
      'auth_lookup_session_by_jti(TEXT)',
      'auth_lookup_temple_status(INT)',
      'public_lookup_temple_by_slug(TEXT)',
      'public_list_verified_temples()',
      'auth_log_failed_login(TEXT, TEXT, TEXT)',
      'touch_temple_activity(INT)',
      'public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)',
      'increment_festival_registered_count(INT, INT, INT)',
    ]) {
      await pool.query(`GRANT EXECUTE ON FUNCTION public.${sig} TO ${rlsRole}`);
    }

    origConnect = pool.connect.bind(pool);
    origQuery = pool.query.bind(pool);

    pool.connect = async (...args) => {
      if (typeof args[0] === 'function') return origConnect(...args);
      const client = await origConnect(...args);
      const rawClientQuery = client.query.bind(client);
      const rawRelease = client.release.bind(client);
      client.query = async (text, params) => {
        const res = await rawClientQuery(text, params);
        if (typeof text === 'string' && text.trim().toUpperCase() === 'BEGIN') {
          await rawClientQuery(`SET LOCAL ROLE ${rlsRole}`);
        }
        return res;
      };
      client.release = (err) => {
        client.query = rawClientQuery;
        client.release = rawRelease;
        return rawRelease(err);
      };
      return client;
    };

    pool.query = async (text, params) => {
      const client = await origConnect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        const res = await client.query(text, params);
        await client.query('COMMIT');
        return res;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api/super', superAdminRouter);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message, code: err.code || null });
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
      if (origQuery) pool.query = origQuery;

      if (createdIdemKeys.length > 0) {
        await pool.query(`DELETE FROM idempotency_keys WHERE idempotency_key = ANY($1::text[])`, [createdIdemKeys]).catch(() => {});
      }
      if (tempPlanId) {
        await pool.query(`DELETE FROM subscription_plans WHERE id = $1`, [tempPlanId]).catch(() => {});
      }
      if (tempGrantId) {
        await pool.query(`DELETE FROM support_grants WHERE id = $1`, [tempGrantId]).catch(() => {});
      }
      await pool.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::int[]) OR id = ANY($2::int[])`, [createdUserIds, createdSessionIds]).catch(() => {});
      await pool.query(`DELETE FROM platform_invoices WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      await pool.query(`DELETE FROM temple_subscriptions WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      await pool.query(`DELETE FROM ledger_entries WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      await pool.query(`DELETE FROM devotees WHERE temple_id = ANY($1::int[])`, [[tempTempleId, tempDemoTempleId]]).catch(() => {});
      if (createdUserIds.length > 0) {
        await pool.query(
          `DELETE FROM users u WHERE u.id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => {});
        await pool.query(`UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      }
      for (const tid of [tempTempleId, tempDemoTempleId]) {
        const del = await pool.query(
          `DELETE FROM temples t WHERE t.id = $1 AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
          [tid]
        ).catch(() => ({ rowCount: 0 }));
        if (del.rowCount === 0) {
          await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = $1`, [tid]).catch(() => {});
        }
      }
      console.log(`[wave1-slice8c6b] cleanup complete (temp temples ${tempTempleId}, ${tempDemoTempleId})`);

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
    }
    await closeDb();
  });

  it('superAdminCustomization: CSV formula neutralization, SVG XSS rejection, secret redaction & guarded reset-demo', async () => {
    assert.equal(validateUploadUrlOrDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(validateUploadUrlOrDataUrl('javascript:alert(1)'), false);
    assert.equal(validateUploadUrlOrDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(validateUploadUrlOrDataUrl('https://cdn.example.com/logo.png'), true);

    const svgRes = await reqJson('PUT', `/api/super/temples/${tempTempleId}/customization`, {
      token: tokens.sa,
      body: { branding: { logo_url: 'data:image/svg+xml;base64,PHN2Zz4=' } },
    });
    assert.equal(svgRes.status, 400);

    const putOk = await reqJson('PUT', `/api/super/temples/${tempTempleId}/customization`, {
      token: tokens.sa,
      body: { branding: { logo_url: 'https://cdn.example.com/safe.png' } },
    });
    assert.equal(putOk.status, 200);
    assert.equal(putOk.json.temple.payment_settings.secret_encrypted, undefined);
    assert.equal(putOk.json.temple.payment_settings.has_secret, true);

    const arch = await reqJson('POST', `/api/super/temples/${tempTempleId}/customization/archive`, {
      token: tokens.sa,
      body: { confirm_name: `S8c6b Temp Live ${nonce}`, reason: 'Testing redaction' },
    });
    assert.equal(arch.status, 200);
    assert.equal(arch.json.payment_settings.secret_encrypted, undefined);
    assert.equal(arch.json.payment_settings.has_secret, true);

    const rest = await reqJson('POST', `/api/super/temples/${tempTempleId}/customization/restore`, {
      token: tokens.sa,
    });
    assert.equal(rest.status, 200);
    assert.equal(rest.json.payment_settings.secret_encrypted, undefined);
    assert.equal(rest.json.payment_settings.has_secret, true);

    const exp = await reqJson('GET', `/api/super/temples/${tempDemoTempleId}/customization/export`, {
      token: tokens.sa,
    });
    assert.equal(exp.status, 200);
    assert.ok(exp.json.files['devotees.csv'].includes(`"'=cmd|'/C calc'!A0"`));
    assert.ok(exp.json.files['devotees.csv'].includes(`"'+1+1"`));
    assert.ok(exp.json.files['devotees.csv'].includes(`"'@SUM(A1)"`));

    // reset-demo: missing confirmation -> 400 CONFIRMATION_REQUIRED
    const noConf = await reqJson('POST', `/api/super/temples/${tempDemoTempleId}/customization/reset-demo`, {
      token: tokens.sa,
      body: {},
    });
    assert.equal(noConf.status, 400);
    assert.equal(noConf.json.code, 'CONFIRMATION_REQUIRED');

    // reset-demo: non-demo temple -> 403 DEMO_MODE_REQUIRED
    const nonDemo = await reqJson('POST', `/api/super/temples/${tempTempleId}/customization/reset-demo`, {
      token: tokens.sa,
      body: { confirm: true, confirm_slug: tempTempleSlug },
    });
    assert.equal(nonDemo.status, 403);
    assert.equal(nonDemo.json.code, 'DEMO_MODE_REQUIRED');

    // reset-demo: isolated demo temple -> reports exact rowCounts (all 4 protected tables = 0 under 0012/0013 RLS)
    const demoOk = await reqJson('POST', `/api/super/temples/${tempDemoTempleId}/customization/reset-demo`, {
      token: tokens.sa,
      body: { confirm_slug: tempDemoSlug },
    });
    assert.equal(demoOk.status, 200);
    assert.equal(demoOk.json.clearedCounts.bookings, 0);
    assert.equal(demoOk.json.clearedCounts.devotees, 0);
    assert.equal(demoOk.json.clearedCounts.donations, 0);
    assert.equal(demoOk.json.clearedCounts.ledger_entries, 0);
    assert.equal(demoOk.json.skippedTables.length, 4);

    const aud = await origQuery(
      `SELECT new_value FROM audit_logs WHERE temple_id = $1 AND action = 'temple.demo_data_reset' ORDER BY id DESC LIMIT 1`,
      [tempDemoTempleId]
    );
    assert.equal(aud.rows[0].new_value.clearedCounts.bookings, 0);
    assert.equal(aud.rows[0].new_value.clearedCounts.devotees, 0);
    assert.equal(aud.rows[0].new_value.clearedCounts.donations, 0);
    assert.equal(aud.rows[0].new_value.clearedCounts.ledger_entries, 0);
  });

  it('superAdminUsers: self-lockout blocked, raw jti masked, and legacy impersonation requires approved support_grant', async () => {
    const selfDemote = await reqJson('PATCH', `/api/super/users/${superUser.id}`, {
      token: tokens.sa,
      body: { role: 'read_only_auditor' },
    });
    assert.equal(selfDemote.status, 403);
    assert.equal(selfDemote.json.code, 'SELF_LOCKOUT_FORBIDDEN');

    const selfDeact = await reqJson('PATCH', `/api/super/users/${superUser.id}`, {
      token: tokens.sa,
      body: { is_active: false },
    });
    assert.equal(selfDeact.status, 403);
    assert.equal(selfDeact.json.code, 'SELF_LOCKOUT_FORBIDDEN');

    const sess = await reqJson('GET', '/api/super/sessions', { token: tokens.sa });
    assert.equal(sess.status, 200);
    const mine = sess.json.find((s) => s.id === createdSessionIds[0]);
    assert.ok(mine);
    assert.equal(mine.jti, undefined, 'raw jti must not be returned');
    assert.ok(mine.jti_preview?.endsWith('...'));

    // Legacy impersonation blocked without approved support_grant_id
    const legacyImp = await reqJson('POST', `/api/super/impersonate/${tempTempleId}`, {
      token: tokens.sa,
      body: { reason: 'No grant bypass attempt' },
    });
    assert.equal(legacyImp.status, 403);
    assert.equal(legacyImp.json.code, 'SUPPORT_GRANT_REQUIRED');

    // Approved OTP-verified support_grant works cleanly with finance_locked=true
    const grantImp = await reqJson('POST', `/api/super/impersonate/${tempTempleId}`, {
      token: tokens.sa,
      body: { reason: 'Approved support check', support_grant_id: tempGrantId, user_id: templeAdminUser.id },
    });
    assert.equal(grantImp.status, 200);
    assert.equal(grantImp.json.finance_locked, true);
    assert.equal(grantImp.json.support_grant_id, tempGrantId);
  });

  it('superAdmin.js redacts payment_settings on PATCH; Billing validates refund bounds & idempotency; Plans enforces can_create', async () => {
    const tPatch = await reqJson('PATCH', `/api/super/temples/${tempTempleId}`, {
      token: tokens.sa,
      body: { city: 'Coimbatore' },
    });
    assert.equal(tPatch.status, 200);
    assert.equal(tPatch.json.payment_settings.secret_encrypted, undefined);
    assert.equal(tPatch.json.payment_settings.has_secret, true);

    // Billing refund validation
    for (const badAmt of [-10, 'abc', 10.123, 1500]) {
      const r = await reqJson('POST', `/api/super/invoices/${tempInvId}/refund`, {
        token: tokens.sa,
        body: { refund_amount: badAmt, refund_reason: 'Invalid' },
      });
      assert.equal(r.status, 422, `refund_amount=${badAmt} must return 422`);
    }

    const idemKey = `s8c6b-ref-${nonce}`;
    createdIdemKeys.push(idemKey);
    const r1 = await reqJson('POST', `/api/super/invoices/${tempInvId}/refund`, {
      token: tokens.sa,
      headers: { 'idempotency-key': idemKey },
      body: { refund_amount: 400.5, refund_reason: 'Partial refund' },
    });
    assert.equal(r1.status, 200);
    assert.equal(Number(r1.json.refund_amount), 400.5);

    // Same idempotency key replays cleanly without double-refunding
    const rReplay = await reqJson('POST', `/api/super/invoices/${tempInvId}/refund`, {
      token: tokens.sa,
      headers: { 'idempotency-key': idemKey },
      body: { refund_amount: 400.5, refund_reason: 'Partial refund' },
    });
    assert.equal(rReplay.status, 200);
    assert.equal(rReplay.headers.get('x-idempotency-replayed'), 'true');

    // Different request (no key) against already-refunded invoice -> 409
    const rDup = await reqJson('POST', `/api/super/invoices/${tempInvId}/refund`, {
      token: tokens.sa,
      body: { refund_amount: 100, refund_reason: 'Duplicate' },
    });
    assert.equal(rDup.status, 409);
    assert.equal(rDup.json.code, 'INVOICE_ALREADY_REFUNDED');

    // Plans: platform_finance lacks Plans.can_create -> 403; super_admin -> 201
    const pDenied = await reqJson('POST', '/api/super/plans', {
      token: tokens.pfin,
      body: { name: `Denied Plan ${nonce}`, price_monthly: 500, price_yearly: 5000 },
    });
    assert.equal(pDenied.status, 403);

    const pOk = await reqJson('POST', '/api/super/plans', {
      token: tokens.sa,
      body: { name: `S8c6b Plan ${nonce}`, price_monthly: 500, price_yearly: 5000 },
    });
    assert.equal(pOk.status, 201);
    tempPlanId = pOk.json.id;
  });
});
