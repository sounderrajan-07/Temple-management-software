import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { signToken, requireAuth, requirePlatformRole } from '../src/middleware/auth.js';
import devoteePortalRouter from '../src/routes/devoteePortal.js';
import operationsRouter from '../src/routes/operations.js';
import superAdminDashboardRouter from '../src/routes/superAdminDashboard.js';

describe('Wave 1 — Migration 0017: donations.status & pending online devotee flow', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0017_rls_${nonce}`;

  let templeA;
  let templeB;
  let devA;
  let devB;
  let unassignedUser;
  let staffA;
  let staffB;
  let platformAdmin;
  let supportGrantAId;
  let tokens = {};

  let pendingDonateId;
  let pendingFailId;
  let pendingReceiptBeforeConfirm;
  let confirmedReceiptNo;
  let counterReceiptNo;
  let baseDonationVolume = 0;

  const createdTempleIds = [];
  const createdUserIds = [];
  const createdDonationIds = [];
  const createdLedgerRefs = [];
  const createdSupportGrantIds = [];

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
    console.log(`[wave1-m0017] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0017 Temp A ${nonce}`, `m0017-a-${nonce}`.toLowerCase()]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0017 Temp B ${nonce}`, `m0017-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const mkUser = async ({ role, templeId, label, phone = null }) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, role, full_name, email, phone`,
        [templeId, `M0017 ${label} ${nonce}`, `m0017_${label}_${nonce}@example.test`, phone, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    devA = await mkUser({ role: 'devotee', templeId: templeA, label: 'devA', phone: '9444700001' });
    devB = await mkUser({ role: 'devotee', templeId: templeA, label: 'devB', phone: '9444700002' });
    unassignedUser = await mkUser({ role: 'devotee', templeId: null, label: 'unassigned' });
    staffA = await mkUser({ role: 'temple_admin', templeId: templeA, label: 'staffA' });
    staffB = await mkUser({ role: 'temple_admin', templeId: templeB, label: 'staffB' });
    platformAdmin = await mkUser({ role: 'super_admin', templeId: null, label: 'super' });

    const grantRes = await pool.query(
      `INSERT INTO support_grants (temple_id, approved_by, assigned_exec_id, reason, finance_locked, otp_verified_at, expires_at)
       VALUES ($1, $2, $3, 'M0017 finance lock check', TRUE, NOW(), NOW() + INTERVAL '1 hour')
       RETURNING id`,
      [templeA, staffA.id, platformAdmin.id]
    );
    supportGrantAId = grantRes.rows[0].id;
    createdSupportGrantIds.push(supportGrantAId);

    tokens.devA = signToken(devA);
    tokens.devB = signToken(devB);
    tokens.unassigned = signToken(unassignedUser);
    tokens.staffA = signToken(staffA);
    tokens.staffB = signToken(staffB);
    tokens.platform = signToken(platformAdmin);
    tokens.supportGrant = signToken(staffA, {
      impersonated_by: platformAdmin.email,
      support_grant_id: supportGrantAId,
    });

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
    app.use('/api/devotee', devoteePortalRouter);
    app.use('/api/super', requireAuth, requirePlatformRole, superAdminDashboardRouter);
    app.use('/api', operationsRouter);
    app.use((err, _req, res, _next) => {
      console.error('[wave1-m0017] error:', err);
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

      if (createdLedgerRefs.length) {
        await pool.query(
          `DELETE FROM ledger_entries WHERE temple_id = ANY($1::int[]) AND reference_code = ANY($2::text[])`,
          [createdTempleIds, createdLedgerRefs]
        ).catch(() => {});
      }
      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE id = ANY($1::int[])`, [createdDonationIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM devotee_profiles WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM support_grants WHERE id = ANY($1::int[])`, [createdSupportGrantIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log('[wave1-m0017] audit_logs rows retained (append-only trg_audit_logs_immutable)');
    }
    await closeDb();
  });

  it('enforces auth, support grant finance lock, temple assignment, and strict amount validation on initiate', async () => {
    const unauth = await reqJson('POST', '/api/devotee/donations/initiate', {
      body: { amount: 501 },
    });
    assert.equal(unauth.status, 401);

    const locked = await reqJson('POST', '/api/devotee/donations/initiate', {
      token: tokens.supportGrant,
      body: { amount: 501 },
    });
    assert.equal(locked.status, 403);
    assert.equal(locked.json.code, 'SUPPORT_FINANCE_LOCKED');

    const unassigned = await reqJson('POST', '/api/devotee/donations/initiate', {
      token: tokens.unassigned,
      body: { amount: 501 },
    });
    assert.equal(unassigned.status, 403);
    assert.equal(unassigned.json.code, 'TEMPLE_ASSIGNMENT_REQUIRED');

    for (const badAmount of [0, -10, 12.345, 'abc']) {
      const r = await reqJson('POST', '/api/devotee/donations/initiate', {
        token: tokens.devA,
        body: { amount: badAmount },
      });
      assert.equal(r.status, 422, `expected 422 for amount=${JSON.stringify(badAmount)}`);
      assert.equal(r.json.code, 'INVALID_AMOUNT');
    }
  });

  it('initiates pending donation under NOBYPASSRLS, hides it from donor wall/revenue, and blocks DB tampering', async () => {
    const beforeDash = await reqJson('GET', '/api/super/dashboard', { token: tokens.platform });
    assert.equal(beforeDash.status, 200, JSON.stringify(beforeDash.json));
    baseDonationVolume = Number(beforeDash.json.kpis?.donationVolume || beforeDash.json.donationVolume || 0);

    const initRes = await reqJson('POST', '/api/devotee/donations/initiate', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        cause: 'Daily Annadhanam',
        amount: 501.25,
        payment_method: 'UPI',
        show_on_donor_wall: true,
        is_anonymous: false,
      },
    });
    assert.equal(initRes.status, 201, JSON.stringify(initRes.json));
    assert.equal(initRes.json.paymentPending, true);
    assert.equal(initRes.json.donation.status, 'pending');
    assert.equal(initRes.json.donation.paid_at, null);
    assert.equal(initRes.json.donation.devotee_user_id, devA.id);
    assert.match(initRes.json.donation.receipt_no, /^PEND-/);
    pendingDonateId = initRes.json.donation.id;
    pendingReceiptBeforeConfirm = initRes.json.donation.receipt_no;
    createdDonationIds.push(pendingDonateId);

    // Zero ledger entries created during initiation.
    const ledCheck = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [templeA, pendingReceiptBeforeConfirm]
    );
    assert.equal(ledCheck.rows[0].cnt, 0);

    // DB-layer anti-tampering checks under devotee role.
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
        c.query(
          `INSERT INTO donations (temple_id, receipt_no, devotee_user_id, donor_name, cause, amount, status)
           VALUES ($1, $2, $3, 'Tamper', 'General', 100, 'completed')`,
          [templeA, `M17TMP-${nonce.slice(-6)}`, devA.id]
        )
      ),
      (err) => err && err.code === '42501'
    );
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
        c.query(
          `INSERT INTO donations (temple_id, receipt_no, devotee_user_id, donor_name, cause, amount, status, paid_at)
           VALUES ($1, $2, $3, 'TamperPaid', 'General', 100, 'pending', NOW())`,
          [templeA, `M17TMD-${nonce.slice(-6)}`, devA.id]
        )
      ),
      (err) => err && err.code === '42501'
    );
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
        c.query(
          `INSERT INTO donations (temple_id, receipt_no, devotee_user_id, donor_name, cause, amount, status)
           VALUES ($1, $2, $3, 'SpoofUser', 'General', 100, 'pending')`,
          [templeA, `M17SPF-${nonce.slice(-6)}`, devB.id]
        )
      ),
      (err) => err && err.code === '42501'
    );
    const updRes = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
      c.query(`UPDATE donations SET status = 'completed', paid_at = NOW() WHERE id = $1`, [pendingDonateId])
    );
    assert.equal(updRes.rowCount, 0, 'devotee MUST NOT be able to self-confirm donation via UPDATE');

    // Donor wall and platform donationVolume exclude pending donation.
    const wall = await reqJson('GET', `/api/devotee/donor-wall?templeId=${templeA}`);
    assert.equal(wall.status, 200);
    assert.ok(!wall.json.some((d) => d.id === pendingDonateId), 'pending donation must not appear on donor wall');

    const duringDash = await reqJson('GET', '/api/super/dashboard', { token: tokens.platform });
    const duringVolume = Number(duringDash.json.kpis?.donationVolume || duringDash.json.donationVolume || 0);
    assert.equal(duringVolume, baseDonationVolume, 'pending donation must not inflate platform donationVolume');

    // Owning devotee still sees pending donation in GET /devotee/home, while totalDonated excludes it.
    const homeA = await reqJson('GET', '/api/devotee/home', { token: tokens.devA });
    assert.equal(homeA.status, 200);
    assert.ok(homeA.json.donations.some((d) => d.id === pendingDonateId && d.status === 'pending'));
    assert.equal(Number(homeA.json.totalDonated || 0), 0);
  });

  it('enforces staff-only confirm/fail transitions, prevents double-confirm, and preserves legacy POST /donations', async () => {
    // Devotee cannot confirm -> 403
    const devConfirm = await reqJson('PATCH', `/api/donations/${pendingDonateId}/status`, {
      token: tokens.devA,
      body: { status: 'completed' },
    });
    assert.equal(devConfirm.status, 403);

    // Cross-temple staff -> 404 RESOURCE_NOT_FOUND
    const crossConfirm = await reqJson('PATCH', `/api/donations/${pendingDonateId}/status`, {
      token: tokens.staffB,
      body: { status: 'completed' },
    });
    assert.equal(crossConfirm.status, 404);
    assert.equal(crossConfirm.json.code, 'RESOURCE_NOT_FOUND');

    // Support grant -> 403 SUPPORT_FINANCE_LOCKED
    const grantConfirm = await reqJson('PATCH', `/api/donations/${pendingDonateId}/status`, {
      token: tokens.supportGrant,
      body: { status: 'completed' },
    });
    assert.equal(grantConfirm.status, 403);
    assert.equal(grantConfirm.json.code, 'SUPPORT_FINANCE_LOCKED');

    // Authorized staff confirms -> 200 completed, paid_at set, final receipt_no, 1 ledger_entries row
    const okConfirm = await reqJson('PATCH', `/api/donations/${pendingDonateId}/status`, {
      token: tokens.staffA,
      body: { status: 'completed', payment_reference: 'UTR123456789' },
    });
    assert.equal(okConfirm.status, 200, JSON.stringify(okConfirm.json));
    assert.equal(okConfirm.json.donation.status, 'completed');
    assert.ok(okConfirm.json.donation.paid_at);
    assert.equal(okConfirm.json.donation.payment_reference, 'UTR123456789');
    assert.ok(!String(okConfirm.json.donation.receipt_no).startsWith('PEND-'));
    confirmedReceiptNo = okConfirm.json.donation.receipt_no;
    createdLedgerRefs.push(confirmedReceiptNo);

    const ledRows = await pool.query(
      `SELECT amount, reference_code FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [templeA, confirmedReceiptNo]
    );
    assert.equal(ledRows.rows.length, 1);
    assert.equal(Number(ledRows.rows[0].amount), 501.25);

    // Second confirm -> 409 INVALID_STATUS_TRANSITION, still only 1 ledger entry
    const dupConfirm = await reqJson('PATCH', `/api/donations/${pendingDonateId}/status`, {
      token: tokens.staffA,
      body: { status: 'completed' },
    });
    assert.equal(dupConfirm.status, 409);
    assert.equal(dupConfirm.json.code, 'INVALID_STATUS_TRANSITION');

    const ledRowsAfter = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [templeA, confirmedReceiptNo]
    );
    assert.equal(ledRowsAfter.rows[0].cnt, 1);

    // Donor wall and totalDonated now include the confirmed donation.
    const wallAfter = await reqJson('GET', `/api/devotee/donor-wall?templeId=${templeA}`);
    assert.ok(wallAfter.json.some((d) => d.id === pendingDonateId), 'confirmed donation must appear on donor wall');
    const homeAfter = await reqJson('GET', '/api/devotee/home', { token: tokens.devA });
    assert.equal(Number(homeAfter.json.totalDonated || 0), 501.25);

    // Failed path: initiate another pending donation and mark failed -> 0 ledger entries
    const init2 = await reqJson('POST', '/api/devotee/donations/initiate', {
      token: tokens.devA,
      body: { cause: 'Goshala', amount: 201 },
    });
    assert.equal(init2.status, 201);
    pendingFailId = init2.json.donation.id;
    createdDonationIds.push(pendingFailId);

    const failRes = await reqJson('PATCH', `/api/donations/${pendingFailId}/status`, {
      token: tokens.staffA,
      body: { status: 'failed' },
    });
    assert.equal(failRes.status, 200);
    assert.equal(failRes.json.donation.status, 'failed');
    const failLed = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [templeA, init2.json.donation.receipt_no]
    );
    assert.equal(failLed.rows[0].cnt, 0);

    // Legacy staff counter POST /donations still returns 201 completed with ledger entry.
    const counterRes = await reqJson('POST', '/api/donations', {
      token: tokens.staffA,
      body: {
        donor_name: 'Counter Donor',
        donor_phone: '9444700099',
        cause: 'General Hundi',
        amount: 251,
        payment_method: 'Cash',
      },
    });
    assert.equal(counterRes.status, 201, JSON.stringify(counterRes.json));
    assert.equal(counterRes.json.donation.status, 'completed');
    assert.ok(counterRes.json.donation.paid_at);
    createdDonationIds.push(counterRes.json.donation.id);
    counterReceiptNo = counterRes.json.donation.receipt_no;
    createdLedgerRefs.push(counterReceiptNo);
  });
});
