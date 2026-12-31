import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import devoteePortalRouter from '../src/routes/devoteePortal.js';
import staffHomesRouter from '../src/routes/staffHomes.js';

describe('Wave 1 — Slice 8c-4: devoteePortal & staffHomes under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c4_rls_${nonce}`;
  const createdUserIds = [];
  const createdBookingIds = [];
  const createdServiceIds = [];
  const createdDonationIds = [];
  const createdLeaveIds = [];
  const createdQueueIds = [];
  let temple1;
  let temple2;
  let dev1;
  let dev2;
  let ownBookingId;
  let otherDevBookingId;
  let foreignBookingId;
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
    console.log(`[wave1-slice8c4] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 2`);
    assert.ok(tRes.rows.length >= 2, 'need at least 2 verified temples');
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const mkUser = async (role, tid, label, phone = null) => {
      const email = `s8c4_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, full_name, email, phone, role`,
        [tid, `S8c4 ${label} ${nonce}`, email, phone, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    dev1 = await mkUser('devotee', temple1, 'dev1', '9000400001');
    dev2 = await mkUser('devotee', temple1, 'dev2', '9000400002');
    const priest = await mkUser('priest', temple1, 'priest');
    const counter = await mkUser('counter_staff', temple1, 'counter');
    const gate = await mkUser('gate_staff', temple1, 'gate');

    tokens.dev1 = signToken(dev1, {}, '30m');
    tokens.priest = signToken(priest, {}, '30m');
    tokens.counter = signToken(counter, {}, '30m');
    tokens.gate = signToken(gate, {}, '30m');

    const s1 = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, duration_mins, price, is_active)
       VALUES ($1, $2, 'Daily Seva', 30, 351.00, TRUE) RETURNING id`,
      [temple1, `S8c4 Own Seva ${nonce}`]
    );
    createdServiceIds.push(s1.rows[0].id);

    const b1 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, service_id, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, status, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, '07:00 AM', 251.00, 'UPI', 'confirmed', $7) RETURNING id`,
      [temple1, `S8C4-1-${nonce.slice(-4)}`, s1.rows[0].id, dev1.full_name, dev1.phone, `S8c4 Own Seva ${nonce}`, dev1.id]
    );
    ownBookingId = b1.rows[0].id;
    createdBookingIds.push(ownBookingId);

    const b2 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, status)
       VALUES ($1, $2, $3, $4, 'S8c4 Other Seva', CURRENT_DATE, '08:00 AM', 501.00, 'Cash', 'confirmed') RETURNING id`,
      [temple1, `S8C4-2-${nonce.slice(-4)}`, dev2.full_name, dev2.phone]
    );
    otherDevBookingId = b2.rows[0].id;
    createdBookingIds.push(otherDevBookingId);

    const bf = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, status)
       VALUES ($1, $2, 'Foreign Dev', '9000400099', 'S8c4 Foreign Seva', CURRENT_DATE, '09:00 AM', 1001.00, 'UPI', 'confirmed') RETURNING id`,
      [temple2, `S8C4-F-${nonce.slice(-4)}`]
    );
    foreignBookingId = bf.rows[0].id;
    createdBookingIds.push(foreignBookingId);

    const d1 = await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, donor_email, donor_phone, cause, amount, payment_method, is_anonymous, show_on_donor_wall)
       VALUES ($1, $2, $3, $4, $5, 'Daily Annadhanam', 1116.00, 'UPI', FALSE, TRUE) RETURNING id`,
      [temple1, `S8C4-D1-${nonce.slice(-4)}`, dev1.full_name, dev1.email, dev1.phone]
    );
    createdDonationIds.push(d1.rows[0].id);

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
    await pool.query(`GRANT EXECUTE ON FUNCTION public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.release_seva_slot(INT, INT, DATE, TEXT, INT) TO ${rlsRole}`);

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
    app.use('/api/devotee', devoteePortalRouter);
    app.use('/api', staffHomesRouter);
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

      if (createdQueueIds.length > 0) {
        await pool.query(`DELETE FROM virtual_queue_tokens WHERE id = ANY($1::int[])`, [createdQueueIds]).catch(() => {});
      }
      if (createdLeaveIds.length > 0) {
        await pool.query(`DELETE FROM staff_schedules_leaves WHERE id = ANY($1::int[])`, [createdLeaveIds]).catch(() => {});
      }
      await pool.query(`DELETE FROM devotee_profiles WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      if (createdDonationIds.length > 0) {
        await pool.query(`DELETE FROM donations WHERE id = ANY($1::int[])`, [createdDonationIds]).catch(() => {});
      }
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      }
      if (createdServiceIds.length > 0) {
        await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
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
        console.log(`[wave1-slice8c4] cleanup users deleted=${delRes.rowCount} retained_deactivated=${retRes.rowCount} (audit_logs immutable)`);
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

  it('devoteePortal: public donor wall, auth 401s, own-data isolation, cross-tenant 404, queue join & repeat-booking 42501 under NOBYPASSRLS', async () => {
    const wall = await reqJson('GET', `/api/devotee/donor-wall?templeId=${temple1}`);
    assert.equal(wall.status, 200);
    assert.ok(wall.json.some((d) => d.donor_name === dev1.full_name));
    assert.equal(wall.json[0].donor_phone, undefined);
    assert.equal(wall.json[0].donor_email, undefined);

    for (const [m, p] of [
      ['GET', '/api/devotee/home'],
      ['PUT', '/api/devotee/profile'],
      ['POST', '/api/devotee/queue/join'],
      ['POST', `/api/devotee/repeat-booking/${ownBookingId}`],
    ]) {
      const r = await reqJson(m, p);
      assert.equal(r.status, 401, `${m} ${p} must require auth`);
    }

    const home = await reqJson('GET', '/api/devotee/home', { token: tokens.dev1 });
    assert.equal(home.status, 200);
    assert.ok(home.json.bookings.some((b) => b.id === ownBookingId));
    assert.ok(!home.json.bookings.some((b) => b.id === otherDevBookingId), 'must not leak other devotee booking');
    assert.ok(!home.json.bookings.some((b) => b.id === foreignBookingId), 'must not leak foreign temple booking');
    assert.ok(home.json.donations.some((d) => d.donor_name === dev1.full_name));

    const crossHome = await reqJson('GET', `/api/devotee/home?templeId=${temple2}`, { token: tokens.dev1 });
    assert.equal(crossHome.status, 404);
    assert.equal(crossHome.json.code, 'RESOURCE_NOT_FOUND');

    const prof = await reqJson('PUT', '/api/devotee/profile', {
      token: tokens.dev1,
      body: { gotra: 'Kashyapa', elderly_mode: true },
    });
    assert.equal(prof.status, 200);
    assert.equal(prof.json.gotra, 'Kashyapa');
    assert.equal(prof.json.elderly_mode, true);

    const q1 = await reqJson('POST', '/api/devotee/queue/join', {
      token: tokens.dev1,
      body: { party_size: 2 },
    });
    assert.equal(q1.status, 201);
    createdQueueIds.push(q1.json.id);

    const q2 = await reqJson('POST', '/api/devotee/queue/join', {
      token: tokens.dev1,
      body: { party_size: 2 },
    });
    assert.equal(q2.status, 200);
    assert.equal(q2.json.id, q1.json.id);

    const crossRepeat = await reqJson('POST', `/api/devotee/repeat-booking/${foreignBookingId}`, {
      token: tokens.dev1,
    });
    assert.equal(crossRepeat.status, 404);
    assert.equal(crossRepeat.json.code, 'RESOURCE_NOT_FOUND');

    // Same-temple cross-devotee repeat-booking must return uniform 404 RESOURCE_NOT_FOUND
    const otherRepeat = await reqJson('POST', `/api/devotee/repeat-booking/${otherDevBookingId}`, {
      token: tokens.dev1,
    });
    assert.equal(otherRepeat.status, 404);
    assert.equal(otherRepeat.json.code, 'RESOURCE_NOT_FOUND');

    // Own repeat-booking now follows Task 5 pending-booking flow (server price, zero ledger_entries)
    const ownRepeat = await reqJson('POST', `/api/devotee/repeat-booking/${ownBookingId}`, {
      token: tokens.dev1,
    });
    assert.equal(ownRepeat.status, 201);
    assert.equal(ownRepeat.json.booking.status, 'pending');
    assert.equal(Number(ownRepeat.json.booking.amount), 351);
    createdBookingIds.push(ownRepeat.json.booking.id);
  });

  it('staffHomes: counter & priest homes, Sankalpam PII masking, role 403s & cross-tenant 404 under NOBYPASSRLS', async () => {
    const cDenied = await reqJson('GET', '/api/counter/home', { token: tokens.priest });
    assert.equal(cDenied.status, 403);

    const cOk = await reqJson('GET', '/api/counter/home', { token: tokens.counter });
    assert.equal(cOk.status, 200);
    assert.ok(cOk.json.shiftSummary);
    assert.ok(Array.isArray(cOk.json.services));

    const pDenied = await reqJson('GET', '/api/priest/home', { token: tokens.gate });
    assert.equal(pDenied.status, 403);

    const pOk = await reqJson('GET', '/api/priest/home', { token: tokens.priest });
    assert.equal(pOk.status, 200);
    const mine = pOk.json.poojas.find((b) => b.id === ownBookingId);
    assert.ok(mine, 'priest home must include temple1 booking');
    assert.ok(!pOk.json.poojas.some((b) => b.id === foreignBookingId), 'must not leak foreign temple booking');
    for (const forbidden of ['devotee_phone', 'phone', 'devotee_email', 'email', 'amount', 'payment_mode', 'payment_split']) {
      assert.equal(mine[forbidden], undefined, `priest payload must mask ${forbidden}`);
    }

    const sOk = await reqJson('PATCH', `/api/priest/bookings/${ownBookingId}/sanctum-status`, {
      token: tokens.priest,
      body: { sanctum_status: 'in_progress' },
    });
    assert.equal(sOk.status, 200);
    assert.equal(sOk.json.sanctum_status, 'in_progress');

    const sCross = await reqJson('PATCH', `/api/priest/bookings/${foreignBookingId}/sanctum-status`, {
      token: tokens.priest,
      body: { sanctum_status: 'in_progress' },
    });
    assert.equal(sCross.status, 404);
    assert.equal(sCross.json.code, 'RESOURCE_NOT_FOUND');

    const leave = await reqJson('POST', '/api/priest/leave', {
      token: tokens.priest,
      body: { reason: `S8c4 test ${nonce}` },
    });
    assert.equal(leave.status, 201);
    createdLeaveIds.push(leave.json.id);
  });
});
