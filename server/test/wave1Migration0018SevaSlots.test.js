import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';
import devoteePortalRouter from '../src/routes/devoteePortal.js';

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

describe('Wave 1 — Migration 0018: seva_slots atomic capacity & tightened bookings SELECT RLS', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0018_rls_${nonce}`;

  let templeA;
  let templeB;
  let serviceA;
  let devA;
  let devB;
  let staffA;
  let staffB;
  let tokens = {};
  let slotDate;
  let bulkDate;
  let devABookingId;

  const createdTempleIds = [];
  const createdUserIds = [];
  const createdServiceIds = [];
  const createdBookingIds = [];

  async function reqJson(method, urlPath, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-m0018] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    slotDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    bulkDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, temple_settings)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified', $3::jsonb)
       RETURNING id`,
      [
        `M0018 Temp A ${nonce}`,
        `m0018-a-${nonce}`.toLowerCase(),
        JSON.stringify({
          booking_rules: {
            default_slot_capacity: 1,
            capacity_enforcement: true,
            waitlist_enabled: false,
            advance_window_days: 30,
          },
        }),
      ]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0018 Temp B ${nonce}`, `m0018-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, duration_mins, price, is_active)
       VALUES ($1, $2, 'Archana', 30, 120.00, TRUE) RETURNING id, name`,
      [templeA, `M0018 Seva ${nonce}`]
    );
    serviceA = svcRes.rows[0];
    createdServiceIds.push(serviceA.id);

    const mkUser = async ({ role, templeId, label, phone = null }) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, role, full_name, email, phone`,
        [templeId, `M0018 ${label} ${nonce}`, `m0018_${label}_${nonce}@example.test`, phone, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    devA = await mkUser({ role: 'devotee', templeId: templeA, label: 'devA', phone: '9444800001' });
    devB = await mkUser({ role: 'devotee', templeId: templeA, label: 'devB', phone: '9444800002' });
    staffA = await mkUser({ role: 'temple_admin', templeId: templeA, label: 'staffA' });
    staffB = await mkUser({ role: 'temple_admin', templeId: templeB, label: 'staffB' });

    for (const [k, u] of Object.entries({ devA, devB, staffA, staffB })) {
      tokens[k] = signToken(u);
    }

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
      'reserve_seva_slot(INT, INT, DATE, TEXT, INT)',
      'release_seva_slot(INT, INT, DATE, TEXT, INT)',
    ]) {
      await pool.query(`GRANT EXECUTE ON FUNCTION public.${sig} TO ${rlsRole}`);
    }

    origConnect = pool.connect.bind(pool);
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
    app.use('/api/devotee', devoteePortalRouter);
    app.use('/api', operationsRouter);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message || 'Server error' });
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

      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM seva_slots WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log('[wave1-m0018] audit_logs rows retained (append-only trg_audit_logs_immutable)');
    }
    await closeDb();
  });

  it('enforces FORCE RLS on 40/48 tables, leaves 8 catalogs non-RLS, and locks SECURITY DEFINER helpers', async () => {
    const tblRes = await pool.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`
    );
    const forced = tblRes.rows.filter((r) => r.relrowsecurity && r.relforcerowsecurity);
    assert.equal(tblRes.rows.length, 48);
    assert.equal(forced.length, 40);
    const byName = new Map(tblRes.rows.map((r) => [r.relname, r]));
    assert.equal(byName.get('seva_slots')?.relrowsecurity, true);
    assert.equal(byName.get('seva_slots')?.relforcerowsecurity, true);
    for (const t of GLOBAL_NON_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, false, `${t} must remain non-RLS`);
    }

    const fnRes = await pool.query(
      `SELECT p.proname, p.prosecdef, p.proconfig, r.rolbypassrls,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND p.proname IN ('reserve_seva_slot', 'release_seva_slot')`
    );
    assert.equal(fnRes.rows.length, 2);
    for (const f of fnRes.rows) {
      assert.equal(f.prosecdef, true);
      assert.deepEqual(f.proconfig, ['search_path=public, pg_temp']);
      assert.equal(f.public_exec, false);
      assert.equal(f.rolbypassrls, true);
    }

    // Cross-temple reserve denied with 42501.
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeB, userId: devB.id }, (c) =>
        c.query(`SELECT public.reserve_seva_slot($1, $2, $3::date, '07:00 AM', 1)`, [templeA, serviceA.id, slotDate])
      ),
      (err) => err && err.code === '42501'
    );

    // Devotee release denied with 42501.
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
        c.query(`SELECT public.release_seva_slot($1, $2, $3::date, '07:00 AM', 1)`, [templeA, serviceA.id, slotDate])
      ),
      (err) => err && err.code === '42501'
    );

    // Support grant mode blocks reserve.
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'tenant', templeId: templeA, userId: staffA.id, supportGrantMode: true }, (c) =>
        c.query(`SELECT public.reserve_seva_slot($1, $2, $3::date, '07:00 AM', 1)`, [templeA, serviceA.id, slotDate])
      ),
      (err) => err && err.code === '42501'
    );
  });

  it('prevents overbooking on concurrent POST /bookings (capacity=1 -> 1x 201, 1x 409) and tightens bookings SELECT RLS', async () => {
    const [r1, r2] = await Promise.all([
      reqJson('POST', '/api/bookings', {
        token: tokens.devA,
        body: {
          temple_id: templeA,
          service_id: serviceA.id,
          devotee_name: 'Race A',
          devotee_phone: '9444800001',
          booking_date: slotDate,
          time_slot: '07:00 AM',
          quantity: 1,
        },
      }),
      reqJson('POST', '/api/bookings', {
        token: tokens.devB,
        body: {
          temple_id: templeA,
          service_id: serviceA.id,
          devotee_name: 'Race B',
          devotee_phone: '9444800002',
          booking_date: slotDate,
          time_slot: '07:00 AM',
          quantity: 1,
        },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], `expected [201, 409], got ${JSON.stringify(statuses)}`);
    const winner = r1.status === 201 ? r1 : r2;
    const winnerUser = r1.status === 201 ? devA : devB;
    const loserUser = r1.status === 201 ? devB : devA;
    devABookingId = winner.json.booking.id;
    createdBookingIds.push(devABookingId);

    const slotCheck = await pool.query(
      `SELECT booked_count, capacity FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, slotDate]
    );
    assert.equal(slotCheck.rows[0].booked_count, 1);
    assert.equal(slotCheck.rows[0].capacity, 1);

    // DB-layer p_bookings_select_rls: loserUser cannot read winnerUser's booking.
    const loserRows = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: loserUser.id }, async (c) => {
      const r = await c.query(`SELECT id FROM bookings WHERE temple_id = $1`, [templeA]);
      return r.rows.map((x) => x.id);
    });
    assert.ok(!loserRows.includes(devABookingId), 'devotee must not read another devotee booking at DB layer');

    // Unauthenticated devotee scope (no current_user_id) sees 0 bookings.
    const anonRows = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA }, async (c) => {
      const r = await c.query(`SELECT id FROM bookings WHERE temple_id = $1`, [templeA]);
      return r.rows;
    });
    assert.equal(anonRows.length, 0);

    // Winner can read own booking.
    const winRows = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: winnerUser.id }, async (c) => {
      const r = await c.query(`SELECT id FROM bookings WHERE id = $1`, [devABookingId]);
      return r.rows.map((x) => x.id);
    });
    assert.deepEqual(winRows, [devABookingId]);
  });

  it('releases slot once on cancel, enforces repeat-booking capacity, and handles bulk cancel atomically', async () => {
    // Cancel winner booking -> booked_count becomes 0.
    const c1 = await reqJson('PATCH', `/api/bookings/${devABookingId}/status`, {
      token: tokens.staffA,
      body: { status: 'cancelled' },
    });
    assert.equal(c1.status, 200, JSON.stringify(c1.json));
    let sc = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, slotDate]
    );
    assert.equal(sc.rows[0].booked_count, 0);

    // Double-cancel does NOT underflow or double-release.
    const c2 = await reqJson('PATCH', `/api/bookings/${devABookingId}/status`, {
      token: tokens.staffA,
      body: { status: 'cancelled' },
    });
    assert.equal(c2.status, 200);
    sc = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, slotDate]
    );
    assert.equal(sc.rows[0].booked_count, 0);

    // Raise templeA capacity to 2 for bulk + repeat test.
    await pool.query(
      `UPDATE temples SET temple_settings = jsonb_set(temple_settings, '{booking_rules,default_slot_capacity}', '2'::jsonb) WHERE id = $1`,
      [templeA]
    );

    const b1 = await reqJson('POST', '/api/bookings', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        service_id: serviceA.id,
        devotee_name: 'Bulk 1',
        devotee_phone: '9444800001',
        booking_date: bulkDate,
        time_slot: '08:00 AM',
        quantity: 1,
      },
    });
    const b2 = await reqJson('POST', '/api/bookings', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        service_id: serviceA.id,
        devotee_name: 'Bulk 2',
        devotee_phone: '9444800001',
        booking_date: bulkDate,
        time_slot: '08:00 AM',
        quantity: 1,
      },
    });
    assert.equal(b1.status, 201);
    assert.equal(b2.status, 201);
    createdBookingIds.push(b1.json.booking.id, b2.json.booking.id);

    // Slot is now full (2/2) -> repeat-booking on same date/slot returns 409.
    const repFull = await reqJson('POST', `/api/devotee/repeat-booking/${b1.json.booking.id}`, {
      token: tokens.devA,
      body: { booking_date: bulkDate },
    });
    assert.equal(repFull.status, 409);

    // Bulk cancel frees both slots -> booked_count becomes 0.
    const bulkCancel = await reqJson('POST', '/api/bookings/bulk', {
      token: tokens.staffA,
      body: { ids: [b1.json.booking.id, b2.json.booking.id], action: 'cancelled' },
    });
    assert.equal(bulkCancel.status, 200);
    assert.equal(bulkCancel.json.updated, 2);

    sc = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '08:00 AM'`,
      [templeA, serviceA.id, bulkDate]
    );
    assert.equal(sc.rows[0].booked_count, 0);

    // Now repeat-booking succeeds -> 201 pending, booked_count becomes 1.
    const repOk = await reqJson('POST', `/api/devotee/repeat-booking/${b1.json.booking.id}`, {
      token: tokens.devA,
      body: { booking_date: bulkDate },
    });
    assert.equal(repOk.status, 201, JSON.stringify(repOk.json));
    assert.equal(repOk.json.booking.status, 'pending');
    createdBookingIds.push(repOk.json.booking.id);

    sc = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '08:00 AM'`,
      [templeA, serviceA.id, bulkDate]
    );
    assert.equal(sc.rows[0].booked_count, 1);
  });
});
