import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';
import templeOpsRouter from '../src/routes/templeOps.js';

describe('Task 5 (P0-3): Bookings & Festival Registration Auth, Server Pricing & Pending State', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdUserIds = [];
  const createdServiceIds = [];
  const createdFestivalIds = [];
  const createdBookingIds = [];

  let temple1;
  let temple2;
  let devoteeUser;
  let devoteeToken;
  let staffUser;
  let staffToken;
  let testService;
  let testFestival;
  let otherTempleFestival;
  const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  async function reqJson(method, path, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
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
    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[task5] mode=${db.mode}`);

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const u1 = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'Task5 Devotee', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'devotee', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `task5_dev_${nonce}@example.test`]
    );
    devoteeUser = u1.rows[0];
    createdUserIds.push(devoteeUser.id);
    devoteeToken = signToken(devoteeUser, {}, '1h');

    const u2 = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'Task5 Staff', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'counter_staff', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `task5_staff_${nonce}@example.test`]
    );
    staffUser = u2.rows[0];
    createdUserIds.push(staffUser.id);
    staffToken = signToken(staffUser, {}, '1h');

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, price, is_active)
       VALUES ($1, $2, 'Archana', 'Shiva', 251.50, TRUE)
       RETURNING id, name, price`,
      [temple1, `Task5 Seva ${nonce}`]
    );
    testService = svcRes.rows[0];
    createdServiceIds.push(testService.id);

    const f1 = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, capacity, registered_count, status)
       VALUES ($1, $2, $3, 2, 0, 'upcoming')
       RETURNING id, temple_id, capacity`,
      [temple1, `Task5 Fest ${nonce}`, futureDate]
    );
    testFestival = f1.rows[0];
    createdFestivalIds.push(testFestival.id);

    const f2 = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, capacity, registered_count, status)
       VALUES ($1, $2, $3, 10, 0, 'upcoming')
       RETURNING id, temple_id, capacity`,
      [temple2, `Task5 Foreign Fest ${nonce}`, futureDate]
    );
    otherTempleFestival = f2.rows[0];
    createdFestivalIds.push(otherTempleFestival.id);

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', operationsRouter);
    app.use('/api', templeOpsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM notification_logs WHERE message_preview LIKE $1`, [`%Task5 Seva ${nonce}%`]);
        await pool.query(`DELETE FROM ledger_entries WHERE description LIKE $1`, [`%Task5 Seva ${nonce}%`]);
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
      }
      if (createdFestivalIds.length > 0) {
        await pool.query(`DELETE FROM festival_registrations WHERE festival_id = ANY($1::int[])`, [createdFestivalIds]);
        await pool.query(`DELETE FROM festivals WHERE id = ANY($1::int[])`, [createdFestivalIds]);
      }
      if (createdServiceIds.length > 0) {
        await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]);
      }
      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
      }
    }
    await closeDb();
  });

  it('rejects unauthenticated POST /bookings and POST /ops/festivals/:id/register with 401', async () => {
    const b = await reqJson('POST', '/api/bookings', {
      body: {
        temple_id: temple1,
        devotee_name: 'Anon',
        devotee_phone: '9999999999',
        service_id: testService.id,
        service_name: testService.name,
        booking_date: futureDate,
        time_slot: '08:00 AM',
      },
    });
    assert.equal(b.status, 401);

    const f = await reqJson('POST', `/api/ops/festivals/${testFestival.id}/register`, {
      body: { temple_id: temple1, devotee_name: 'Anon', devotee_phone: '9999999999' },
    });
    assert.equal(f.status, 401);
  });

  it('rejects client-supplied price/total override fields with 422 SERVER_DERIVED_FIELD and zero DB writes', async () => {
    const badBooking = await reqJson('POST', '/api/bookings', {
      token: devoteeToken,
      body: {
        temple_id: temple1,
        devotee_name: 'Tamper User',
        devotee_phone: '9999999999',
        service_id: testService.id,
        service_name: testService.name,
        booking_date: futureDate,
        time_slot: '08:00 AM',
        amount: 1,
        discount_amount: 200,
      },
    });
    assert.equal(badBooking.status, 422);
    assert.equal(badBooking.json.code, 'SERVER_DERIVED_FIELD');

    const badFest = await reqJson('POST', `/api/ops/festivals/${testFestival.id}/register`, {
      token: devoteeToken,
      body: { temple_id: temple1, devotee_name: 'Tamper', devotee_phone: '9999999999', totalAmount: 0 },
    });
    assert.equal(badFest.status, 422);
    assert.equal(badFest.json.code, 'SERVER_DERIVED_FIELD');

    const cnt = await pool.query(`SELECT COUNT(*)::int AS c FROM bookings WHERE service_id = $1`, [testService.id]);
    assert.equal(cnt.rows[0].c, 0);
  });

  it('computes booking price server-side and persists pending with zero premature ledger_entries', async () => {
    const res = await reqJson('POST', '/api/bookings', {
      token: devoteeToken,
      body: {
        temple_id: temple1,
        devotee_name: 'Verified Devotee',
        devotee_phone: '9876543210',
        service_id: testService.id,
        service_name: testService.name,
        booking_date: futureDate,
        time_slot: '09:00 AM',
        quantity: 2,
        status: 'confirmed', // client attempt to force confirmed must be ignored
      },
    });
    assert.equal(res.status, 201);
    const bk = res.json.booking;
    createdBookingIds.push(bk.id);

    assert.equal(bk.status, 'pending', 'must remain pending until payment verification');
    assert.equal(Number(bk.amount), 503.0, '2 x 251.50 must equal 503.00 computed server-side');
    assert.equal(bk.created_by_user_id, devoteeUser.id);
    assert.ok(bk.payment_expires_at, 'payment_expires_at must be set');

    const ledgerRes = await pool.query(
      `SELECT COUNT(*)::int AS c FROM ledger_entries WHERE reference_code = $1`,
      [bk.booking_code]
    );
    assert.equal(ledgerRes.rows[0].c, 0, 'no premature ledger posting before payment verification');
  });

  it('masks cross-tenant festival/temple probes with uniform 404 RESOURCE_NOT_FOUND', async () => {
    const foreign = await reqJson('POST', `/api/ops/festivals/${otherTempleFestival.id}/register`, {
      token: staffToken,
      body: { devotee_name: 'Probe', devotee_phone: '9999999999' },
    });
    const missing = await reqJson('POST', `/api/ops/festivals/999999999/register`, {
      token: staffToken,
      body: { devotee_name: 'Probe', devotee_phone: '9999999999' },
    });
    assert.equal(foreign.status, 404);
    assert.equal(missing.status, 404);
    assert.deepEqual(foreign.json, missing.json);
    assert.equal(foreign.json.code, 'RESOURCE_NOT_FOUND');

    const crossBooking = await reqJson('POST', '/api/bookings', {
      token: staffToken,
      body: {
        temple_id: temple2,
        devotee_name: 'Probe',
        devotee_phone: '9999999999',
        service_id: testService.id,
        booking_date: futureDate,
        time_slot: '10:00 AM',
      },
    });
    assert.equal(crossBooking.status, 404);
    assert.equal(crossBooking.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('enforces festival capacity atomically under parallel requests (2 succeed, 3 get 409)', async () => {
    const attempts = Array.from({ length: 5 }, (_, i) =>
      reqJson('POST', `/api/ops/festivals/${testFestival.id}/register`, {
        token: devoteeToken,
        body: {
          temple_id: temple1,
          devotee_name: `Racer ${i}`,
          devotee_phone: `900000000${i}`,
          members_count: 1,
        },
      })
    );
    const results = await Promise.all(attempts);
    const created = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    assert.equal(created.length, 2, `Expected exactly 2 created, got ${created.length}`);
    assert.equal(conflicts.length, 3, `Expected exactly 3 conflicts, got ${conflicts.length}`);

    const fCheck = await pool.query(`SELECT registered_count FROM festivals WHERE id = $1`, [testFestival.id]);
    assert.equal(Number(fCheck.rows[0].registered_count), 2);
  });
});
