import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import templesRouter from '../src/routes/temples.js';
import adminSettingsRouter from '../src/routes/adminSettings.js';
import operationsRouter from '../src/routes/operations.js';
import { createV1Router } from '../src/middleware/apiV1.js';
import { runSubscriptionLifecycle } from '../src/utils/lifecycle.js';

describe('Wave 1 — Slice 8b: Public Discovery Routes & lifecycle.js under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8b_rls_${nonce}`;
  let temple1;

  async function reqJson(urlPath) {
    const res = await fetch(`${baseUrl}${urlPath}`);
    const json = await res.json();
    return { status: res.status, json };
  }

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'second migration run must apply zero migrations');
    assert.ok(mig2.skipped.includes('0011'), 'migration 0011 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[wave1-slice8b] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id, slug FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0];

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_list_temple_priests(INT) TO ${rlsRole}`);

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
    app.use('/api/v1', createV1Router());
    app.use('/api', templesRouter);
    app.use('/api', adminSettingsRouter);
    app.use('/api', operationsRouter);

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
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_temple_status(INT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.public_list_verified_temples() FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.public_list_temple_priests(INT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      const rem = await pool.query(`SELECT COUNT(*)::int AS c FROM pg_roles WHERE rolname = $1`, [rlsRole]);
      assert.equal(rem.rows[0].c, 0);
      console.log(`[wave1-slice8b] cleanup role_rem=${rem.rows[0].c}`);
    }
    await closeDb();
  });

  it('0011 public_list_verified_temples is SECURITY DEFINER with pinned search_path and revoked from PUBLIC', async () => {
    const c = await origConnect();
    try {
      const res = await c.query(
        `SELECT p.proname, p.prosecdef, p.proconfig,
                has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'public_list_verified_temples'`
      );
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].prosecdef, true);
      assert.ok(res.rows[0].proconfig.includes('search_path=public, pg_temp'));
      assert.equal(res.rows[0].public_exec, false);
    } finally {
      c.release();
    }
  });

  it('all 8 public routes + /api/v1/health return 200 with zero sensitive leaks under NOBYPASSRLS, and unknown temples return 404', async () => {
    const v1Health = await reqJson('/api/v1/health');
    assert.equal(v1Health.status, 200);

    const dir = await reqJson('/api/temples');
    assert.equal(dir.status, 200);
    assert.ok(Array.isArray(dir.json) && dir.json.length >= 1, 'public verified temple directory must be non-empty');
    for (const t of dir.json) {
      assert.equal(t.status, 'verified');
      assert.equal('payment_settings' in t, false);
      assert.equal('trustee_email' in t, false);
      assert.equal('trustee_phone' in t, false);
      assert.equal('documents' in t, false);
    }

    const bySlug = await reqJson(`/api/temples/by-slug/${temple1.slug}`);
    assert.equal(bySlug.status, 200);
    assert.equal(bySlug.json.id, temple1.id);
    assert.equal('payment_settings' in bySlug.json, false);
    assert.equal('temple_settings' in bySlug.json, false);
    assert.equal('documents' in bySlug.json, false);

    const settings = await reqJson(`/api/public/temple-settings?templeId=${temple1.id}`);
    assert.equal(settings.status, 200);
    assert.equal(settings.json.temple_id, temple1.id);
    assert.equal('payment_settings' in settings.json, false);
    assert.equal('payments' in settings.json, false);

    const details = await reqJson(`/api/public/temple-details?templeId=${temple1.id}`);
    assert.equal(details.status, 200);
    assert.ok(Array.isArray(details.json.priests));
    for (const p of details.json.priests) {
      assert.equal('password_hash' in p, false);
      assert.equal('two_fa_secret' in p, false);
      assert.equal('phone' in p, false);
      assert.equal('email' in p, false);
    }

    const theme = await reqJson(`/api/public/festival-theme?templeId=${temple1.id}`);
    assert.equal(theme.status, 200);
    assert.ok(theme.json.preset);

    const services = await reqJson(`/api/services?templeId=${temple1.id}`);
    assert.equal(services.status, 200);
    assert.ok(Array.isArray(services.json));

    const festivals = await reqJson(`/api/festivals?templeId=${temple1.id}`);
    assert.equal(festivals.status, 200);
    assert.ok(Array.isArray(festivals.json));

    const truth = await reqJson(`/api/live-truth?templeId=${temple1.id}`);
    assert.equal(truth.status, 200);
    assert.equal(truth.json.temple_id, temple1.id);
    assert.ok(truth.json.darshan);
    assert.equal('money' in truth.json, false);
    assert.equal('counts' in truth.json, false);

    // Nonexistent temple slug/ID return 404 (no cross-temple leakage)
    for (const bad of [
      '/api/temples/by-slug/nonexistent-temple-xyz',
      '/api/public/temple-settings?templeId=999999999',
      '/api/public/temple-details?templeId=999999999',
      '/api/public/festival-theme?templeId=999999999',
      '/api/services?templeId=999999999',
      '/api/festivals?templeId=999999999',
    ]) {
      const r = await reqJson(bad);
      assert.equal(r.status, 404, `${bad} should return 404`);
    }
  });

  it('lifecycle.js runs cleanly under NOBYPASSRLS via withTenantContext({ roleScope: "platform" })', async () => {
    const c = await origConnect();
    let maxNotifId = 0;
    try {
      const m = await c.query(`SELECT COALESCE(MAX(id), 0)::int AS m FROM notification_logs`);
      maxNotifId = m.rows[0].m;
    } finally {
      c.release();
    }
    const res = await runSubscriptionLifecycle();
    assert.equal(typeof res.checked, 'number');
    assert.ok(res.checked >= 0);
    console.log(`[wave1-slice8b] lifecycle checked=${res.checked} suspended=${res.suspended} grace=${res.movedToGrace} expired=${res.expired} reminders=${res.remindersSent}`);

    // Clean up any reminder log row created by this test run
    const c2 = await origConnect();
    try {
      await c2.query(
        `DELETE FROM notification_logs WHERE id > $1 AND template_name = 'subscription_expiry_reminder'`,
        [maxNotifId]
      );
    } finally {
      c2.release();
    }
  });
});
