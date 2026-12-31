import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import authRouter from '../src/routes/auth.js';

describe('Wave 1 — Slice 8a: auth.js Wired to 0009 Lookups & withTenantContext() under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8a_rls_${nonce}`;
  const tenantPassword = `TestPass_${crypto.randomBytes(6).toString('hex')}!`;
  const tenantEmail = `s8a_admin_${nonce}@example.test`;
  const platformEmail = `s8a_sa_${nonce}@example.test`;
  const devoteeEmail = `s8a_dev_${nonce}@example.test`;
  const createdUserIds = [];
  let temple1;
  let tenantUser;
  let platformUser;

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
    console.log(`[wave1-slice8a] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0].id;

    const pwHash = await bcrypt.hash(tenantPassword, 6);
    const tu = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'S8a Tenant Admin', $2, $3, 'temple_admin', TRUE)
       RETURNING id, email, role, temple_id`,
      [temple1, tenantEmail, pwHash]
    );
    tenantUser = tu.rows[0];
    createdUserIds.push(tenantUser.id);

    const pu = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES (NULL, 'S8a Super Admin', $1, $2, 'super_admin', TRUE)
       RETURNING id, email, role, temple_id`,
      [platformEmail, pwHash]
    );
    platformUser = pu.rows[0];
    createdUserIds.push(platformUser.id);

    // Create temporary NOLOGIN NOBYPASSRLS role mirroring roles.sql grants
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

    // Execute all auth.js DB operations under SET LOCAL ROLE <rlsRole> (transaction-pooler safe)
    origConnect = pool.connect.bind(pool);
    origQuery = pool.query.bind(pool);

    pool.connect = async (...args) => {
      if (typeof args[0] === 'function') {
        return origConnect(...args);
      }
      const client = await origConnect(...args);
      const rawClientQuery = client.query.bind(client);
      const rawRelease = client.release.bind(client);
      let inTx = false;
      client.query = async (text, params) => {
        const res = await rawClientQuery(text, params);
        if (typeof text === 'string' && text.trim().toUpperCase() === 'BEGIN') {
          inTx = true;
          await rawClientQuery(`SET LOCAL ROLE ${rlsRole}`);
        } else if (typeof text === 'string' && /^(COMMIT|ROLLBACK)\b/i.test(text.trim())) {
          inTx = false;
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
    app.use('/api/auth', authRouter);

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

      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
        await pool.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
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
            `[wave1-slice8a] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
          );
        }
      }

      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_refresh_token(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_temple_status(INT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM refresh_tokens WHERE user_id = ANY($1::int[])) AS rt_rem,
           (SELECT COUNT(*)::int FROM user_sessions WHERE user_id = ANY($1::int[])) AS sess_rem,
           (SELECT COUNT(*)::int FROM pg_roles WHERE rolname = $2) AS role_rem`,
        [createdUserIds, rlsRole]
      );
      assert.deepEqual(rem.rows[0], { rt_rem: 0, sess_rem: 0, role_rem: 0 });
      console.log(`[wave1-slice8a] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('tenant login, wrong-password 401, refresh rotation + old token rejection, and logout all work under NOBYPASSRLS', async () => {
    const bad = await reqJson('POST', '/api/auth/login', {
      body: { email: tenantEmail, password: 'WrongPassword!' },
    });
    assert.equal(bad.status, 401);

    const login = await reqJson('POST', '/api/auth/login', {
      body: { email: tenantEmail.toUpperCase(), password: tenantPassword },
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token);
    assert.ok(login.json.refreshToken);
    assert.equal(login.json.user.email, tenantEmail);

    // Verify audit_logs entry was written inside tenant context (bypass RLS role via raw owner client)
    const ownerClient = await origConnect();
    let auditRes;
    try {
      auditRes = await ownerClient.query(
        `SELECT action, temple_id FROM audit_logs WHERE actor_user_id = $1 AND action = 'auth.login' ORDER BY id DESC LIMIT 1`,
        [tenantUser.id]
      );
    } finally {
      ownerClient.release();
    }
    assert.equal(auditRes.rows.length, 1);
    assert.equal(auditRes.rows[0].temple_id, temple1);

    // Refresh rotation via 0009 auth_lookup_refresh_token
    const ref = await reqJson('POST', '/api/auth/refresh', {
      body: { refreshToken: login.json.refreshToken },
    });
    assert.equal(ref.status, 200);
    assert.ok(ref.json.token);
    assert.notEqual(ref.json.refreshToken, login.json.refreshToken);

    // Old rotated refresh token must fail 401
    const reuse = await reqJson('POST', '/api/auth/refresh', {
      body: { refreshToken: login.json.refreshToken },
    });
    assert.equal(reuse.status, 401);

    // /me works under withTenantContext
    const me = await reqJson('GET', '/api/auth/me', { token: ref.json.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.id, tenantUser.id);

    // Logout revokes session + refresh token
    const lo = await reqJson('POST', '/api/auth/logout', { token: ref.json.token });
    assert.equal(lo.status, 200);
    assert.equal(lo.json.ok, true);

    const afterLogout = await reqJson('POST', '/api/auth/refresh', {
      body: { refreshToken: ref.json.refreshToken },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('devotee register validates temple via 0009 lookup (no unscoped temples select) and succeeds under NOBYPASSRLS', async () => {
    const reg = await reqJson('POST', '/api/auth/register', {
      body: { full_name: 'S8a Devotee', email: devoteeEmail, phone: '+91 98400 77001', password: tenantPassword },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.json.token);
    assert.equal(reg.json.user.role, 'devotee');
    createdUserIds.push(reg.json.user.id);

    // Devotee login succeeds cleanly despite temples.p_temples_rls WITH CHECK (savepoint-guarded last_activity_at)
    const devLogin = await reqJson('POST', '/api/auth/login', {
      body: { email: devoteeEmail, password: tenantPassword },
    });
    assert.equal(devLogin.status, 200);
    assert.ok(devLogin.json.token);
  });

  it('platform super_admin login succeeds under roleScope=platform despite audit_logs WITH CHECK gap (savepoint-guarded)', async () => {
    const saLogin = await reqJson('POST', '/api/auth/login', {
      body: { email: platformEmail, password: tenantPassword },
    });
    assert.equal(saLogin.status, 200);
    assert.ok(saLogin.json.token);
    assert.equal(saLogin.json.user.role, 'super_admin');

    const saLogout = await reqJson('POST', '/api/auth/logout', { token: saLogin.json.token });
    assert.equal(saLogout.status, 200);
  });
});
