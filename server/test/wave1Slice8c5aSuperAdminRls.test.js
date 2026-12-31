import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import superAdminRouter from '../src/routes/superAdmin.js';

describe('Wave 1 — Slice 8c-5a: superAdmin core, dashboard, billing & plans under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c5a_rls_${nonce}`;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdSubIds = [];
  const createdCouponIds = [];
  const createdDraftIds = [];
  let temple1;
  let tempTempleId;
  let tempSubId;
  let plan1;
  let sub1;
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
    console.log(`[wave1-slice8c5a] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0].id;
    const pRes = await pool.query(`SELECT id FROM subscription_plans ORDER BY id ASC LIMIT 1`);
    plan1 = pRes.rows[0]?.id || 1;
    const sRes = await pool.query(`SELECT id FROM temple_subscriptions ORDER BY id ASC LIMIT 1`);
    sub1 = sRes.rows[0]?.id || null;

    const ttRes = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, status, verification_status, plan_id)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'TN', 'verified', 'verified', $3) RETURNING id`,
      [`S8c5a Temp ${nonce}`, `s8c5a-temp-${nonce}`, plan1]
    );
    tempTempleId = ttRes.rows[0].id;
    createdTempleIds.push(tempTempleId);
    const tsRes = await pool.query(
      `INSERT INTO temple_subscriptions (temple_id, plan_id, billing_cycle, status, amount)
       VALUES ($1, $2, 'monthly', 'active', 999) RETURNING id`,
      [tempTempleId, plan1]
    );
    tempSubId = tsRes.rows[0].id;
    createdSubIds.push(tempSubId);

    const mkUser = async (role, tid, label) => {
      const email = `s8c5a_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [tid, `S8c5a ${label}`, email, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    const sa = await mkUser('super_admin', null, 'sa');
    const admin = await mkUser('temple_admin', temple1, 'admin');
    const devotee = await mkUser('devotee', temple1, 'devotee');

    tokens.sa = signToken(sa, {}, '30m');
    tokens.admin = signToken(admin, {}, '30m');
    tokens.devotee = signToken(devotee, {}, '30m');
    tokens.impersonatedSa = signToken(
      sa,
      {
        impersonated_by: { id: sa.id, email: sa.email, role: 'super_admin' },
        impersonation_reason: 'boundary test',
      },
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

      if (createdDraftIds.length > 0) {
        await pool.query(`DELETE FROM temple_drafts WHERE id = ANY($1::int[])`, [createdDraftIds]).catch(() => {});
      }
      if (createdCouponIds.length > 0) {
        await pool.query(`DELETE FROM coupons WHERE id = ANY($1::int[])`, [createdCouponIds]).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        const delRes = await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => ({ rowCount: 0 }));
        const retRes = await pool.query(
          `UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`,
          [createdUserIds]
        ).catch(() => ({ rowCount: 0 }));
        console.log(`[wave1-slice8c5a] cleanup users deleted=${delRes.rowCount} retained_deactivated=${retRes.rowCount} (audit_logs immutable)`);
      }
      if (createdSubIds.length > 0) {
        await pool.query(`DELETE FROM temple_subscriptions WHERE id = ANY($1::int[])`, [createdSubIds]).catch(() => {});
      }
      if (createdTempleIds.length > 0) {
        await pool.query(
          `DELETE FROM temples t
           WHERE t.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
          [createdTempleIds]
        ).catch(() => {});
        await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      }

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
    }
    await closeDb();
  });

  it('rejects unauthenticated (401), tenant/devotee (403), and impersonation sessions (403 SUPPORT_SESSION_PLATFORM_FORBIDDEN)', async () => {
    const unauth = await reqJson('GET', '/api/super/temples');
    assert.equal(unauth.status, 401);

    const tenantRes = await reqJson('GET', '/api/super/temples', { token: tokens.admin });
    assert.equal(tenantRes.status, 403);

    const devRes = await reqJson('GET', '/api/super/temples', { token: tokens.devotee });
    assert.equal(devRes.status, 403);

    const impRes = await reqJson('GET', '/api/super/temples', { token: tokens.impersonatedSa });
    assert.equal(impRes.status, 403);
    assert.equal(impRes.json.code, 'SUPPORT_SESSION_PLATFORM_FORBIDDEN');
  });

  it('superAdmin core, dashboard, billing & plans work under NOBYPASSRLS and expose no secrets', async () => {
    const tList = await reqJson('GET', '/api/super/temples', { token: tokens.sa });
    assert.equal(tList.status, 200);
    assert.ok(Array.isArray(tList.json.items) && tList.json.items.length >= 1);
    assert.equal(tList.json.items[0].payment_settings?.secret_encrypted, undefined);

    const t360 = await reqJson('GET', `/api/super/temples/${temple1}`, { token: tokens.sa });
    assert.equal(t360.status, 200);
    assert.equal(t360.json.temple.payment_settings?.secret_encrypted, undefined);
    for (const u of t360.json.users || []) {
      assert.equal(u.password_hash, undefined);
      assert.equal(u.totp_secret, undefined);
    }

    const draftsPost = await reqJson('POST', '/api/super/drafts', {
      token: tokens.sa,
      body: { temple_name: `S8c5a Draft ${nonce}`, step: 2, payload: { test: true } },
    });
    assert.equal(draftsPost.status, 201);
    createdDraftIds.push(draftsPost.json.id);

    const draftsDel = await reqJson('DELETE', `/api/super/drafts/${draftsPost.json.id}`, { token: tokens.sa });
    assert.equal(draftsDel.status, 200);

    const audits = await reqJson('GET', '/api/super/audit-logs?limit=5', { token: tokens.sa });
    assert.equal(audits.status, 200);
    assert.ok(Array.isArray(audits.json));

    const dash = await reqJson('GET', '/api/super/dashboard', { token: tokens.sa });
    assert.equal(dash.status, 200);
    assert.ok(dash.json.kpis.totalTemples >= 1);
    assert.ok(Number(dash.json.kpis.donationVolume) > 0, '0012 enables platform SELECT on donations');

    const radar = await reqJson('GET', '/api/super/command-radar', { token: tokens.sa });
    assert.equal(radar.status, 200);
    assert.ok(Array.isArray(radar.json.healthRadar));

    const subs = await reqJson('GET', '/api/super/subscriptions', { token: tokens.sa });
    assert.equal(subs.status, 200);
    const invs = await reqJson('GET', '/api/super/invoices', { token: tokens.sa });
    assert.equal(invs.status, 200);
    const rev = await reqJson('GET', '/api/super/revenue', { token: tokens.sa });
    assert.equal(rev.status, 200);

    const plans = await reqJson('GET', '/api/super/plans', { token: tokens.sa });
    assert.equal(plans.status, 200);
    assert.ok(Array.isArray(plans.json));

    const couponPost = await reqJson('POST', '/api/super/coupons', {
      token: tokens.sa,
      body: { code: `S8C5A${nonce.slice(-4)}`, discount_type: 'percent', discount_value: 10 },
    });
    assert.equal(couponPost.status, 201);
    createdCouponIds.push(couponPost.json.id);

    const couponPatch = await reqJson('PATCH', `/api/super/coupons/${couponPost.json.id}`, {
      token: tokens.sa,
      body: { is_active: false },
    });
    assert.equal(couponPatch.status, 200);
    assert.equal(couponPatch.json.is_active, false);

    // Post-0012: platform writes succeed on isolated TEMP temple/subscription (never live temple 1)
    const statusWrite = await reqJson('PATCH', `/api/super/temples/${tempTempleId}/status`, {
      token: tokens.sa,
      body: { status: 'suspended', reason: 'post-0012 rls check' },
    });
    assert.equal(statusWrite.status, 200);
    assert.equal(statusWrite.json.status, 'suspended');

    const planChange = await reqJson('POST', `/api/super/subscriptions/${tempSubId}/change-plan`, {
      token: tokens.sa,
      body: { plan_id: plan1, effective_mode: 'immediate' },
    });
    assert.equal(planChange.status, 200);
  });
});
