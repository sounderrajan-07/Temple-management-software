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

describe('Wave 1 — Migration 0016: devotee_user_id ownership & anti-spoofing RLS', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0016_rls_${nonce}`;
  const sharedPhone = `9888${String(Date.now()).slice(-6)}`;
  const sharedEmail = `m0016_shared_${nonce}@example.test`;

  let templeA;
  let templeB;
  let serviceA;
  let devA;
  let devB;
  let staffA;
  let devOtherTemple;
  let tokens = {};

  let devABookingId;
  let devADonationId;
  let donorWallDonationId;
  let legacyNullBookingId;
  let legacyNullDonationId;

  const createdTempleIds = [];
  const createdUserIds = [];
  const createdServiceIds = [];
  const createdBookingIds = [];
  const createdDonationIds = [];
  const createdLedgerRefs = [];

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
    console.log(`[wave1-m0016] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0016 Temp A ${nonce}`, `m0016-a-${nonce}`.toLowerCase()]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0016 Temp B ${nonce}`, `m0016-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, duration_mins, price, is_active)
       VALUES ($1, $2, 'Archana', 30, 150.00, TRUE) RETURNING id, name, price`,
      [templeA, `M0016 Archana ${nonce}`]
    );
    serviceA = svcRes.rows[0];
    createdServiceIds.push(serviceA.id);

    const mkUser = async ({ role, templeId, label, phone = null, email }) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, role, full_name, email, phone`,
        [templeId, `M0016 ${label} ${nonce}`, email, phone, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    devA = await mkUser({
      role: 'devotee',
      templeId: templeA,
      label: 'devA',
      phone: sharedPhone,
      email: sharedEmail,
    });
    // Distinct login email, SAME phone number to simulate shared family/recycled phone.
    devB = await mkUser({
      role: 'devotee',
      templeId: templeA,
      label: 'devB',
      phone: sharedPhone,
      email: `m0016_devb_${nonce}@example.test`,
    });
    staffA = await mkUser({
      role: 'temple_admin',
      templeId: templeA,
      label: 'staffA',
      phone: '9444600001',
      email: `m0016_staffa_${nonce}@example.test`,
    });
    devOtherTemple = await mkUser({
      role: 'devotee',
      templeId: templeB,
      label: 'devOther',
      phone: '9444600002',
      email: `m0016_other_${nonce}@example.test`,
    });

    for (const [k, u] of Object.entries({ devA, devB, staffA, devOtherTemple })) {
      tokens[k] = signToken(u);
    }

    // Legacy staff-entered rows with devotee_user_id = NULL (should stay accessible via fallback).
    const legB = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_id, service_name, booking_date, time_slot, amount, quantity, payment_mode, channel, status)
       VALUES ($1, $2, 'Legacy Devotee', $3, $4, $5, CURRENT_DATE + 3, '07:00 AM', 150.00, 1, 'Cash', 'counter', 'confirmed')
       RETURNING id`,
      [templeA, `M16LEG-${nonce.slice(-6)}`, sharedPhone, serviceA.id, serviceA.name]
    );
    legacyNullBookingId = legB.rows[0].id;
    createdBookingIds.push(legacyNullBookingId);

    const legD = await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, donor_phone, donor_email, cause, amount, payment_method, is_80g, is_anonymous, show_on_donor_wall)
       VALUES ($1, $2, 'Legacy Donor', $3, $4, 'General', 251.00, 'Cash', TRUE, FALSE, FALSE)
       RETURNING id`,
      [templeA, `M16LGD-${nonce.slice(-6)}`, sharedPhone, sharedEmail]
    );
    legacyNullDonationId = legD.rows[0].id;
    createdDonationIds.push(legacyNullDonationId);

    // Public opt-in donor wall row owned by devA.
    const wallD = await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, devotee_user_id, donor_name, donor_phone, donor_email, cause, amount, payment_method, is_80g, is_anonymous, show_on_donor_wall)
       VALUES ($1, $2, $3, 'Wall Donor A', $4, $5, 'Annadhanam', 501.00, 'UPI', TRUE, FALSE, TRUE)
       RETURNING id`,
      [templeA, `M16WL-${nonce.slice(-6)}`, devA.id, sharedPhone, sharedEmail]
    );
    donorWallDonationId = wallD.rows[0].id;
    createdDonationIds.push(donorWallDonationId);

    // Provision temporary NOBYPASSRLS role mirroring roles.sql.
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
    app.use('/api', operationsRouter);
    app.use('/api/devotee', devoteePortalRouter);
    app.use((err, _req, res, _next) => {
      console.error('[wave1-m0016] error:', err);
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

      if (createdLedgerRefs.length) {
        await pool.query(`DELETE FROM ledger_entries WHERE temple_id = ANY($1::int[]) AND reference_code = ANY($2::text[])`, [createdTempleIds, createdLedgerRefs]).catch(() => {});
      }
      await pool.query(`DELETE FROM notification_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE id = ANY($1::int[])`, [createdDonationIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM devotee_profiles WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log('[wave1-m0016] audit_logs rows retained (append-only trg_audit_logs_immutable)');
    }
    await closeDb();
  });

  it('has nullable devotee_user_id columns and partial indexes on bookings & donations', async () => {
    const cols = await pool.query(
      `SELECT table_name, column_name, is_nullable, data_type
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('bookings', 'donations')
         AND column_name = 'devotee_user_id'
       ORDER BY table_name`
    );
    assert.equal(cols.rows.length, 2);
    for (const c of cols.rows) {
      assert.equal(c.is_nullable, 'YES');
      assert.equal(c.data_type, 'integer');
    }

    const idx = await pool.query(
      `SELECT indexname, indexdef
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND indexname IN ('idx_bookings_temple_devotee_user', 'idx_donations_temple_devotee_user')
       ORDER BY indexname`
    );
    assert.equal(idx.rows.length, 2);
    assert.match(idx.rows[0].indexdef, /WHERE \(devotee_user_id IS NOT NULL\)/);
    assert.match(idx.rows[1].indexdef, /WHERE \(devotee_user_id IS NOT NULL\)/);
  });

  it('POST /bookings ignores spoofed devotee_user_id for devotees and enforces same-temple devotee check for staff', async () => {
    const futureDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

    // Devotee A tries to spoof devotee_user_id = devB.id -> must save devA.id!
    const resA = await reqJson('POST', '/api/bookings', {
      token: tokens.devA,
      body: {
        temple_id: templeA,
        service_id: serviceA.id,
        devotee_name: 'Devotee A',
        devotee_phone: sharedPhone,
        booking_date: futureDate,
        time_slot: '08:00 AM',
        quantity: 1,
        devotee_user_id: devB.id,
      },
    });
    assert.equal(resA.status, 201, JSON.stringify(resA.json));
    assert.equal(resA.json.booking.devotee_user_id, devA.id);
    assert.equal(resA.json.booking.status, 'pending');
    devABookingId = resA.json.booking.id;
    createdBookingIds.push(devABookingId);

    // Staff passing cross-temple devotee_user_id -> 404 RESOURCE_NOT_FOUND
    const badCross = await reqJson('POST', '/api/bookings', {
      token: tokens.staffA,
      body: {
        service_id: serviceA.id,
        devotee_name: 'Cross Temple',
        devotee_phone: sharedPhone,
        booking_date: futureDate,
        time_slot: '09:00 AM',
        devotee_user_id: devOtherTemple.id,
      },
    });
    assert.equal(badCross.status, 404);
    assert.equal(badCross.json.code, 'RESOURCE_NOT_FOUND');

    // Staff passing staff user as devotee_user_id -> 404 RESOURCE_NOT_FOUND
    const badStaff = await reqJson('POST', '/api/bookings', {
      token: tokens.staffA,
      body: {
        service_id: serviceA.id,
        devotee_name: 'Staff Spoof',
        devotee_phone: sharedPhone,
        booking_date: futureDate,
        time_slot: '09:00 AM',
        devotee_user_id: staffA.id,
      },
    });
    assert.equal(badStaff.status, 404);
    assert.equal(badStaff.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('POST /donations validates optional devotee_user_id and links strictly to same-temple devotee', async () => {
    // Reject cross-temple devotee_user_id
    const badCross = await reqJson('POST', '/api/donations', {
      token: tokens.staffA,
      body: {
        donor_name: 'Bad Cross',
        donor_phone: sharedPhone,
        amount: 101,
        devotee_user_id: devOtherTemple.id,
      },
    });
    assert.equal(badCross.status, 404);
    assert.equal(badCross.json.code, 'RESOURCE_NOT_FOUND');

    // Accept valid same-temple devotee_user_id = devA.id (private, not on donor wall)
    const okRes = await reqJson('POST', '/api/donations', {
      token: tokens.staffA,
      body: {
        donor_name: 'Devotee A Private Gift',
        donor_phone: sharedPhone,
        donor_email: sharedEmail,
        cause: 'Nitya Pooja',
        amount: 1001,
        payment_method: 'UPI',
        show_on_donor_wall: false,
        devotee_user_id: devA.id,
      },
    });
    assert.equal(okRes.status, 201, JSON.stringify(okRes.json));
    assert.equal(okRes.json.donation.devotee_user_id, devA.id);
    devADonationId = okRes.json.donation.id;
    createdDonationIds.push(devADonationId);
    createdLedgerRefs.push(okRes.json.donation.receipt_no);
  });

  it('isolates shared-phone devotees on GET /devotee/home and repeat-booking while preserving legacy NULL fallback & donor wall', async () => {
    const homeA = await reqJson('GET', '/api/devotee/home', { token: tokens.devA });
    assert.equal(homeA.status, 200, JSON.stringify(homeA.json));
    const homeABookingIds = homeA.json.bookings.map((b) => b.id);
    const homeADonationIds = homeA.json.donations.map((d) => d.id);
    assert.ok(homeABookingIds.includes(devABookingId), 'devA must see own booking');
    assert.ok(!homeABookingIds.includes(legacyNullBookingId), '0018 p_bookings_select_rls blocks unowned NULL-creator bookings from devotees');
    assert.ok(homeADonationIds.includes(devADonationId), 'devA must see own donation');
    assert.ok(homeADonationIds.includes(legacyNullDonationId), 'devA sees legacy NULL donation via email/phone fallback');

    const homeB = await reqJson('GET', '/api/devotee/home', { token: tokens.devB });
    assert.equal(homeB.status, 200, JSON.stringify(homeB.json));
    const homeBBookingIds = homeB.json.bookings.map((b) => b.id);
    const homeBDonationIds = homeB.json.donations.map((d) => d.id);
    assert.ok(!homeBBookingIds.includes(devABookingId), 'devB MUST NOT see devA owned booking despite shared phone');
    assert.ok(!homeBDonationIds.includes(devADonationId), 'devB MUST NOT see devA owned private donation despite shared phone');
    assert.ok(!homeBBookingIds.includes(legacyNullBookingId), '0018 p_bookings_select_rls blocks unowned NULL-creator bookings from devB too');

    // Public donor wall still displays opt-in owned donation.
    const wall = await reqJson('GET', `/api/devotee/donor-wall?templeId=${templeA}`);
    assert.equal(wall.status, 200);
    assert.ok(wall.json.some((d) => d.id === donorWallDonationId), 'donor-wall must keep opt-in devA donation visible');

    // devB cannot repeat devA's owned booking despite shared phone -> 404 RESOURCE_NOT_FOUND
    const repB = await reqJson('POST', `/api/devotee/repeat-booking/${devABookingId}`, {
      token: tokens.devB,
      body: { booking_date: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10) },
    });
    assert.equal(repB.status, 404);
    assert.equal(repB.json.code, 'RESOURCE_NOT_FOUND');

    // devA repeats own booking -> 201 pending, devotee_user_id = devA.id, 0 ledger entries
    const repA = await reqJson('POST', `/api/devotee/repeat-booking/${devABookingId}`, {
      token: tokens.devA,
      body: { booking_date: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10) },
    });
    assert.equal(repA.status, 201, JSON.stringify(repA.json));
    assert.equal(repA.json.booking.status, 'pending');
    assert.equal(repA.json.booking.devotee_user_id, devA.id);
    assert.equal(repA.json.booking.created_by_user_id, devA.id);
    createdBookingIds.push(repA.json.booking.id);

    const ledgerCheck = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [templeA, repA.json.booking.booking_code]
    );
    assert.equal(ledgerCheck.rows[0].cnt, 0);
  });

  it('enforces DB-layer RLS anti-spoofing, private donation isolation, cross-tenant, and support-grant locks', async () => {
    // 1. Direct DB spoofed INSERT by devA with devotee_user_id = devB.id fails with 42501.
    await assert.rejects(
      async () => {
        await withTenantContext(
          pool,
          { roleScope: 'devotee', templeId: templeA, userId: devA.id },
          async (client) => {
            await client.query(
              `INSERT INTO bookings (temple_id, booking_code, devotee_user_id, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status)
               VALUES ($1, $2, $3, 'Spoof', $4, 'Archana', CURRENT_DATE + 5, '10:00 AM', 100.00, 'pending')`,
              [templeA, `M16SPF-${nonce.slice(-6)}`, devB.id, sharedPhone]
            );
          }
        );
      },
      (err) => err && err.code === '42501'
    );

    // 2. Direct DB INSERT with support_grant_mode = 'true' fails with 42501.
    await assert.rejects(
      async () => {
        await withTenantContext(
          pool,
          { roleScope: 'devotee', templeId: templeA, userId: devA.id, supportGrantMode: true },
          async (client) => {
            await client.query(
              `INSERT INTO bookings (temple_id, booking_code, devotee_user_id, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status)
               VALUES ($1, $2, $3, 'GrantBlock', $4, 'Archana', CURRENT_DATE + 5, '10:00 AM', 100.00, 'pending')`,
              [templeA, `M16SGM-${nonce.slice(-6)}`, devA.id, sharedPhone]
            );
          }
        );
      },
      (err) => err && err.code === '42501'
    );

    // 3. Direct DB SELECT on donations by devB MUST hide devA's private owned donation.
    const devBDonRows = await withTenantContext(
      pool,
      { roleScope: 'devotee', templeId: templeA, userId: devB.id },
      async (client) => {
        const r = await client.query(`SELECT id FROM donations WHERE temple_id = $1`, [templeA]);
        return r.rows.map((x) => x.id);
      }
    );
    assert.ok(!devBDonRows.includes(devADonationId), 'DB RLS must hide devA private donation from devB');
    assert.ok(devBDonRows.includes(donorWallDonationId), 'DB RLS must allow opt-in donor wall row');

    // 4. Cross-tenant devotee cannot see templeA donations.
    const otherRows = await withTenantContext(
      pool,
      { roleScope: 'devotee', templeId: templeB, userId: devOtherTemple.id },
      async (client) => {
        const r = await client.query(`SELECT id FROM donations WHERE temple_id = $1`, [templeA]);
        return r.rows;
      }
    );
    assert.equal(otherRows.length, 0);
  });
});
