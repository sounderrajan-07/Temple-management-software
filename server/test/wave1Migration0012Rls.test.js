import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import templesRouter from '../src/routes/temples.js';
import superAdminRouter from '../src/routes/superAdmin.js';
import operationsRouter from '../src/routes/operations.js';
import templeOpsRouter from '../src/routes/templeOps.js';

describe('Wave 1 — Migration 0012: Consolidated RLS Policy Fixes & SECURITY DEFINER Helpers', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0012_rls_${nonce}`;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdServiceIds = [];
  const createdFestivalIds = [];
  const createdBookingIds = [];
  const createdRegIds = [];
  const createdNotifIds = [];
  let temple1;
  let tempTempleId;
  let tempTemple2Id;
  let tempSvcId;
  let tempFestId;
  let plan1;
  let saUser;
  let devUser;
  let tokens = {};
  const today = new Date().toISOString().slice(0, 10);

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
    assert.equal(mig.applied.length, 0, '0012 must already be applied and skipped on repeat run');
    assert.ok(mig.skipped.includes('0012'), 'migration 0012 must appear in skipped list');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-m0012] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const t1Res = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = t1Res.rows[0].id;
    const pRes = await pool.query(`SELECT id FROM subscription_plans ORDER BY id ASC LIMIT 1`);
    plan1 = pRes.rows[0]?.id || 1;

    // Create isolated TEMP temples (never mutate live temple 1!)
    const tt1 = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, status, verification_status, plan_id)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'TN', 'pending', 'pending', $3) RETURNING id`,
      [`M0012 Temp A ${nonce}`, `m0012-a-${nonce}`, plan1]
    );
    tempTempleId = tt1.rows[0].id;
    createdTempleIds.push(tempTempleId);

    const tt2 = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, status, verification_status, plan_id)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'TN', 'verified', 'verified', $3) RETURNING id`,
      [`M0012 Temp B ${nonce}`, `m0012-b-${nonce}`, plan1]
    );
    tempTemple2Id = tt2.rows[0].id;
    createdTempleIds.push(tempTemple2Id);

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, is_active)
       VALUES ($1, $2, 'Daily Seva', 'Main', 30, 151.00, TRUE) RETURNING id`,
      [tempTemple2Id, `M0012 Seva ${nonce}`]
    );
    tempSvcId = svcRes.rows[0].id;
    createdServiceIds.push(tempSvcId);

    const festRes = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, description, expected_devotees, capacity, registered_count, budget, status)
       VALUES ($1, $2, CURRENT_DATE + 3, 'Temp', 10, 5, 0, 1000, 'upcoming') RETURNING id`,
      [tempTemple2Id, `M0012 Fest ${nonce}`]
    );
    tempFestId = festRes.rows[0].id;
    createdFestivalIds.push(tempFestId);

    const saRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES (NULL, 'M0012 SA', $1, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'super_admin', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [`m0012_sa_${nonce}@example.test`]
    );
    saUser = saRes.rows[0];
    createdUserIds.push(saUser.id);

    const devRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
       VALUES ($1, 'M0012 Dev', $2, '9000900091', '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'devotee', TRUE)
       RETURNING id, temple_id, full_name, email, phone, role`,
      [tempTemple2Id, `m0012_dev_${nonce}@example.test`]
    );
    devUser = devRes.rows[0];
    createdUserIds.push(devUser.id);

    tokens.sa = signToken(saUser, {}, '30m');
    tokens.dev = signToken(devUser, {}, '30m');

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
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO ${rlsRole}`);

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
    app.use('/api', templesRouter);
    app.use('/api/super', superAdminRouter);
    app.use('/api', operationsRouter);
    app.use('/api', templeOpsRouter);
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

      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      }
      if (createdRegIds.length > 0) {
        await pool.query(`DELETE FROM festival_registrations WHERE id = ANY($1::int[])`, [createdRegIds]).catch(() => {});
      }
      if (createdFestivalIds.length > 0) {
        await pool.query(`DELETE FROM festivals WHERE id = ANY($1::int[])`, [createdFestivalIds]).catch(() => {});
      }
      if (createdServiceIds.length > 0) {
        await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => {});
        await pool.query(`UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      }
      if (createdTempleIds.length > 0) {
        const delT = await pool.query(
          `DELETE FROM temples t
           WHERE t.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
          [createdTempleIds]
        ).catch(() => ({ rowCount: 0 }));
        const retT = await pool.query(
          `UPDATE temples SET status = 'inactive', verification_status = 'pending' WHERE id = ANY($1::int[])`,
          [createdTempleIds]
        ).catch(() => ({ rowCount: 0 }));
        console.log(`[wave1-m0012] cleanup temples deleted=${delT.rowCount} retained_inactive=${retT.rowCount} (audit_logs immutable)`);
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

  it('0012 SECURITY DEFINER helpers have prosecdef, pinned search_path, and revoked PUBLIC execute', async () => {
    const fnRes = await origQuery(`
      SELECT p.proname, p.prosecdef, p.proconfig,
             has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('public_register_temple', 'increment_festival_registered_count')
      ORDER BY p.proname
    `);
    assert.equal(fnRes.rows.length, 2);
    for (const row of fnRes.rows) {
      assert.equal(row.prosecdef, true, `${row.proname} must be SECURITY DEFINER`);
      assert.equal(row.pub_exec, false, `${row.proname} must revoke EXECUTE from PUBLIC`);
      assert.ok(
        Array.isArray(row.proconfig) && row.proconfig.some((c) => c === 'search_path=public, pg_temp'),
        `${row.proname} must pin search_path=public, pg_temp`
      );
    }
  });

  it('public self-registration forces pending status, and platform writes succeed on isolated temp temple under NOBYPASSRLS', async () => {
    const regRes = await reqJson('POST', '/api/public/temple-registration', {
      body: {
        name: `M0012 Pub ${nonce}`,
        city: 'Coimbatore',
        state: 'Tamil Nadu',
        status: 'verified', // must be ignored!
      },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.json.status, 'pending', 'public_register_temple must force pending status');
    createdTempleIds.push(regRes.json.id);

    const verifyRes = await reqJson('PATCH', `/api/temples/${tempTempleId}/verify`, {
      token: tokens.sa,
      body: { status: 'verified', verification_notes: '0012 ok' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json.status, 'verified');

    const statusRes = await reqJson('PATCH', `/api/super/temples/${tempTempleId}/status`, {
      token: tokens.sa,
      body: { status: 'suspended', reason: '0012 test' },
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.status, 'suspended');

    const custRes = await reqJson('PUT', `/api/super/temples/${tempTempleId}/customization`, {
      token: tokens.sa,
      body: { limit_overrides: { max_staff: 42 } },
    });
    assert.equal(custRes.status, 200);
    assert.equal(custRes.json.effectiveLimits.max_staff, 42);
  });

  it('platform SELECT reads real donationVolume while platform financial writes/deletes remain strictly blocked', async () => {
    const realDonRes = await origQuery(`SELECT COALESCE(SUM(amount), 0)::numeric AS total FROM donations`);
    const realDonTotal = Number(realDonRes.rows[0].total);
    assert.ok(realDonTotal > 0, 'live DB should have seeded donations');

    const ov = await reqJson('GET', '/api/super-admin/overview', { token: tokens.sa });
    assert.equal(ov.status, 200);
    assert.equal(Number(ov.json.kpis.donationVolume), realDonTotal);

    const dash = await reqJson('GET', '/api/super/dashboard', { token: tokens.sa });
    assert.equal(dash.status, 200);
    assert.equal(Number(dash.json.kpis.donationVolume), realDonTotal);

    // Platform DELETE returns 0 rows; platform INSERT throws 42501
    const donDel = await withTenantContext(pool, { roleScope: 'platform' }, (c) =>
      c.query(`DELETE FROM donations WHERE temple_id = $1 RETURNING id`, [temple1])
    );
    const ledDel = await withTenantContext(pool, { roleScope: 'platform' }, (c) =>
      c.query(`DELETE FROM ledger_entries WHERE temple_id = $1 RETURNING id`, [temple1])
    );
    assert.equal(donDel.rowCount, 0);
    assert.equal(ledDel.rowCount, 0);

    await assert.rejects(
      () =>
        withTenantContext(pool, { roleScope: 'platform' }, (c) =>
          c.query(
            `INSERT INTO donations (temple_id, receipt_no, donor_name, cause, amount, payment_method)
             VALUES ($1, $2, 'No', 'Gen', 10, 'Cash')`,
            [temple1, `M0012-BLK-${nonce}`]
          )
        ),
      (err) => err.code === '42501'
    );
  });

  it('devotee writes tightened on catalog/inventory/festivals/bookings while valid booking & festival registration still succeed', async () => {
    // Denied direct devotee DML
    await assert.rejects(
      () =>
        withTenantContext(pool, { roleScope: 'devotee', templeId: tempTemple2Id, userId: devUser.id }, (c) =>
          c.query(
            `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price)
             VALUES ($1, 'Hack', 'Archana', 'Main', 10, 1)`,
            [tempTemple2Id]
          )
        ),
      (err) => err.code === '42501'
    );
    await assert.rejects(
      () =>
        withTenantContext(pool, { roleScope: 'devotee', templeId: tempTemple2Id, userId: devUser.id }, (c) =>
          c.query(
            `INSERT INTO inventory_items (temple_id, name) VALUES ($1, 'HackItem')`,
            [tempTemple2Id]
          )
        ),
      (err) => err.code === '42501'
    );
    await assert.rejects(
      () =>
        withTenantContext(pool, { roleScope: 'devotee', templeId: tempTemple2Id, userId: devUser.id }, (c) =>
          c.query(
            `INSERT INTO festivals (temple_id, title, festival_date) VALUES ($1, 'HackFest', CURRENT_DATE)`,
            [tempTemple2Id]
          )
        ),
      (err) => err.code === '42501'
    );
    const devFestUpd = await withTenantContext(pool, { roleScope: 'devotee', templeId: tempTemple2Id, userId: devUser.id }, (c) =>
      c.query(`UPDATE festivals SET title = 'Hacked' WHERE id = $1`, [tempFestId])
    );
    assert.equal(devFestUpd.rowCount, 0, 'devotee must not directly UPDATE festivals');

    // bookings support_grant_mode write lock
    await assert.rejects(
      () =>
        withTenantContext(pool, { roleScope: 'tenant', templeId: tempTemple2Id, userId: devUser.id, supportGrantMode: true }, (c) =>
          c.query(
            `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount)
             VALUES ($1, $2, 'Blk', '900', 'Seva', CURRENT_DATE, '07:00 AM', 10)`,
            [tempTemple2Id, `M0012-SGM-${nonce}`]
          )
        ),
      (err) => err.code === '42501'
    );

    // Legitimate devotee booking & festival registration still succeed!
    const bOk = await reqJson('POST', '/api/bookings', {
      token: tokens.dev,
      body: {
        temple_id: tempTemple2Id,
        devotee_name: 'M0012 Dev',
        devotee_phone: '9000900091',
        service_id: tempSvcId,
        booking_date: today,
        time_slot: '07:00 AM',
      },
    });
    assert.equal(bOk.status, 201);
    createdBookingIds.push(bOk.json.booking.id);

    const fOk = await reqJson('POST', `/api/ops/festivals/${tempFestId}/register`, {
      token: tokens.dev,
      body: { temple_id: tempTemple2Id, devotee_name: 'M0012 Dev', devotee_phone: '9000900091', members_count: 2 },
    });
    assert.equal(fOk.status, 201);
    createdRegIds.push(fOk.json.id);

    const fCheck = await origQuery(`SELECT registered_count FROM festivals WHERE id = $1`, [tempFestId]);
    assert.equal(Number(fCheck.rows[0].registered_count), 2);
  });
});
