import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import {
  signToken,
  requireAuth,
  enforceTenantScope,
  blockFinanceDuringImpersonation,
} from '../src/middleware/auth.js';

describe('Task 4: Support Grant Finance Lock & support_grants Migration', () => {
  let server;
  let baseUrl;
  let pool;
  let temple1;
  let financeMutations = 0;

  const createdUserIds = [];
  const createdGrantIds = [];
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  let adminUser;
  let execUser;
  let activeGrant;
  let expiredGrant;
  let revokedGrant;
  let unverifiedOtpGrant;

  async function createTempUser({ templeId, role, label }) {
    const res = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [
        templeId,
        `Task4 ${label}`,
        `task4_${label}_${nonce}@example.test`,
        '$2a$10$testplaceholderhashdonotlogin000000000000000000000000',
        role,
      ]
    );
    const user = res.rows[0];
    createdUserIds.push(user.id);
    return user;
  }

  async function createGrant({ otpVerified, expiresOffset, revoked }) {
    const res = await pool.query(
      `INSERT INTO support_grants (
         temple_id, approved_by, assigned_exec_id, reason, otp_verified_at, expires_at, revoked_at
       ) VALUES (
         $1, $2, $3, $4,
         ${otpVerified ? 'NOW()' : 'NULL'},
         NOW() + $5::interval,
         ${revoked ? 'NOW()' : 'NULL'}
       )
       RETURNING id, temple_id, approved_by, assigned_exec_id, otp_verified_at, finance_locked, expires_at, revoked_at`,
      [temple1, adminUser.id, execUser.id, `Task4 test grant ${nonce}`, expiresOffset]
    );
    createdGrantIds.push(res.rows[0].id);
    return res.rows[0];
  }

  async function reqJson(method, path, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'second db:migrate run must be idempotent');
    assert.ok(mig2.skipped.includes('0002'), 'migration 0002 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task4] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0].id;

    adminUser = await createTempUser({ templeId: temple1, role: 'temple_admin', label: 'admin' });
    execUser = await createTempUser({ templeId: null, role: 'support_executive', label: 'exec' });

    activeGrant = await createGrant({ otpVerified: true, expiresOffset: '1 hour', revoked: false });
    expiredGrant = await createGrant({ otpVerified: true, expiresOffset: '-1 hour', revoked: false });
    revokedGrant = await createGrant({ otpVerified: true, expiresOffset: '1 hour', revoked: true });
    unverifiedOtpGrant = await createGrant({ otpVerified: false, expiresOffset: '1 hour', revoked: false });

    const app = express();
    app.use(express.json());
    app.post(
      '/api/finance/test-write',
      requireAuth,
      enforceTenantScope,
      blockFinanceDuringImpersonation,
      (req, res) => {
        financeMutations += 1;
        res.json({ ok: true, temple_id: req.templeId });
      }
    );
    app.get('/api/support/read-probe', requireAuth, enforceTenantScope, (req, res) => {
      res.json({ ok: true, support_grant_mode: Boolean(req.supportGrantMode) });
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdGrantIds.length > 0) {
        await pool.query(`DELETE FROM support_grants WHERE id = ANY($1::int[])`, [createdGrantIds]);
      }
      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
      }
    }
    await closeDb();
  });

  it('support_grants enforces CHECK (finance_locked = TRUE) in Postgres', async () => {
    assert.equal(activeGrant.finance_locked, true);
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO support_grants (temple_id, approved_by, assigned_exec_id, reason, finance_locked, expires_at)
           VALUES ($1, $2, $3, 'attempt unlock', FALSE, NOW() + INTERVAL '1 hour')`,
          [temple1, adminUser.id, execUser.id]
        ),
      (err) => err.code === '23514'
    );
  });

  it('blocks financial writes with 403 SUPPORT_FINANCE_LOCKED under active support_grant or impersonation (even with override flag)', async () => {
    const startMutations = financeMutations;

    // 1. Active support_grant token (even trying to smuggle allow_finance_impersonation: true)
    const grantToken = signToken(
      adminUser,
      {
        support_grant_id: activeGrant.id,
        impersonated_by: { id: execUser.id, email: execUser.email, role: execUser.role },
        allow_finance_impersonation: true,
      },
      '30m'
    );
    const r1 = await reqJson('POST', '/api/finance/test-write', { token: grantToken, body: {} });
    assert.equal(r1.status, 403);
    assert.equal(r1.json.code, 'SUPPORT_FINANCE_LOCKED');

    // 2. Legacy impersonation token without support_grant_id
    const legacyImpToken = signToken(
      adminUser,
      {
        impersonated_by: { id: execUser.id, email: execUser.email, role: execUser.role },
        allow_finance_impersonation: true,
      },
      '30m'
    );
    const r2 = await reqJson('POST', '/api/finance/test-write', { token: legacyImpToken, body: {} });
    assert.equal(r2.status, 403);
    assert.equal(r2.json.code, 'SUPPORT_FINANCE_LOCKED');

    assert.equal(financeMutations, startMutations, 'zero finance mutations during support sessions');

    // Non-finance read under active support grant still works and sets supportGrantMode
    const readRes = await reqJson('GET', '/api/support/read-probe', { token: grantToken });
    assert.equal(readRes.status, 200);
    assert.equal(readRes.json.support_grant_mode, true);
  });

  it('fails closed for expired, revoked, or missing-OTP support_grants', async () => {
    const cases = [
      { grant: expiredGrant, code: 'SUPPORT_GRANT_INACTIVE' },
      { grant: revokedGrant, code: 'SUPPORT_GRANT_INACTIVE' },
      { grant: unverifiedOtpGrant, code: 'SUPPORT_GRANT_OTP_REQUIRED' },
    ];
    for (const c of cases) {
      const tok = signToken(adminUser, { support_grant_id: c.grant.id }, '30m');
      const res = await reqJson('GET', '/api/support/read-probe', { token: tok });
      assert.equal(res.status, 403);
      assert.equal(res.json.code, c.code);
    }
  });

  it('preserves normal non-impersonated tenant finance writes and tenantContext support_grant_mode', async () => {
    const normalToken = signToken(adminUser, {}, '30m');
    const res = await reqJson('POST', '/api/finance/test-write', { token: normalToken, body: {} });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);

    const ctxVal = await withTenantContext(
      pool,
      { roleScope: 'tenant', templeId: temple1, userId: adminUser.id, supportGrantMode: true },
      async (client) => {
        const r = await client.query(`SELECT current_setting('app.support_grant_mode', true) AS val`);
        return r.rows[0].val;
      }
    );
    assert.equal(ctxVal, 'true');
  });
});
