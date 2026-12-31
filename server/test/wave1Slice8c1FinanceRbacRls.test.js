import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext, tenantContextFromReq } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import rbacRouter from '../src/routes/rbac.js';
import financeRouter from '../src/routes/finance.js';

describe('Wave 1 — Slice 8c-1: Middleware, rbac.js & finance.js under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c1_rls_${nonce}`;
  const createdUserIds = [];
  const createdPermIds = [];
  const createdBankIds = [];
  let temple1;
  let temple2;
  let admin1;
  let tokens = {};

  async function reqJson(method, urlPath, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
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
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8c1] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'S8c1 Admin', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'temple_admin', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `s8c1_admin_${nonce}@example.test`]
    );
    admin1 = uRes.rows[0];
    createdUserIds.push(admin1.id);

    tokens.admin1 = signToken(admin1, {}, '30m');
    tokens.accountant1 = signToken(
      { id: null, email: `s8c1_acc_${nonce}@example.test`, role: 'accountant', temple_id: temple1, full_name: 'S8c1 Acc' },
      {},
      '30m'
    );
    tokens.impersonated1 = signToken(
      admin1,
      {
        impersonated_by: { id: 1, email: `sa_${nonce}@example.test`, role: 'super_admin' },
        impersonation_reason: 'RLS check',
      },
      '30m'
    );
    tokens.super_admin = signToken(
      { id: null, email: `s8c1_sa_${nonce}@example.test`, role: 'super_admin', temple_id: null, full_name: 'S8c1 SA' },
      {},
      '30m'
    );

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.touch_temple_activity(INT) TO ${rlsRole}`);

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
    app.use('/api/rbac', rbacRouter);
    app.use('/api/finance', financeRouter);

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

      if (createdBankIds.length > 0) {
        await pool.query(`DELETE FROM temple_bank_accounts WHERE id = ANY($1::int[])`, [createdBankIds]).catch(() => {});
      }
      if (createdPermIds.length > 0) {
        await pool.query(`DELETE FROM role_permissions WHERE id = ANY($1::int[])`, [createdPermIds]).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => {});
        const retained = await pool.query(
          `UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[]) RETURNING id`,
          [createdUserIds]
        ).catch(() => ({ rows: [] }));
        if (retained.rows.length > 0) {
          console.log(
            `[wave1-slice8c1] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
          );
        }
      }

      for (const sig of [
        'auth_lookup_user_by_email(TEXT)',
        'auth_lookup_refresh_token(TEXT)',
        'auth_lookup_temple_status(INT)',
        'public_lookup_temple_by_slug(TEXT)',
        'public_list_verified_temples()',
        'auth_log_failed_login(TEXT, TEXT, TEXT)',
        'touch_temple_activity(INT)',
      ]) {
        await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.${sig} FROM ${rlsRole}`).catch(() => {});
      }
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM temple_bank_accounts WHERE id = ANY($1::int[])) AS banks_rem,
           (SELECT COUNT(*)::int FROM role_permissions WHERE id = ANY($2::int[])) AS perms_rem,
           (SELECT COUNT(*)::int FROM pg_roles WHERE rolname = $3) AS role_rem`,
        [createdBankIds, createdPermIds, rlsRole]
      );
      assert.deepEqual(rem.rows[0], { banks_rem: 0, perms_rem: 0, role_rem: 0 });
      console.log(`[wave1-slice8c1] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('tenantContextFromReq fails closed without req.user and maps platform/tenant/support-grant accurately', () => {
    assert.throws(() => tenantContextFromReq({}), /authenticated req\.user/);
    assert.deepEqual(
      tenantContextFromReq({ user: { id: 1, role: 'super_admin', temple_id: null }, templeId: temple1 }),
      { roleScope: 'platform', orgId: null, templeId: temple1, userId: 1, supportGrantMode: false }
    );
    assert.deepEqual(
      tenantContextFromReq({ user: { id: 2, role: 'temple_admin', temple_id: temple1 }, impersonated: false, supportGrantMode: true }),
      { roleScope: 'tenant', orgId: null, templeId: temple1, userId: 2, supportGrantMode: true }
    );
  });

  it('rbac.js reads, copy-on-writes system default without FOR UPDATE error, enforces ACCOUNTANT_RBAC_CUT, and masks cross-tenant 404 under NOBYPASSRLS', async () => {
    const perms = await reqJson('GET', '/api/rbac/permissions', { token: tokens.admin1 });
    assert.equal(perms.status, 200);
    assert.ok(Array.isArray(perms.json) && perms.json.length > 0);

    const cut = await reqJson('GET', '/api/rbac/permissions', { token: tokens.accountant1 });
    assert.equal(cut.status, 403);
    assert.equal(cut.json.code, 'ACCOUNTANT_RBAC_CUT');

    const c = await origConnect();
    let sysPerm;
    try {
      const s = await c.query(
        `SELECT id, can_edit FROM role_permissions
         WHERE organization_id IS NULL AND temple_id IS NULL AND role_name = 'priest' AND module = 'Inventory'`
      );
      sysPerm = s.rows[0];
    } finally {
      c.release();
    }

    // Copy-on-write on system default row (previously would fail under NOBYPASSRLS with FOR UPDATE)
    const patch = await reqJson('PATCH', `/api/rbac/permissions/${sysPerm.id}`, {
      token: tokens.admin1,
      body: { can_edit: !sysPerm.can_edit },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.json.temple_id, temple1);
    assert.notEqual(patch.json.id, sysPerm.id);
    createdPermIds.push(patch.json.id);

    // Cross-tenant probe on temple1's override row from temple2 admin returns uniform 404
    const t2Admin = signToken(
      { id: null, email: `s8c1_a2_${nonce}@example.test`, role: 'temple_admin', temple_id: temple2, full_name: 'A2' },
      {},
      '30m'
    );
    const cross = await reqJson('PATCH', `/api/rbac/permissions/${patch.json.id}`, {
      token: t2Admin,
      body: { can_edit: false },
    });
    const miss = await reqJson('PATCH', '/api/rbac/permissions/999999999', {
      token: t2Admin,
      body: { can_edit: false },
    });
    assert.equal(cross.status, 404);
    assert.equal(cross.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(cross.json, miss.json);
  });

  it('finance.js reads/writes tenant-scoped data, blocks impersonation at middleware + DB layer (42501), and allows platform read-only while blocking writes under NOBYPASSRLS', async () => {
    const cb = await reqJson('GET', '/api/finance/cash-bank', { token: tokens.admin1 });
    assert.equal(cb.status, 200);
    assert.ok(Array.isArray(cb.json.bankAccounts));

    const bank = await reqJson('POST', '/api/finance/bank-accounts', {
      token: tokens.admin1,
      body: { account_name: `S8c1 Bank ${nonce}`, bank_name: 'Test Bank', account_number_masked: 'XXXX1234' },
    });
    assert.equal(bank.status, 201);
    assert.equal(bank.json.temple_id, temple1);
    createdBankIds.push(bank.json.id);

    // Active impersonation blocked at middleware (403 SUPPORT_FINANCE_LOCKED)
    const imp = await reqJson('POST', '/api/finance/bank-accounts', {
      token: tokens.impersonated1,
      body: { account_name: 'Blocked', bank_name: 'Test', account_number_masked: 'XXXX0000' },
    });
    assert.equal(imp.status, 403);
    assert.equal(imp.json.code, 'SUPPORT_FINANCE_LOCKED');

    // Direct DB-layer block when supportGrantMode = true under NOBYPASSRLS (42501)
    await withTenantContext(pool, { roleScope: 'tenant', templeId: temple1, userId: admin1.id, supportGrantMode: true }, async (client) => {
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO temple_bank_accounts (temple_id, account_name, bank_name, account_number_masked)
             VALUES ($1, 'Bypass', 'Bank', 'XXXX9999')`,
            [temple1]
          ),
        (err) => err.code === '42501'
      );
    });

    // Platform read-only works under roleScope='platform' with ?templeId=, while write is denied (403)
    const platRead = await reqJson('GET', `/api/finance/cash-bank?templeId=${temple1}`, { token: tokens.super_admin });
    assert.equal(platRead.status, 200);
    assert.ok(platRead.json.bankAccounts.some((b) => b.id === bank.json.id));

    const platWrite = await reqJson('POST', `/api/finance/bank-accounts?templeId=${temple1}`, {
      token: tokens.super_admin,
      body: { account_name: 'Nope', bank_name: 'Bank', account_number_masked: 'XXXX1111' },
    });
    assert.equal(platWrite.status, 403);
    assert.equal(platWrite.json.code, 'PLATFORM_DIRECT_WRITE_FORBIDDEN');
  });
});
