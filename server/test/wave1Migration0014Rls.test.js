import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import authRouter from '../src/routes/auth.js';
import operationsRouter from '../src/routes/operations.js';
import superAdminRouter from '../src/routes/superAdmin.js';

const EXPECTED_RLS_COUNT = 34; // 15 (0007/0012) + 15 (0013) + 4 (0014)
const UNTOUCHED_NON_RLS_TABLES = [
  'notification_logs',
  'admin_notifications',
  'user_notification_prefs',
  'temple_media',
  'coupons',
  'schema_migrations',
  'subscription_plans',
  'platform_settings',
  'platform_role_permissions',
  'platform_broadcasts',
  'announcements',
  'live_darshan_updates',
  'scheduled_darshan_updates',
];

describe('Wave 1 — Migration 0014: users, user_sessions, refresh_tokens & idempotency_keys FORCE RLS', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0014_rls_${nonce}`;
  let templeA;
  let templeB;
  let saUser;
  let devA;
  let devB;
  let priestA;
  let adminA;
  const testPassword = `M14!Pass_${nonce.slice(-4)}`;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdIdemKeys = [];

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
    console.log(`[wave1-m0014] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0014 Temp A ${nonce}`, `m0014-a-${nonce}`.toLowerCase()]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0014 Temp B ${nonce}`, `m0014-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const hash = await bcrypt.hash(testPassword, 10);
    const mkUser = async (role, tid, label, phone = null) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id, temple_id, full_name, email, phone, role`,
        [tid, `M0014 ${label} ${nonce}`, `m0014_${label}_${nonce}@example.test`, phone, hash, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    saUser = await mkUser('super_admin', null, 'sa');
    adminA = await mkUser('temple_admin', templeA, 'adminA');
    priestA = await mkUser('priest', templeA, 'priestA', '9333400010');
    devA = await mkUser('devotee', templeA, 'devA', '9333400001');
    devB = await mkUser('devotee', templeA, 'devB', '9333400002');

    // Seed two seva_messages in templeA to prove zero 42P17 recursion when devotee selects own row
    await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, subject, message, status)
       VALUES ($1, 'Dev A', $2, $3, 'Msg A', 'Own', 'open'),
              ($1, 'Dev B', $4, $5, 'Msg B', 'Other', 'open')`,
      [templeA, devA.phone, devA.email, devB.phone, devB.email]
    );

    // Seed idempotency keys across platform & tenant scopes
    const kT = `m14-t-${nonce}`;
    const kP = `m14-p-${nonce}`;
    createdIdemKeys.push(kT, kP);
    await pool.query(
      `INSERT INTO idempotency_keys (scope_key, method, route_key, idempotency_key, request_hash, status, response_status, response_body, expires_at)
       VALUES ($1, 'POST', '/api/t', $2, 'h1', 'completed', 200, '{"ok":true}'::jsonb, NOW() + INTERVAL '1 hour'),
              ($3, 'POST', '/api/p', $4, 'h2', 'completed', 200, '{"ok":true}'::jsonb, NOW() + INTERVAL '1 hour')`,
      [`tenant:${templeA}|actor:${adminA.id}`, kT, `platform:${saUser.id}`, kP]
    );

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
    origQuery = pool.query.bind(pool);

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
    app.use('/api/auth', authRouter);
    app.use('/api/super', superAdminRouter);
    app.use('/api', operationsRouter);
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

      await pool.query(`DELETE FROM idempotency_keys WHERE idempotency_key = ANY($1::text[])`, [createdIdemKeys]).catch(() => {});
      await pool.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM seva_messages WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      if (createdUserIds.length > 0) {
        const delU = await pool.query(
          `DELETE FROM users u WHERE u.id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => ({ rowCount: 0 }));
        await pool.query(`UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
        console.log(`[wave1-m0014] cleanup users deleted=${delU.rowCount} (audit_logs immutable)`);
      }
      await pool.query(
        `DELETE FROM temples t WHERE t.id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
        [createdTempleIds]
      ).catch(() => {});
      await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      const rem = await pool.query(`SELECT COUNT(*)::int AS cnt FROM pg_roles WHERE rolname = $1`, [rlsRole]);
      assert.equal(rem.rows[0].cnt, 0);
      console.log(`[wave1-m0014] cleanup role_rem=${rem.rows[0].cnt}`);
    }
    await closeDb();
  });

  it('enables FORCE RLS on 34/47 tables and leaves 5 Tier 2 + 8 catalog tables non-RLS', async () => {
    const res = await origQuery(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`
    );
    const forced = res.rows.filter((r) => r.relrowsecurity && r.relforcerowsecurity);
    assert.equal(forced.length, EXPECTED_RLS_COUNT, `expected ${EXPECTED_RLS_COUNT} FORCE RLS tables`);

    const byName = new Map(res.rows.map((r) => [r.relname, r]));
    for (const t of ['users', 'user_sessions', 'refresh_tokens', 'idempotency_keys']) {
      assert.equal(byName.get(t)?.relrowsecurity, true, `${t} must have RLS enabled`);
      assert.equal(byName.get(t)?.relforcerowsecurity, true, `${t} must have FORCE RLS`);
    }
    for (const t of UNTOUCHED_NON_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, false, `${t} must remain non-RLS`);
    }
  });

  it('0014 SECURITY DEFINER helpers are pinned, revoked from PUBLIC, owned by BYPASSRLS, and leak zero PII', async () => {
    const meta = await origQuery(
      `SELECT p.proname, p.prosecdef, p.proconfig, r.rolbypassrls,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND p.proname IN ('public_list_temple_priests', 'auth_register_devotee')
       ORDER BY p.proname`
    );
    assert.equal(meta.rows.length, 2);
    for (const row of meta.rows) {
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, ['search_path=public, pg_temp']);
      assert.equal(row.public_exec, false);
      assert.equal(row.rolbypassrls, true);
    }

    const details = await reqJson('GET', `/api/public/temple-details?templeId=${templeA}`);
    assert.equal(details.status, 200);
    assert.equal(details.json.priests.length, 1);
    assert.equal(details.json.priests[0].id, priestA.id);
    assert.equal(details.json.priests[0].phone, undefined);
    assert.equal(details.json.priests[0].email, undefined);
    assert.equal(details.json.priests[0].password_hash, undefined);
  });

  it('zero 42P17 recursion on seva_messages -> users and strict cross-tenant/cross-user isolation', async () => {
    const msgs = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, async (client) => {
      const r = await client.query(`SELECT devotee_email FROM seva_messages WHERE temple_id = $1`, [templeA]);
      return r.rows.map((x) => x.devotee_email);
    });
    assert.deepEqual(msgs, [devA.email]);

    // Cross-tenant users & anonymous/cross-tenant idempotency isolation
    const crossUsers = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB }, async (client) => {
      const r = await client.query(`SELECT id FROM users WHERE temple_id = $1`, [templeA]);
      return r.rows.length;
    });
    assert.equal(crossUsers, 0);

    const crossIdem = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB }, async (client) => {
      const r = await client.query(`SELECT id FROM idempotency_keys`);
      return r.rows.length;
    });
    assert.equal(crossIdem, 0);

    const pubIdem = await withTenantContext(pool, { roleScope: 'public' }, async (client) => {
      const r = await client.query(`SELECT id FROM idempotency_keys`);
      return r.rows.length;
    });
    assert.equal(pubIdem, 0);
  });

  it('full auth lifecycle, signup & superAdminUsers session listing work under NOBYPASSRLS', async () => {
    const login = await reqJson('POST', '/api/auth/login', {
      body: { email: devA.email, password: testPassword },
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token && login.json.refreshToken);

    const me = await reqJson('GET', '/api/auth/me', { token: login.json.token });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.id, devA.id);

    const ref = await reqJson('POST', '/api/auth/refresh', {
      body: { refreshToken: login.json.refreshToken },
    });
    assert.equal(ref.status, 200);
    assert.ok(ref.json.token && ref.json.refreshToken);

    // Super admin sees active sessions (masked jti_preview) and users
    const saTok = signToken(saUser, {}, '15m');
    const sessList = await reqJson('GET', '/api/super/sessions', { token: saTok });
    assert.equal(sessList.status, 200);
    assert.ok(sessList.json.some((s) => s.user_email === devA.email && !s.jti && s.jti_preview?.endsWith('...')));

    const logout = await reqJson('POST', '/api/auth/logout', { token: ref.json.token });
    assert.equal(logout.status, 200);

    const afterLogout = await reqJson('GET', '/api/auth/me', { token: ref.json.token });
    assert.equal(afterLogout.status, 401);

    // Unauthenticated signup creates strictly role='devotee' via auth_register_devotee
    const regEmail = `m0014_signup_${nonce}@example.test`;
    const reg = await reqJson('POST', '/api/auth/register', {
      body: { full_name: 'M14 Signup', email: regEmail, phone: '9333400099', password: testPassword },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.user.role, 'devotee');
    createdUserIds.push(reg.json.user.id);
  });
});
