import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import operationsRouter from '../src/routes/operations.js';

const TIER2_RLS_TABLES = [
  'notification_logs',
  'admin_notifications',
  'user_notification_prefs',
  'temple_media',
  'coupons',
];

const GLOBAL_NON_RLS_TABLES = [
  'schema_migrations',
  'subscription_plans',
  'platform_settings',
  'platform_role_permissions',
  'platform_broadcasts',
  'announcements',
  'live_darshan_updates',
  'scheduled_darshan_updates',
];

describe('Wave 1 — Migration 0015: 5 Tier 2 FORCE RLS Tables (39/47 Coverage)', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0015_rls_${nonce}`;
  let templeA;
  let templeB;
  let userA;
  let userB;
  let mediaAId;
  let couponCode;
  const createdUserIds = [];
  const createdTempleIds = [];

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-m0015] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0015 Temp A ${nonce}`, `m0015-a-${nonce}`.toLowerCase()]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0015 Temp B ${nonce}`, `m0015-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const mkUser = async (role, tid, label) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, role`,
        [tid, `M0015 ${label} ${nonce}`, `m0015_${label}_${nonce}@example.test`, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };
    userA = await mkUser('temple_admin', templeA, 'userA');
    userB = await mkUser('temple_admin', templeB, 'userB');

    await pool.query(
      `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
       VALUES ($1, 'Rec A', '9444500001', 'WhatsApp', 'tpl', 'Hello A', 'delivered')`,
      [templeA]
    );
    await pool.query(
      `INSERT INTO admin_notifications (temple_id, type, title, body, link)
       VALUES ($1, 'new_booking', 'Notif A', 'Body A', '/admin/bookings')`,
      [templeA]
    );
    await pool.query(
      `INSERT INTO user_notification_prefs (user_id, new_booking, payment, query, low_stock, approval)
       VALUES ($1, TRUE, FALSE, TRUE, TRUE, TRUE), ($2, FALSE, TRUE, TRUE, TRUE, TRUE)`,
      [userA.id, userB.id]
    );
    const mRes = await pool.query(
      `INSERT INTO temple_media (temple_id, category, url, title_en, title_ta, alt_en, alt_ta)
       VALUES ($1, 'temple', '/images/asset_1.png', 'Gallery A', 'Gallery A', 'Alt A', 'Alt A') RETURNING id`,
      [templeA]
    );
    mediaAId = mRes.rows[0].id;

    couponCode = `M15${nonce.slice(-6).toUpperCase()}`;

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

    const app = express();
    app.use(express.json());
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

      await pool.query(`DELETE FROM coupons WHERE code = $1`, [couponCode]).catch(() => {});
      await pool.query(`DELETE FROM temple_media WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM user_notification_prefs WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM admin_notifications WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      const rem = await pool.query(`SELECT COUNT(*)::int AS cnt FROM pg_roles WHERE rolname = $1`, [rlsRole]);
      assert.equal(rem.rows[0].cnt, 0);
      console.log(`[wave1-m0015] cleanup role_rem=${rem.rows[0].cnt}`);
    }
    await closeDb();
  });

  it('enables FORCE RLS on 39/47 tables and leaves the 8 global/public catalog tables non-RLS', async () => {
    const res = await origQuery(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`
    );
    const forced = res.rows.filter((r) => r.relrowsecurity && r.relforcerowsecurity);
    assert.ok(forced.length >= 39, `expected at least 39 FORCE RLS tables, got ${forced.length}`);

    const byName = new Map(res.rows.map((r) => [r.relname, r]));
    for (const t of TIER2_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, true, `${t} must have RLS enabled`);
      assert.equal(byName.get(t)?.relforcerowsecurity, true, `${t} must have FORCE RLS`);
    }
    for (const t of GLOBAL_NON_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, false, `${t} must remain non-RLS`);
    }
  });

  it('enforces cross-tenant & cross-user isolation across notification_logs, admin_notifications, and user_notification_prefs', async () => {
    const cross = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB, userId: userB.id }, async (client) => {
      const nl = await client.query(`SELECT id FROM notification_logs WHERE temple_id = $1`, [templeA]);
      const an = await client.query(`SELECT id FROM admin_notifications WHERE temple_id = $1`, [templeA]);
      const pr = await client.query(`SELECT user_id FROM user_notification_prefs`);
      return { nl: nl.rows.length, an: an.rows.length, pr: pr.rows.map((r) => r.user_id) };
    });
    assert.deepEqual(cross, { nl: 0, an: 0, pr: [userB.id] });

    // Devotee & tenant & platform can INSERT notification_logs scoped appropriately
    for (const ctx of [
      { roleScope: 'devotee', templeId: templeA },
      { roleScope: 'tenant', templeId: templeA },
      { roleScope: 'platform' },
    ]) {
      await withTenantContext(pool, ctx, async (client) => {
        const ins = await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, 'Ok', '9444500002', 'WhatsApp', 'tpl', 'msg', 'queued')`,
          [templeA]
        );
        assert.equal(ins.rowCount, 1);
      });
    }

    // User A cannot overwrite User B's notification prefs
    await withTenantContext(pool, { roleScope: 'tenant', templeId: templeA, userId: userA.id }, async (client) => {
      const upd = await client.query(`UPDATE user_notification_prefs SET payment = FALSE WHERE user_id = $1`, [userB.id]);
      assert.equal(upd.rowCount, 0);
    });
  });

  it('enforces temple_media public-read/write-lock and coupons platform-write rules under NOBYPASSRLS', async () => {
    const pubMedia = await fetch(`${baseUrl}/api/media?templeId=${templeA}`);
    assert.equal(pubMedia.status, 200);
    const pubMediaJson = await pubMedia.json();
    assert.equal(pubMediaJson.length, 1);
    assert.equal(pubMediaJson[0].id, mediaAId);

    // Devotee cannot write temple_media
    await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA }, async (client) => {
      await assert.rejects(
        () => client.query(
          `INSERT INTO temple_media (temple_id, category, url, title_en) VALUES ($1, 'temple', '/images/x.png', 'Bad')`,
          [templeA]
        ),
        (err) => err.code === '42501'
      );
    });

    // Tenant B cannot mutate Tenant A media
    await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB }, async (client) => {
      const upd = await client.query(`UPDATE temple_media SET title_en = 'Hijack' WHERE id = $1`, [mediaAId]);
      assert.equal(upd.rowCount, 0);
    });

    // Coupons: tenant cannot write (42501), devotee sees 0 rows, platform CRUD works
    await withTenantContext(pool, { roleScope: 'tenant', templeId: templeA }, async (client) => {
      await assert.rejects(
        () => client.query(`INSERT INTO coupons (code, discount_type, discount_value) VALUES ($1, 'percent', 10)`, [couponCode]),
        (err) => err.code === '42501'
      );
    });

    const devCoupons = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA }, async (client) => {
      const r = await client.query(`SELECT id FROM coupons`);
      return r.rows.length;
    });
    assert.equal(devCoupons, 0);

    await withTenantContext(pool, { roleScope: 'platform' }, async (client) => {
      const ins = await client.query(
        `INSERT INTO coupons (code, discount_type, discount_value) VALUES ($1, 'percent', 15) RETURNING code`,
        [couponCode]
      );
      assert.equal(ins.rows[0].code, couponCode);
    });
  });
});
