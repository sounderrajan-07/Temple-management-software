import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { signToken } from '../src/middleware/auth.js';
import { getPublicLiveTruth } from '../src/utils/liveTruth.js';
import communicationsRouter from '../src/routes/communications.js';
import operationsRouter from '../src/routes/operations.js';

const COMMS_RLS_TABLES = [
  'announcements',
  'live_darshan_updates',
  'scheduled_darshan_updates',
];

const GLOBAL_NON_RLS_TABLES = [
  'schema_migrations',
  'subscription_plans',
  'platform_settings',
  'platform_role_permissions',
  'platform_broadcasts',
];

describe('Wave 1 — Migration 0019: 3 comms FORCE RLS tables (43/48) & reschedule seva_slots move', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0019_rls_${nonce}`;

  let templeA;
  let templeB;
  let serviceA;
  let staffA;
  let staffB;
  let devA;
  let platformAdmin;
  let supportGrantAId;
  let tokens = {};

  let annAId;
  let schedAId;
  let bookingMoveId;
  let bookingCancelId;
  let bookingFullId;
  let date1;
  let date2;
  let dateFull;

  const createdTempleIds = [];
  const createdUserIds = [];
  const createdServiceIds = [];
  const createdBookingIds = [];
  const createdSupportGrantIds = [];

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
    console.log(`[wave1-m0019] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    date1 = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    date2 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    dateFull = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, temple_settings)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified', $3::jsonb)
       RETURNING id`,
      [
        `M0019 Temp A ${nonce}`,
        `m0019-a-${nonce}`.toLowerCase(),
        JSON.stringify({
          booking_rules: { default_slot_capacity: 1, capacity_enforcement: true, waitlist_enabled: false, advance_window_days: 30 },
        }),
      ]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0019 Temp B ${nonce}`, `m0019-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, duration_mins, price, is_active)
       VALUES ($1, $2, 'Archana', 30, 100.00, TRUE) RETURNING id, name`,
      [templeA, `M0019 Seva ${nonce}`]
    );
    serviceA = svcRes.rows[0];
    createdServiceIds.push(serviceA.id);

    const mkUser = async ({ role, templeId, label }) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, '9444900001', '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, role, full_name, email`,
        [templeId, `M0019 ${label} ${nonce}`, `m0019_${label}_${nonce}@example.test`, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    staffA = await mkUser({ role: 'temple_admin', templeId: templeA, label: 'staffA' });
    staffB = await mkUser({ role: 'temple_admin', templeId: templeB, label: 'staffB' });
    devA = await mkUser({ role: 'devotee', templeId: templeA, label: 'devA' });
    platformAdmin = await mkUser({ role: 'super_admin', templeId: null, label: 'super' });

    const grantRes = await pool.query(
      `INSERT INTO support_grants (temple_id, approved_by, assigned_exec_id, reason, finance_locked, otp_verified_at, expires_at)
       VALUES ($1, $2, $3, 'M0019 support lock', TRUE, NOW(), NOW() + INTERVAL '1 hour')
       RETURNING id`,
      [templeA, staffA.id, platformAdmin.id]
    );
    supportGrantAId = grantRes.rows[0].id;
    createdSupportGrantIds.push(supportGrantAId);

    tokens.staffA = signToken(staffA);
    tokens.staffB = signToken(staffB);
    tokens.devA = signToken(devA);
    tokens.supportGrant = signToken(staffA, { impersonated_by: platformAdmin.email, support_grant_id: supportGrantAId });

    // Seed comms rows on templeA.
    const annRes = await pool.query(
      `INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count)
       VALUES ($1, 'M0019 Notice', 'Temple festival notice', 'all_devotees', 'WhatsApp', 'en', 'normal', 1)
       RETURNING id`,
      [templeA]
    );
    annAId = annRes.rows[0].id;

    await pool.query(
      `INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status)
       VALUES ($1, 'Open M0019', 12, 'Uchikala', '12:00 PM', 'Available')`,
      [templeA]
    );

    const schRes = await pool.query(
      `INSERT INTO scheduled_darshan_updates (temple_id, darshan_status, queue_wait_mins, advisory_note, scheduled_for)
       VALUES ($1, 'Closed For Abhishekam', 30, 'Private staff schedule', NOW() + INTERVAL '2 hours')
       RETURNING id`,
      [templeA]
    );
    schedAId = schRes.rows[0].id;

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
    app.use('/api/communications', communicationsRouter);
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

      await pool.query(`DELETE FROM scheduled_darshan_updates WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM live_darshan_updates WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM announcements WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM seva_slots WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      await pool.query(`DELETE FROM support_grants WHERE id = ANY($1::int[])`, [createdSupportGrantIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log('[wave1-m0019] audit_logs rows retained (append-only trg_audit_logs_immutable)');
    }
    await closeDb();
  });

  it('enables FORCE RLS on 43/48 tables (3 comms tables included) and leaves 5 global tables non-RLS', async () => {
    const res = await pool.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`
    );
    const forced = res.rows.filter((r) => r.relrowsecurity && r.relforcerowsecurity);
    assert.equal(res.rows.length, 48);
    assert.equal(forced.length, 43);

    const byName = new Map(res.rows.map((r) => [r.relname, r]));
    for (const t of COMMS_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, true, `${t} must have RLS enabled`);
      assert.equal(byName.get(t)?.relforcerowsecurity, true, `${t} must have FORCE RLS`);
    }
    for (const t of GLOBAL_NON_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, false, `${t} must remain non-RLS`);
    }
  });

  it('enforces cross-tenant & devotee isolation on the 3 comms tables while keeping public endpoints working', async () => {
    // Public endpoints & getPublicLiveTruth work under NOBYPASSRLS.
    const pubAnn = await reqJson('GET', `/api/communications/announcements?templeId=${templeA}`);
    assert.equal(pubAnn.status, 200);
    assert.ok(pubAnn.json.some((a) => a.id === annAId));

    const pubDar = await reqJson('GET', `/api/communications/darshan?templeId=${templeA}`);
    assert.equal(pubDar.status, 200);
    assert.equal(pubDar.json.darshan_status, 'Open M0019');

    const liveTruth = await getPublicLiveTruth(templeA);
    assert.equal(liveTruth.darshan.darshan_status, 'Open M0019');

    // Cross-tenant staff sees 0 rows across all 3 tables.
    const cross = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB, userId: staffB.id }, async (c) => {
      const a = await c.query(`SELECT id FROM announcements WHERE temple_id = $1`, [templeA]);
      const l = await c.query(`SELECT id FROM live_darshan_updates WHERE temple_id = $1`, [templeA]);
      const s = await c.query(`SELECT id FROM scheduled_darshan_updates WHERE temple_id = $1`, [templeA]);
      return { a: a.rows.length, l: l.rows.length, s: s.rows.length };
    });
    assert.deepEqual(cross, { a: 0, l: 0, s: 0 });

    // Devotee cannot read scheduled_darshan_updates or write any of the 3 tables.
    const devSched = await withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) =>
      c.query(`SELECT id FROM scheduled_darshan_updates WHERE id = $1`, [schedAId])
    );
    assert.equal(devSched.rows.length, 0);

    for (const stmt of [
      [`INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority) VALUES ($1, 'X', 'X', 'all_devotees', 'WhatsApp', 'en', 'normal')`, [templeA]],
      [`INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status) VALUES ($1, 'X', 1, 'X', 'X', 'X')`, [templeB]],
      [`INSERT INTO scheduled_darshan_updates (temple_id, darshan_status, queue_wait_mins, scheduled_for) VALUES ($1, 'X', 1, NOW())`, [templeA]],
    ]) {
      await assert.rejects(
        () => withTenantContext(pool, { roleScope: 'devotee', templeId: templeA, userId: devA.id }, (c) => c.query(stmt[0], stmt[1])),
        (err) => err && err.code === '42501'
      );
    }
  });

  it('moves seva_slots atomically on PATCH /bookings/:id/reschedule, rolls back on 409, and handles same-slot/cancelled/bulk', async () => {
    // Create booking on date1 07:00 AM (capacity=1) and a full booking on dateFull 07:00 AM.
    const bMove = await reqJson('POST', '/api/bookings', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        service_id: serviceA.id,
        devotee_name: 'Move A',
        devotee_phone: '9444900001',
        booking_date: date1,
        time_slot: '07:00 AM',
        quantity: 1,
      },
    });
    assert.equal(bMove.status, 201, JSON.stringify(bMove.json));
    bookingMoveId = bMove.json.booking.id;
    createdBookingIds.push(bookingMoveId);

    const bFull = await reqJson('POST', '/api/bookings', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        service_id: serviceA.id,
        devotee_name: 'Full Slot',
        devotee_phone: '9444900001',
        booking_date: dateFull,
        time_slot: '07:00 AM',
        quantity: 1,
      },
    });
    assert.equal(bFull.status, 201, JSON.stringify(bFull.json));
    bookingFullId = bFull.json.booking.id;
    createdBookingIds.push(bookingFullId);

    // Support grant lock blocks reschedule.
    const locked = await reqJson('PATCH', `/api/bookings/${bookingMoveId}/reschedule`, {
      token: tokens.supportGrant,
      body: { booking_date: date2, time_slot: '08:00 AM' },
    });
    assert.equal(locked.status, 403);
    assert.equal(locked.json.code, 'SUPPORT_FINANCE_LOCKED');

    // Reschedule to FULL slot -> 409, old slot stays booked=1, booking unchanged.
    const fullMove = await reqJson('PATCH', `/api/bookings/${bookingMoveId}/reschedule`, {
      token: tokens.staffA,
      body: { booking_date: dateFull, time_slot: '07:00 AM' },
    });
    assert.equal(fullMove.status, 409);

    let scOld = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, date1]
    );
    assert.equal(scOld.rows[0].booked_count, 1, 'old slot must stay reserved after 409 rollback');

    // Same-slot reschedule -> no-op on booked_count.
    const sameMove = await reqJson('PATCH', `/api/bookings/${bookingMoveId}/reschedule`, {
      token: tokens.staffA,
      body: { booking_date: date1, time_slot: '07:00 AM' },
    });
    assert.equal(sameMove.status, 200);
    scOld = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, date1]
    );
    assert.equal(scOld.rows[0].booked_count, 1);

    // Valid reschedule to date2 08:00 AM -> old slot=0, new slot=1.
    const okMove = await reqJson('PATCH', `/api/bookings/${bookingMoveId}/reschedule`, {
      token: tokens.staffA,
      body: { booking_date: date2, time_slot: '08:00 AM' },
    });
    assert.equal(okMove.status, 200, JSON.stringify(okMove.json));

    scOld = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, date1]
    );
    const scNew = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '08:00 AM'`,
      [templeA, serviceA.id, date2]
    );
    assert.equal(scOld.rows[0].booked_count, 0);
    assert.equal(scNew.rows[0].booked_count, 1);

    // Cancel bookingMoveId -> bulk-style status check, then reschedule cancelled booking (no slot touch).
    const cRes = await reqJson('PATCH', `/api/bookings/${bookingMoveId}/status`, {
      token: tokens.staffA,
      body: { status: 'cancelled' },
    });
    assert.equal(cRes.status, 200);
    bookingCancelId = bookingMoveId;

    const cancelledResched = await reqJson('PATCH', `/api/bookings/${bookingCancelId}/reschedule`, {
      token: tokens.staffA,
      body: { booking_date: date1, time_slot: '07:00 AM' },
    });
    assert.equal(cancelledResched.status, 200);
    scOld = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, date1]
    );
    assert.equal(scOld.rows[0].booked_count, 0, 'cancelled booking reschedule must not reserve slot');

    // Bulk cancel sorted lock path releases bookingFullId cleanly.
    const bulkRes = await reqJson('POST', '/api/bookings/bulk', {
      token: tokens.staffA,
      body: { ids: [bookingFullId, bookingCancelId], action: 'cancelled' },
    });
    assert.equal(bulkRes.status, 200);
    const scFull = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '07:00 AM'`,
      [templeA, serviceA.id, dateFull]
    );
    assert.equal(scFull.rows[0].booked_count, 0);
  });
});
