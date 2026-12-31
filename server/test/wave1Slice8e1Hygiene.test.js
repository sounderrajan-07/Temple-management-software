import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import authRouter, { maskFailedLoginIdentifier } from '../src/routes/auth.js';
import superAdminRouter from '../src/routes/superAdmin.js';
import { runSubscriptionLifecycle } from '../src/utils/lifecycle.js';

describe('Wave 1 — Slice 8e-1: Users update allowlist, failed-login masking/HMAC, CORS Idempotency-Key & lifecycle', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8e1_rls_${nonce}`;
  let tempTempleId;
  let tempSubId;
  let saUser;
  let targetUser;
  const createdUserIds = [];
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
    console.log(`[wave1-slice8e1] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`S8e1 Temp ${nonce}`, `s8e1-temp-${nonce}`.toLowerCase()]
    );
    tempTempleId = tRes.rows[0].id;

    const mkUser = async (role, tid, label) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [tid, `S8e1 ${label} ${nonce}`, `s8e1_${label}_${nonce}@example.test`, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };
    saUser = await mkUser('super_admin', null, 'sa');
    targetUser = await mkUser('temple_admin', tempTempleId, 'tadmin');

    const sRes = await pool.query(
      `INSERT INTO temple_subscriptions (temple_id, plan_id, billing_cycle, status, amount, end_date)
       VALUES ($1, 1, 'monthly', 'active', 1200.00, CURRENT_DATE + 15) RETURNING id`,
      [tempTempleId]
    );
    tempSubId = sRes.rows[0].id;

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
      await pool.query(`DELETE FROM platform_invoices WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM temple_subscriptions WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(
        `DELETE FROM users u WHERE u.id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
        [createdUserIds]
      ).catch(() => {});
      await pool.query(`UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      const delT = await pool.query(
        `DELETE FROM temples t WHERE t.id = $1 AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
        [tempTempleId]
      ).catch(() => ({ rowCount: 0 }));
      if (delT.rowCount === 0) {
        await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = $1`, [tempTempleId]).catch(() => {});
      }

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log(`[wave1-slice8e1] cleanup complete`);
    }
    await closeDb();
  });

  it('PATCH /super/users/:id enforces role allowlist and strict field types', async () => {
    const saTok = signToken(saUser, {}, '15m');

    const badRole = await reqJson('PATCH', `/api/super/users/${targetUser.id}`, {
      token: saTok,
      body: { role: 'god_mode_role' },
    });
    assert.equal(badRole.status, 422);
    assert.equal(badRole.json.code, 'INVALID_USER_ROLE');

    const badActive = await reqJson('PATCH', `/api/super/users/${targetUser.id}`, {
      token: saTok,
      body: { is_active: 'yes' },
    });
    assert.equal(badActive.status, 422);
    assert.equal(badActive.json.code, 'INVALID_IS_ACTIVE');

    const badTemple = await reqJson('PATCH', `/api/super/users/${targetUser.id}`, {
      token: saTok,
      body: { temple_id: -5 },
    });
    assert.equal(badTemple.status, 422);
    assert.equal(badTemple.json.code, 'INVALID_TEMPLE_ID');
  });

  it('failed login masks emails and redacts non-email secrets with deterministic HMAC tags', async () => {
    const unknownEmail = `sensitive.user.${nonce}@secretdomain.org`;
    const pastedPwd = `MyPastedPassword_${nonce}!`;

    const m1 = maskFailedLoginIdentifier(unknownEmail);
    const m2 = maskFailedLoginIdentifier(unknownEmail.toUpperCase());
    const mp = maskFailedLoginIdentifier(pastedPwd);

    assert.equal(m1, m2, 'HMAC tag must be deterministic and case-insensitive');
    assert.ok(!m1.includes(unknownEmail) && !m1.includes('sensitive'));
    assert.match(m1, /^s\*\*\*@s\*\*\*\.org \[hmac:[0-9a-f]{12}\]$/);
    assert.ok(!mp.includes(pastedPwd) && mp.startsWith('[redacted] [hmac:'));
    assert.notEqual(m1, mp);

    const rEmail = await reqJson('POST', '/api/auth/login', {
      body: { email: unknownEmail, password: 'wrong' },
    });
    const rPwd = await reqJson('POST', '/api/auth/login', {
      body: { email: pastedPwd, password: 'wrong' },
    });
    assert.equal(rEmail.status, 401);
    assert.equal(rPwd.status, 401);

    const rows = await origQuery(
      `SELECT actor_email FROM audit_logs WHERE action = 'auth.login_failed' AND actor_email = ANY($1::text[])`,
      [[m1, mp]]
    );
    assert.equal(rows.rows.length, 2);
  });

  it('CORS allows Idempotency-Key preflight; renew replays cleanly; lifecycle runs under NOBYPASSRLS', async () => {
    process.env.VERCEL = '1';
    process.env.SKIP_INIT_DB = 'true';
    const { default: mainApp } = await import('../src/index.js');
    let mainServer;
    try {
      await new Promise((resolve) => {
        mainServer = mainApp.listen(0, '127.0.0.1', resolve);
      });
      const mainUrl = `http://127.0.0.1:${mainServer.address().port}`;
      const pre = await fetch(`${mainUrl}/api/super/subscriptions/1/renew`, {
        method: 'OPTIONS',
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization,content-type,idempotency-key',
        },
      });
      assert.ok(pre.status === 200 || pre.status === 204);
      const allowHdr = (pre.headers.get('access-control-allow-headers') || '').toLowerCase();
      assert.ok(allowHdr.includes('idempotency-key'), `expected idempotency-key in ${allowHdr}`);
    } finally {
      if (mainServer) await new Promise((resolve) => mainServer.close(resolve));
      delete process.env.VERCEL;
      delete process.env.SKIP_INIT_DB;
    }

    const saTok = signToken(saUser, {}, '15m');
    const idemKey = `s8e1-ren-${nonce}`;
    createdIdemKeys.push(idemKey);
    const r1 = await reqJson('POST', `/api/super/subscriptions/${tempSubId}/renew`, {
      token: saTok,
      headers: { 'idempotency-key': idemKey },
      body: { amount: 1200, payment_mode: 'UPI', billing_cycle: 'monthly' },
    });
    const r2 = await reqJson('POST', `/api/super/subscriptions/${tempSubId}/renew`, {
      token: saTok,
      headers: { 'idempotency-key': idemKey },
      body: { amount: 1200, payment_mode: 'UPI', billing_cycle: 'monthly' },
    });
    assert.equal(r1.status, 200, `renew r1 failed: ${JSON.stringify(r1.json)}`);
    assert.equal(r2.status, 200, `renew r2 failed: ${JSON.stringify(r2.json)}`);
    assert.equal(r2.headers.get('x-idempotency-replayed'), 'true');
    assert.equal(r1.json.invoice.invoice_no, r2.json.invoice.invoice_no);

    const summary = await runSubscriptionLifecycle();
    assert.equal(typeof summary.checked, 'number');
    assert.ok(summary.checked >= 1);
  });
});
