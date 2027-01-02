import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getDb, getPgPool, getMigratorDatabaseUrl, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { createV1Router } from '../src/middleware/apiV1.js';
import { signToken } from '../src/middleware/auth.js';
import { maskFailedLoginIdentifier } from '../src/routes/auth.js';
import { getBillingSettings } from '../src/utils/lifecycle.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROLES_SQL_PATH = path.resolve(__dirname, '../src/db/templates/roles.sql');

const EXPECTED_HELPERS = [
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
  'reserve_seva_slot(INT, INT, DATE, TEXT, INT)',
  'release_seva_slot(INT, INT, DATE, TEXT, INT)',
  'devotee_cancel_own_booking(INT, TEXT)',
];

const EXPECTED_HELPER_NAMES = EXPECTED_HELPERS.map((s) => s.split('(')[0]);

describe('Wave 1 — Slice 8d-1: app_runtime cutover readiness & roles.sql parity', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;
  let origQuery;
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8d_rls_${nonce}`;

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8d-prep] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    // Mirror exact least-privilege grants from server/src/db/templates/roles.sql
    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM ${rlsRole}`);
    for (const sig of EXPECTED_HELPERS) {
      await pool.query(`GRANT EXECUTE ON FUNCTION public.${sig} TO ${rlsRole}`);
    }

    origConnect = pool.connect.bind(pool);
    origQuery = pool.query.bind(pool);

    const app = express();
    app.get('/api/health', (_req, res) => {
      res.json({ ok: true, service: 'TempleOS API', timestamp: new Date().toISOString() });
    });
    app.use('/api/v1', createV1Router());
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
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      const rem = await pool.query(`SELECT COUNT(*)::int AS cnt FROM pg_roles WHERE rolname = $1`, [rlsRole]);
      assert.equal(rem.rows[0].cnt, 0, 'temp role must be dropped cleanly');
      console.log(`[wave1-slice8d-prep] cleanup role_rem=${rem.rows[0].cnt}`);
    }
    await closeDb();
  });

  it('all 15 SECURITY DEFINER helpers exist, pin search_path, revoke PUBLIC, and are owned by a BYPASSRLS role', async () => {
    const res = await pool.query(
      `SELECT p.proname,
              p.prosecdef,
              p.proconfig,
              r.rolname AS owner,
              r.rolbypassrls AS owner_bypassrls,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])
       ORDER BY p.proname`,
      [EXPECTED_HELPER_NAMES]
    );
    assert.equal(res.rows.length, EXPECTED_HELPER_NAMES.length);
    for (const row of res.rows) {
      assert.equal(row.prosecdef, true, `${row.proname} must be SECURITY DEFINER`);
      assert.deepEqual(row.proconfig, ['search_path=public, pg_temp'], `${row.proname} must pin search_path`);
      assert.equal(row.public_exec, false, `${row.proname} must revoke EXECUTE from PUBLIC`);
      assert.equal(row.owner_bypassrls, true, `${row.proname} owner (${row.owner}) must hold BYPASSRLS for FORCE RLS`);
    }
  });

  it('roles.sql references all 15 helpers, locks immutable/metadata tables, and contains no real passwords', () => {
    const sql = fs.readFileSync(ROLES_SQL_PATH, 'utf8');
    for (const sig of EXPECTED_HELPERS) {
      assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION public.${sig} TO app_runtime;`), `missing GRANT for ${sig}`);
      assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC;`), `missing REVOKE for ${sig}`);
    }
    assert.match(sql, /REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public\.audit_logs, public\.inventory_movements FROM app_runtime;/);
    assert.match(sql, /REVOKE ALL PRIVILEGES ON TABLE public\.schema_migrations FROM app_runtime;/);
    assert.doesNotMatch(sql, /PASSWORD\s+'(?!<)[A-Za-z0-9!@#$%^&*_-]{6,}'/i, 'must not contain hardcoded real passwords');
  });

  it('migrate.js getMigratorDatabaseUrl prefers DATABASE_MIGRATOR_URL over DATABASE_URL', () => {
    const prevMig = process.env.DATABASE_MIGRATOR_URL;
    const prevDb = process.env.DATABASE_URL;
    try {
      process.env.DATABASE_MIGRATOR_URL = 'postgresql://migrator@direct.example.test/db';
      process.env.DATABASE_URL = 'postgresql://runtime@ep-pooler.example.test/db';
      assert.equal(getMigratorDatabaseUrl(), 'postgresql://migrator@direct.example.test/db');
      delete process.env.DATABASE_MIGRATOR_URL;
      assert.equal(getMigratorDatabaseUrl(), 'postgresql://runtime@ep-pooler.example.test/db');
    } finally {
      if (prevMig === undefined) delete process.env.DATABASE_MIGRATOR_URL;
      else process.env.DATABASE_MIGRATOR_URL = prevMig;
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  });

  it('denies DDL, schema_migrations DML, TRUNCATE, and audit_logs mutation under NOBYPASSRLS role', async () => {
    const expectDenied = async (label, sqlText) => {
      const client = await origConnect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        await assert.rejects(
          () => client.query(sqlText),
          (err) => err && err.code === '42501',
          `${label} must fail with 42501`
        );
      } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
      }
    };

    await expectDenied('CREATE TABLE in public', `CREATE TABLE public.s8d_forbidden_${nonce} (id INT)`);
    await expectDenied('INSERT into schema_migrations', `INSERT INTO public.schema_migrations (version, name, checksum) VALUES ('9999', 'bad', 'bad')`);
    await expectDenied('SELECT schema_migrations', `SELECT * FROM public.schema_migrations LIMIT 1`);
    await expectDenied('TRUNCATE devotees', `TRUNCATE TABLE public.devotees`);
    await expectDenied('UPDATE audit_logs', `UPDATE public.audit_logs SET action = 'tamper' WHERE id = -1`);
    await expectDenied('DELETE audit_logs', `DELETE FROM public.audit_logs WHERE id = -1`);
  });

  it('health checks, lifecycle dry read, and public/tenant/platform reads succeed under NOBYPASSRLS role', async () => {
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

    const h1 = await fetch(`${baseUrl}/api/health`);
    assert.equal(h1.status, 200);
    const h2 = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(h2.status, 200);

    // Public scope read via 0011 helper
    const clientPub = await origConnect();
    try {
      await clientPub.query('BEGIN');
      await clientPub.query(`SET LOCAL ROLE ${rlsRole}`);
      const pubTemples = await clientPub.query(`SELECT * FROM public.public_list_verified_temples()`);
      assert.ok(pubTemples.rows.length >= 1, 'public directory must return verified temple(s)');
    } finally {
      await clientPub.query('ROLLBACK').catch(() => {});
      clientPub.release();
    }

    // Tenant scope read via withTenantContext
    const tRead = await withTenantContext(pool, { roleScope: 'tenant', templeId: 1 }, async (client) => {
      const r = await client.query(`SELECT id, status FROM temples WHERE id = 1`);
      return r.rows;
    });
    assert.equal(tRead.length, 1);

    // Platform scope dry/read lifecycle check (zero mutations to live rows)
    const lifeRead = await withTenantContext(pool, { roleScope: 'platform' }, async (client) => {
      const cfg = await getBillingSettings({ client });
      const subs = await client.query(`
        SELECT ts.id, ts.status, t.status AS temple_status
        FROM temple_subscriptions ts
        JOIN temples t ON t.id = ts.temple_id
        LIMIT 10
      `);
      const donAgg = await client.query(`SELECT COUNT(*)::int AS cnt FROM donations`);
      return { cfg, subsCount: subs.rows.length, donCount: donAgg.rows[0].cnt };
    });
    assert.ok(lifeRead.cfg, 'billing settings must be readable');
    assert.ok(lifeRead.subsCount >= 1, 'lifecycle subscription join must succeed under NOBYPASSRLS');
    assert.ok(lifeRead.donCount >= 1, 'platform aggregate SELECT on donations must succeed under 0012 RLS');
  });

  it('SKIP_INIT_DB=true skips initDatabase() DDL/seeding and serves full Express app under NOBYPASSRLS', async () => {
    const prevVercel = process.env.VERCEL;
    const prevSkip = process.env.SKIP_INIT_DB;
    process.env.VERCEL = '1';
    process.env.SKIP_INIT_DB = 'true';

    let appServer;
    try {
      // Ensure pool.connect and pool.query both enforce s8d_rls_<nonce> (NOBYPASSRLS, no CREATE).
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

      const { default: app, ensureReady } = await import('../src/index.js');
      const ready = await ensureReady();
      assert.deepEqual(ready, { seeded: false, skippedInit: true });

      await new Promise((resolve) => {
        appServer = app.listen(0, '127.0.0.1', resolve);
      });
      const appUrl = `http://127.0.0.1:${appServer.address().port}`;

      const h1 = await fetch(`${appUrl}/api/health`);
      assert.equal(h1.status, 200);
      const h2 = await fetch(`${appUrl}/api/v1/health`);
      assert.equal(h2.status, 200);

      const pub = await fetch(`${appUrl}/api/temples`);
      assert.equal(pub.status, 200);
      const pubJson = await pub.json();
      assert.ok(Array.isArray(pubJson) && pubJson.length >= 1);
      assert.ok(pubJson.every((t) => t.status === undefined || t.status === 'verified'), 'public directory must only return verified temples');

      const badEmail = `s8d_unknown_${nonce}@example.test`;
      const badLogin = await fetch(`${appUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: badEmail, password: 'wrong-password-123' }),
      });
      assert.equal(badLogin.status, 401);

      const expectedMasked = maskFailedLoginIdentifier(badEmail);
      const audCheck = await origQuery(
        `SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE action = 'auth.login_failed' AND actor_email = $1`,
        [expectedMasked]
      );
      assert.equal(audCheck.rows[0].cnt, 1, 'failed login audit must persist masked+HMAC identifier via auth_log_failed_login');

      const adminToken = signToken(
        { id: null, email: `s8d_admin_${nonce}@example.test`, role: 'temple_admin', temple_id: 1, full_name: 'S8d Smoke Admin' },
        {},
        '15m'
      );
      const cfgRes = await fetch(`${appUrl}/api/admin/config`, {
        headers: { authorization: `Bearer ${adminToken}` },
      });
      assert.equal(cfgRes.status, 200);
      const cfgJson = await cfgRes.json();
      assert.equal(cfgJson.temple.id, 1);
    } finally {
      if (appServer) await new Promise((resolve) => appServer.close(resolve));
      if (origConnect) pool.connect = origConnect;
      if (origQuery) pool.query = origQuery;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevSkip === undefined) delete process.env.SKIP_INIT_DB;
      else process.env.SKIP_INIT_DB = prevSkip;
    }
  });
});
