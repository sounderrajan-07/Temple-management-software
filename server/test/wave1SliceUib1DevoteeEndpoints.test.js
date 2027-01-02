import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import authRouter from '../src/routes/auth.js';
import operationsRouter from '../src/routes/operations.js';
import devoteePortalRouter from '../src/routes/devoteePortal.js';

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

function addDays(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

describe('Wave 1 — Slice UI-B1: public/devotee endpoints & devotee_cancel_own_booking', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `suib1_rls_${nonce}`;

  let templeA;
  let templeASlug;
  let templeB;
  let templeBSlug;
  let templePending;
  let templePendingSlug;
  let serviceA;
  let serviceB;
  let devA1;
  let devA2;
  let devB1;
  let tokens = {};
  let slotDate;
  let pastDate;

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

  async function insertBooking({ templeId, service, devUser, status = 'pending', date = slotDate, slot = '06:30 AM', qty = 1, codeSuffix }) {
    const code = `SUIB1-${codeSuffix}-${nonce.slice(-4)}-${Math.floor(100 + Math.random() * 899)}`.toUpperCase();
    const res = await pool.query(
      `INSERT INTO bookings (
         temple_id, booking_code, devotee_user_id, service_id, service_name,
         devotee_name, devotee_phone, booking_date, time_slot, amount, quantity,
         payment_mode, channel, created_by_user_id, status, discount_reason, sankalpa_notes
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,150.00,$10,'UPI','online',$3,$11,'INTERNAL_ADMIN_NOTE','Family peace')
       RETURNING *`,
      [templeId, code, devUser.id, service.id, service.name, devUser.full_name, devUser.phone || '+919840099999', date, slot, qty, status]
    );
    createdBookingIds.push(res.rows[0].id);
    return res.rows[0];
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice-uib1] mode=${db.mode} skipped=${mig.skipped.length}`);

    slotDate = addDays(4);
    pastDate = addDays(-2);
    templeASlug = `suib1-a-${nonce}`.toLowerCase();
    templeBSlug = `suib1-b-${nonce}`.toLowerCase();
    templePendingSlug = `suib1-p-${nonce}`.toLowerCase();

    const ta = await pool.query(
      `INSERT INTO temples (name, name_local, slug, deity, address, city, state, pincode, trust_name, status, verification_status, temple_settings)
       VALUES ($1, 'மாதிரி கோவில்', $2, 'Shiva', '10 Test St', 'Chennai', 'Tamil Nadu', '600001', $1, 'verified', 'verified', $3::jsonb)
       RETURNING id`,
      [
        `SUIB1 Temp A ${nonce}`,
        templeASlug,
        JSON.stringify({
          booking_rules: {
            default_slot_capacity: 5,
            capacity_enforcement: true,
            waitlist_enabled: false,
            advance_window_days: 30,
          },
        }),
      ]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified')
       RETURNING id`,
      [`SUIB1 Temp B ${nonce}`, templeBSlug]
    );
    const tp = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Murugan', 'Trichy', 'Tamil Nadu', $1, 'pending', 'pending')
       RETURNING id`,
      [`SUIB1 Pending ${nonce}`, templePendingSlug]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    templePending = tp.rows[0].id;
    createdTempleIds.push(templeA, templeB, templePending);

    await pool.query(
      `INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status)
       VALUES ($1, 'Open', 12, 'Deeparadhana', '06:30 PM', 'Available')`,
      [templeA]
    );

    const svcA = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, schedule_slots, is_active)
       VALUES ($1, $2, 'Archana', 'Main Sanctum', 45, 150.00, '["06:30 AM","08:30 AM","06:30 PM"]'::jsonb, TRUE)
       RETURNING id, name`,
      [templeA, `SUIB1 Seva A ${nonce}`]
    );
    const svcB = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, schedule_slots, is_active)
       VALUES ($1, $2, 'Archana', 'Main Sanctum', 30, 100.00, '["07:00 AM"]'::jsonb, TRUE)
       RETURNING id, name`,
      [templeB, `SUIB1 Seva B ${nonce}`]
    );
    serviceA = svcA.rows[0];
    serviceB = svcB.rows[0];
    createdServiceIds.push(serviceA.id, serviceB.id);

    // Pre-seed seva_slots row for Temple A slotDate 06:30 AM (booked=3/5) and 08:30 AM (booked=5/5 sold out)
    await pool.query(
      `INSERT INTO seva_slots (temple_id, pooja_id, slot_date, slot_label, capacity, booked_count)
       VALUES ($1, $2, $3::date, '06:30 AM', 5, 3),
              ($1, $2, $3::date, '08:30 AM', 5, 5)`,
      [templeA, serviceA.id, slotDate]
    );

    const mkUser = async ({ templeId, label, phone = '+919840011111', role = 'devotee' }) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, preferred_language, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, 'en', TRUE)
         RETURNING id, temple_id, full_name, email, phone, role`,
        [templeId, `SUIB1 ${label} ${nonce}`, `suib1_${label}_${nonce}@example.test`, phone, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    devA1 = await mkUser({ templeId: templeA, label: 'devA1', phone: '+919840011111' });
    devA2 = await mkUser({ templeId: templeA, label: 'devA2', phone: '+919840022222' });
    devB1 = await mkUser({ templeId: templeB, label: 'devB1', phone: '+919840033333' });

    tokens.devA1 = signToken(devA1, {}, '30m');
    tokens.devA2 = signToken(devA2, {}, '30m');
    tokens.devB1 = signToken(devB1, {}, '30m');
    tokens.noTemple = signToken({ id: devA1.id, email: devA1.email, role: 'devotee', temple_id: null, full_name: 'No Temple' }, {}, '15m');
    tokens.supportGrant = signToken(
      devA1,
      {
        impersonated_by: { id: 999999, email: `suib1_sup_${nonce}@example.test`, role: 'support_executive' },
        impersonation_reason: 'UI-B1 finance lock verification',
      },
      '15m'
    );

    // Create temp NOBYPASSRLS role mirroring updated roles.sql (15 helpers)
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
    app.use(optionalAuth);
    app.use('/api/auth', authRouter);
    app.use('/api', operationsRouter);
    app.use('/api/devotee', devoteePortalRouter);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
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
      // Remove any dynamically registered temp users created by /api/auth/register tests.
      const regUsers = await pool.query(`SELECT id FROM users WHERE email LIKE $1`, [`suib1_%_${nonce}@example.test`]);
      for (const r of regUsers.rows) {
        if (!createdUserIds.includes(r.id)) createdUserIds.push(r.id);
      }

      if (createdBookingIds.length) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      }
      if (createdTempleIds.length) {
        await pool.query(`DELETE FROM seva_slots WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
        await pool.query(`DELETE FROM live_darshan_updates WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      }
      if (createdUserIds.length) {
        await pool.query(`DELETE FROM devotee_profiles WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      }
      if (createdServiceIds.length) {
        await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      }
      if (createdUserIds.length) {
        for (const uid of createdUserIds) {
          await pool.query(`DELETE FROM users WHERE id = $1`, [uid]).catch(async () => {
            await pool.query(`UPDATE users SET is_active = FALSE WHERE id = $1`, [uid]).catch(() => {});
          });
        }
      }
      let retainedTemples = 0;
      if (createdTempleIds.length) {
        for (const tid of createdTempleIds) {
          try {
            await pool.query(`DELETE FROM temples WHERE id = $1`, [tid]);
          } catch {
            // Retained because immutable audit_logs FK (ON DELETE SET NULL) is blocked by trg_audit_logs_immutable.
            retainedTemples++;
            await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = $1`, [tid]).catch(() => {});
          }
        }
      }

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      const remRole = await pool.query(`SELECT COUNT(*)::int AS cnt FROM pg_roles WHERE rolname = $1`, [rlsRole]);
      assert.equal(remRole.rows[0].cnt, 0, 'temp role must be dropped');
      console.log(`[wave1-slice-uib1] cleanup role_rem=${remRole.rows[0].cnt} retained_audit_temples=${retainedTemples}`);
    }
    await closeDb();
  });

  it('15 SECURITY DEFINER helpers and 43/48 FORCE RLS tables remain intact', async () => {
    const fnRes = await pool.query(
      `SELECT p.proname, p.prosecdef, p.proconfig, r.rolname AS owner, r.rolbypassrls,
              has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND p.prosecdef = TRUE
       ORDER BY p.proname`
    );
    assert.equal(fnRes.rows.length, 15);
    for (const name of EXPECTED_HELPER_NAMES) {
      const row = fnRes.rows.find((r) => r.proname === name);
      assert.ok(row, `helper ${name} must exist`);
      assert.equal(row.prosecdef, true);
      assert.deepEqual(row.proconfig, ['search_path=public, pg_temp']);
      assert.equal(row.pub_exec, false);
      assert.equal(row.rolbypassrls, true);
    }

    const rlsRes = await pool.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE relforcerowsecurity)::int AS forced
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'`
    );
    assert.equal(rlsRes.rows[0].total, 48);
    assert.equal(rlsRes.rows[0].forced, 43);
  });

  it('GET /api/services/slot-availability returns accurate non-PII capacity by templeId/slug and masks cross-temple services', async () => {
    // Unauthenticated call by templeId
    const okId = await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&serviceId=${serviceA.id}&date=${slotDate}`);
    assert.equal(okId.status, 200);
    assert.equal(okId.json.temple_id, templeA);
    assert.equal(okId.json.service_id, serviceA.id);
    assert.equal(okId.json.default_slot_capacity, 5);
    const s1 = okId.json.slots.find((s) => s.slot_label === '06:30 AM');
    const s2 = okId.json.slots.find((s) => s.slot_label === '08:30 AM');
    const s3 = okId.json.slots.find((s) => s.slot_label === '06:30 PM');
    assert.deepEqual(s1, { slot_label: '06:30 AM', capacity: 5, booked_count: 3, remaining: 2, sold_out: false });
    assert.deepEqual(s2, { slot_label: '08:30 AM', capacity: 5, booked_count: 5, remaining: 0, sold_out: true });
    assert.deepEqual(s3, { slot_label: '06:30 PM', capacity: 5, booked_count: 0, remaining: 5, sold_out: false });
    const rawStr = JSON.stringify(okId.json);
    assert.doesNotMatch(rawStr, /devotee_name|devotee_phone|email|INTERNAL_ADMIN_NOTE/i);

    // By slug with 3-day window
    const okSlug = await reqJson('GET', `/api/services/slot-availability?slug=${templeASlug}&serviceId=${serviceA.id}&date=${slotDate}&days=3`);
    assert.equal(okSlug.status, 200);
    assert.equal(okSlug.json.dates.length, 3);
    assert.equal(okSlug.json.dates[0].slots[0].booked_count, 3);

    // Validation & masking
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&date=${slotDate}`)).status, 400);
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&serviceId=${serviceA.id}&date=2027-02-31`)).status, 400);
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&serviceId=${serviceA.id}&date=${slotDate}&days=8`)).status, 400);
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=99999999&serviceId=${serviceA.id}&date=${slotDate}`)).status, 404);
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&serviceId=${serviceB.id}&date=${slotDate}`)).status, 404);
    assert.equal((await reqJson('GET', `/api/services/slot-availability?templeId=${templeA}&slug=${templeBSlug}&serviceId=${serviceA.id}&date=${slotDate}`)).status, 404);
  });

  it('GET /api/devotee/bookings/:bookingCode returns own ticket case-insensitively and uniformly 404-masks others', async () => {
    const bk = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'pending', codeSuffix: 'TKT' });

    assert.equal((await reqJson('GET', `/api/devotee/bookings/${bk.booking_code}`)).status, 401);
    assert.equal((await reqJson('GET', `/api/devotee/bookings/${bk.booking_code}`, { token: tokens.noTemple })).status, 403);

    const own = await reqJson('GET', `/api/devotee/bookings/${bk.booking_code.toLowerCase()}`, { token: tokens.devA1 });
    assert.equal(own.status, 200);
    assert.equal(own.json.booking.booking_code, bk.booking_code);
    assert.equal(own.json.booking.temple_slug, templeASlug);
    assert.equal(own.json.booking.service_duration_mins, 45);
    assert.equal(own.json.booking.darshan_status, 'Open');
    assert.equal('discount_reason' in own.json.booking, false);
    assert.equal('prep_checklist' in own.json.booking, false);
    assert.equal('created_by_user_id' in own.json.booking, false);

    // Same-temple other devotee, cross-temple devotee, unknown code => identical 404 RESOURCE_NOT_FOUND
    const other = await reqJson('GET', `/api/devotee/bookings/${bk.booking_code}`, { token: tokens.devA2 });
    const cross = await reqJson('GET', `/api/devotee/bookings/${bk.booking_code}`, { token: tokens.devB1 });
    const miss = await reqJson('GET', `/api/devotee/bookings/BK-NO-SUCH-CODE`, { token: tokens.devA1 });
    assert.equal(other.status, 404);
    assert.equal(other.json.code, 'RESOURCE_NOT_FOUND');
    assert.equal(cross.status, 404);
    assert.equal(cross.json.code, 'RESOURCE_NOT_FOUND');
    assert.equal(miss.status, 404);
    assert.equal(miss.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('POST /api/devotee/bookings/:id/cancel enforces ownership, support-grant lock, slot release, double-cancel, and eligibility rules', async () => {
    const cancelDate = addDays(6);
    await pool.query(
      `INSERT INTO seva_slots (temple_id, pooja_id, slot_date, slot_label, capacity, booked_count)
       VALUES ($1, $2, $3::date, '06:30 PM', 5, 2)
       ON CONFLICT (temple_id, pooja_id, slot_date, slot_label) DO UPDATE SET booked_count = 2`,
      [templeA, serviceA.id, cancelDate]
    );

    const bkPending = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'pending', date: cancelDate, slot: '06:30 PM', qty: 2, codeSuffix: 'PND' });
    const bkWaitlist = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'waitlist', date: cancelDate, slot: '06:30 PM', qty: 1, codeSuffix: 'WL' });
    const bkConfirmed = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'confirmed', date: cancelDate, slot: '06:30 PM', qty: 1, codeSuffix: 'CNF' });
    const bkCompleted = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'completed', date: cancelDate, slot: '06:30 PM', qty: 1, codeSuffix: 'CMP' });
    const bkPast = await insertBooking({ templeId: templeA, service: serviceA, devUser: devA1, status: 'pending', date: pastDate, slot: '06:30 PM', qty: 1, codeSuffix: 'PST' });

    // Auth / guard checks
    assert.equal((await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { body: {} })).status, 401);
    assert.equal((await reqJson('POST', `/api/devotee/bookings/not-an-id/cancel`, { token: tokens.devA1, body: {} })).status, 400);
    assert.equal((await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { token: tokens.noTemple, body: {} })).status, 403);
    const sg = await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { token: tokens.supportGrant, body: { reason: 'support test' } });
    assert.equal(sg.status, 403);
    assert.equal(sg.json.code, 'SUPPORT_FINANCE_LOCKED');

    // Ownership checks
    assert.equal((await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { token: tokens.devA2, body: {} })).status, 404);
    assert.equal((await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { token: tokens.devB1, body: {} })).status, 404);

    // Paid / confirmed / completed / past checks (slot remains 2)
    const cnf = await reqJson('POST', `/api/devotee/bookings/${bkConfirmed.id}/cancel`, { token: tokens.devA1, body: {} });
    assert.equal(cnf.status, 409);
    assert.equal(cnf.json.code, 'COUNTER_CANCELLATION_REQUIRED');
    const cmp = await reqJson('POST', `/api/devotee/bookings/${bkCompleted.id}/cancel`, { token: tokens.devA1, body: {} });
    assert.equal(cmp.status, 409);
    assert.equal(cmp.json.code, 'INVALID_STATUS_TRANSITION');
    const pst = await reqJson('POST', `/api/devotee/bookings/${bkPast.id}/cancel`, { token: tokens.devA1, body: {} });
    assert.equal(pst.status, 409);
    assert.equal(pst.json.code, 'INVALID_STATUS_TRANSITION');

    const slotBefore = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '06:30 PM'`,
      [templeA, serviceA.id, cancelDate]
    );
    assert.equal(slotBefore.rows[0].booked_count, 2);

    // Eligible pending cancel => releases qty=2, writes audit log, touches 0 ledger_entries
    const ledgerBefore = await pool.query(`SELECT COUNT(*)::int AS c FROM ledger_entries WHERE temple_id = $1`, [templeA]);
    const ok = await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, {
      token: tokens.devA1,
      body: { reason: 'Change of travel plans' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.booking.status, 'cancelled');
    assert.equal(ok.json.slotReleased, true);

    const slotAfter = await pool.query(
      `SELECT booked_count FROM seva_slots WHERE temple_id = $1 AND pooja_id = $2 AND slot_date = $3::date AND slot_label = '06:30 PM'`,
      [templeA, serviceA.id, cancelDate]
    );
    assert.equal(slotAfter.rows[0].booked_count, 0);

    const ledgerAfter = await pool.query(`SELECT COUNT(*)::int AS c FROM ledger_entries WHERE temple_id = $1`, [templeA]);
    assert.equal(ledgerAfter.rows[0].c, ledgerBefore.rows[0].c);

    const aud = await pool.query(
      `SELECT action, new_value FROM audit_logs WHERE action = 'booking.devotee_cancelled' AND entity_id = $1`,
      [String(bkPending.id)]
    );
    assert.equal(aud.rows.length, 1);
    assert.equal(aud.rows[0].new_value.slot_released, true);

    // Double cancel => 409, slot remains 0
    const dbl = await reqJson('POST', `/api/devotee/bookings/${bkPending.id}/cancel`, { token: tokens.devA1, body: {} });
    assert.equal(dbl.status, 409);
    assert.equal(dbl.json.code, 'INVALID_STATUS_TRANSITION');

    // Waitlist cancel => 200, slotReleased=false, slot unchanged at 0
    const wl = await reqJson('POST', `/api/devotee/bookings/${bkWaitlist.id}/cancel`, { token: tokens.devA1, body: {} });
    assert.equal(wl.status, 200);
    assert.equal(wl.json.booking.status, 'cancelled');
    assert.equal(wl.json.slotReleased, false);

    // Direct SQL privilege boundary checks on public.devotee_cancel_own_booking
    const testDirect = async ({ scope, templeId, userId, grant = 'false', bookingId }) => {
      const client = await origConnect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        await client.query(`SELECT set_config('app.role_scope', $1, true)`, [scope || '']);
        await client.query(`SELECT set_config('app.current_temple_id', $1, true)`, [templeId ? String(templeId) : '']);
        await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userId ? String(userId) : '']);
        await client.query(`SELECT set_config('app.support_grant_mode', $1, true)`, [grant]);
        const r = await client.query(`SELECT public.devotee_cancel_own_booking($1, 'direct') AS res`, [bookingId]);
        await client.query('ROLLBACK');
        return r.rows[0]?.res;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };

    await assert.rejects(
      () => testDirect({ scope: 'tenant', templeId: templeA, userId: devA1.id, bookingId: bkConfirmed.id }),
      (err) => err && err.code === '42501'
    );
    await assert.rejects(
      () => testDirect({ scope: 'devotee', templeId: templeA, userId: null, bookingId: bkConfirmed.id }),
      (err) => err && err.code === '42501'
    );
    await assert.rejects(
      () => testDirect({ scope: 'devotee', templeId: templeA, userId: devA1.id, grant: 'true', bookingId: bkConfirmed.id }),
      (err) => err && err.code === '42501'
    );
    const wrongUserRes = await testDirect({ scope: 'devotee', templeId: templeA, userId: devA2.id, bookingId: bkConfirmed.id });
    assert.equal(wrongUserRes, null);
  });

  it('POST /api/auth/register resolves temple_slug / temple_id dynamically, hardcodes devotee role, and defaults to temple 1', async () => {
    const eSlug = `suib1_reg_slug_${nonce}@example.test`;
    const rSlug = await reqJson('POST', '/api/auth/register', {
      body: {
        full_name: 'Slug Devotee',
        email: eSlug,
        password: 'TestPassword@123',
        temple_slug: templeBSlug,
        role: 'temple_admin',
      },
    });
    assert.equal(rSlug.status, 201);
    assert.equal(rSlug.json.user.temple_id, templeB);
    assert.equal(rSlug.json.user.role, 'devotee');
    createdUserIds.push(rSlug.json.user.id);

    const eId = `suib1_reg_id_${nonce}@example.test`;
    const rId = await reqJson('POST', '/api/auth/register', {
      body: {
        full_name: 'ID Devotee',
        email: eId,
        password: 'TestPassword@123',
        temple_id: templeA,
        preferred_language: 'ta',
      },
    });
    assert.equal(rId.status, 201);
    assert.equal(rId.json.user.temple_id, templeA);
    assert.equal(rId.json.user.role, 'devotee');
    createdUserIds.push(rId.json.user.id);

    const eDef = `suib1_reg_def_${nonce}@example.test`;
    const rDef = await reqJson('POST', '/api/auth/register', {
      body: {
        full_name: 'Default Devotee',
        email: eDef,
        password: 'TestPassword@123',
      },
    });
    assert.equal(rDef.status, 201);
    assert.equal(rDef.json.user.temple_id, 1);
    assert.equal(rDef.json.user.role, 'devotee');
    createdUserIds.push(rDef.json.user.id);

    const eBad = `suib1_reg_bad_${nonce}@example.test`;
    const rUnknown = await reqJson('POST', '/api/auth/register', {
      body: { full_name: 'Bad', email: eBad, password: 'TestPassword@123', temple_slug: 'no-such-temple-xyz' },
    });
    const rPending = await reqJson('POST', '/api/auth/register', {
      body: { full_name: 'Pend', email: eBad, password: 'TestPassword@123', temple_id: templePending },
    });
    const rMismatch = await reqJson('POST', '/api/auth/register', {
      body: { full_name: 'Mis', email: eBad, password: 'TestPassword@123', temple_id: templeA, temple_slug: templeBSlug },
    });
    assert.equal(rUnknown.status, 404);
    assert.equal(rPending.status, 404);
    assert.equal(rMismatch.status, 404);

    const chk = await pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE email = $1`, [eBad]);
    assert.equal(chk.rows[0].cnt, 0);
  });

  it('PUT /api/devotee/profile and GET /api/devotee/home validate and echo preferred_language', async () => {
    const bad = await reqJson('PUT', '/api/devotee/profile', {
      token: tokens.devA1,
      body: { preferred_language: 'fr' },
    });
    assert.equal(bad.status, 422);
    assert.equal(bad.json.code, 'INVALID_LANGUAGE');

    const updTa = await reqJson('PUT', '/api/devotee/profile', {
      token: tokens.devA1,
      body: { preferred_language: 'ta', gotra: 'Kashyapa' },
    });
    assert.equal(updTa.status, 200);
    assert.equal(updTa.json.preferred_language, 'ta');
    assert.equal(updTa.json.gotra, 'Kashyapa');

    const homeTa = await reqJson('GET', '/api/devotee/home', { token: tokens.devA1 });
    assert.equal(homeTa.status, 200);
    assert.equal(homeTa.json.profile.preferred_language, 'ta');
    assert.equal(homeTa.json.user.preferred_language, 'ta');

    const updEn = await reqJson('PUT', '/api/devotee/profile', {
      token: tokens.devA1,
      body: { preferred_language: 'en' },
    });
    assert.equal(updEn.status, 200);
    assert.equal(updEn.json.preferred_language, 'en');
  });
});
