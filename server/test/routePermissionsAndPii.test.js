import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import templeOpsRouter from '../src/routes/templeOps.js';
import staffHomesRouter from '../src/routes/staffHomes.js';

describe('Task 7: Route Permissions, Domain Keys (Roster/Inventory/Festivals) & Priest Sankalpam PII Masking', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdBookingIds = [];
  const createdFestivalIds = [];
  const createdInventoryIds = [];
  const createdRosterIds = [];
  let temple1;
  let temple2;
  let fest1;
  let fest2;
  let booking1;
  let booking2;
  let tokens = {};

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
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'migrations must be idempotent');
    assert.ok(mig2.skipped.includes('0004'), 'migration 0004 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task7] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    // Issue JWTs for domain roles (note: users_role_check expansion is tracked separately)
    const makeTok = (id, role, temple_id) =>
      signToken({ id, email: `${role}_${nonce}@example.test`, role, temple_id, full_name: `Task7 ${role}` }, {}, '30m');

    tokens.temple_admin = makeTok(99001, 'temple_admin', temple1);
    tokens.priest_coordinator = makeTok(99002, 'priest_coordinator', temple1);
    tokens.priest = makeTok(99003, 'priest', temple1);
    tokens.storekeeper = makeTok(99004, 'storekeeper', temple1);
    tokens.event_lead = makeTok(99005, 'event_lead', temple1);
    tokens.accountant = makeTok(99006, 'accountant', temple1);
    tokens.counter_staff = makeTok(99007, 'counter_staff', temple1);

    const f1 = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, capacity, status)
       VALUES ($1, $2, CURRENT_DATE + 10, 50, 'upcoming') RETURNING id`,
      [temple1, `Task7 Fest1 ${nonce}`]
    );
    fest1 = f1.rows[0].id;
    createdFestivalIds.push(fest1);

    const f2 = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, capacity, status)
       VALUES ($1, $2, CURRENT_DATE + 10, 50, 'upcoming') RETURNING id`,
      [temple2, `Task7 Fest2 ${nonce}`]
    );
    fest2 = f2.rows[0].id;
    createdFestivalIds.push(fest2);

    const b1 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, gotra, nakshatra, service_name, booking_date, time_slot, amount, payment_mode, status, family_members)
       VALUES ($1, $2, 'Sankalpam Devotee', '9876543210', 'Bharadwaja', 'Rohini', 'Task7 Archana', CURRENT_DATE, '07:00 AM', 501.00, 'UPI', 'confirmed', '[{"name":"Child A","nakshatra":"Ashwini"}]'::jsonb)
       RETURNING id`,
      [temple1, `BK-T7A-${nonce.slice(-6)}`]
    );
    booking1 = b1.rows[0].id;
    createdBookingIds.push(booking1);

    const b2 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status)
       VALUES ($1, $2, 'Foreign Devotee', '9000000000', 'Task7 Foreign', CURRENT_DATE, '07:00 AM', 100.00, 'confirmed')
       RETURNING id`,
      [temple2, `BK-T7B-${nonce.slice(-6)}`]
    );
    booking2 = b2.rows[0].id;
    createdBookingIds.push(booking2);

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', templeOpsRouter);
    app.use('/api', staffHomesRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdRosterIds.length > 0) {
        await pool.query(`DELETE FROM staff_schedules_leaves WHERE id = ANY($1::int[])`, [createdRosterIds]);
      }
      if (createdInventoryIds.length > 0) {
        await pool.query(`DELETE FROM inventory_items WHERE id = ANY($1::int[])`, [createdInventoryIds]);
      }
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
      }
      if (createdFestivalIds.length > 0) {
        await pool.query(`DELETE FROM festivals WHERE id = ANY($1::int[])`, [createdFestivalIds]);
      }
    }
    await closeDb();
  });

  it('rejects unauthorized roles on PATCH /ops/festivals/:id and priest endpoints (403)', async () => {
    const badFest = await reqJson('PATCH', `/api/ops/festivals/${fest1}`, {
      token: tokens.counter_staff,
      body: { title: 'Nope' },
    });
    assert.equal(badFest.status, 403);

    const badPriestHome = await reqJson('GET', '/api/priest/home', { token: tokens.counter_staff });
    assert.equal(badPriestHome.status, 403);

    const badSanctum = await reqJson('PATCH', `/api/priest/bookings/${booking1}/sanctum-status`, {
      token: tokens.accountant,
      body: { sanctum_status: 'in_progress' },
    });
    assert.equal(badSanctum.status, 403);

    const badLeave = await reqJson('POST', '/api/priest/leave', {
      token: tokens.storekeeper,
      body: { reason: 'Nope' },
    });
    assert.equal(badLeave.status, 403);
  });

  it('allows priest_coordinator, storekeeper, and event_lead on domain routes without Settings & RBAC', async () => {
    const rosterAdd = await reqJson('POST', '/api/ops/staff-roster', {
      token: tokens.priest_coordinator,
      body: { staff_name: `Task7 Priest ${nonce}` },
    });
    assert.equal(rosterAdd.status, 201);
    createdRosterIds.push(rosterAdd.json.id);

    const invAdd = await reqJson('POST', '/api/ops/inventory', {
      token: tokens.storekeeper,
      body: { name: `Task7 Camphor ${nonce}`, category: 'Pooja', quantity: 5, unit: 'kg' },
    });
    assert.equal(invAdd.status, 201);
    createdInventoryIds.push(invAdd.json.id);

    const festPatch = await reqJson('PATCH', `/api/ops/festivals/${fest1}`, {
      token: tokens.event_lead,
      body: { title: `Task7 Fest1 Updated ${nonce}` },
    });
    assert.equal(festPatch.status, 200);

    // Ensure accountant/counter_staff cannot write roster or inventory
    const deniedRoster = await reqJson('POST', '/api/ops/staff-roster', {
      token: tokens.accountant,
      body: { staff_name: 'Denied' },
    });
    assert.equal(deniedRoster.status, 403);

    const deniedInv = await reqJson('POST', '/api/ops/inventory', {
      token: tokens.accountant,
      body: { item_name: 'Denied' },
    });
    assert.equal(deniedInv.status, 403);
  });

  it('masks devotee PII and financial totals from priest Sankalpam queue', async () => {
    const res = await reqJson('GET', '/api/priest/home', { token: tokens.priest });
    assert.equal(res.status, 200);
    const item = res.json.poojas.find((p) => p.id === booking1);
    assert.ok(item, 'booking1 should appear in priest Sankalpam queue');

    // Ritual-required fields MUST be present
    assert.equal(item.devotee_name, 'Sankalpam Devotee');
    assert.equal(item.gotra, 'Bharadwaja');
    assert.equal(item.nakshatra, 'Rohini');
    assert.ok(Array.isArray(item.family_members) && item.family_members.length === 1);

    // PII & financial totals MUST be omitted
    for (const forbidden of ['devotee_phone', 'phone', 'email', 'devotee_email', 'address', 'pan', 'amount', 'payment_mode', 'total_amount']) {
      assert.equal(Object.prototype.hasOwnProperty.call(item, forbidden), false, `must omit ${forbidden}`);
    }
  });

  it('returns uniform 404 RESOURCE_NOT_FOUND for cross-tenant festival and priest booking probes', async () => {
    const fCross = await reqJson('PATCH', `/api/ops/festivals/${fest2}`, {
      token: tokens.event_lead,
      body: { title: 'Cross' },
    });
    const fMissing = await reqJson('PATCH', `/api/ops/festivals/999999999`, {
      token: tokens.event_lead,
      body: { title: 'Missing' },
    });
    assert.equal(fCross.status, 404);
    assert.equal(fMissing.status, 404);
    assert.deepEqual(fCross.json, fMissing.json);
    assert.equal(fCross.json.code, 'RESOURCE_NOT_FOUND');

    const bCross = await reqJson('PATCH', `/api/priest/bookings/${booking2}/sanctum-status`, {
      token: tokens.priest,
      body: { sanctum_status: 'in_progress' },
    });
    const bMissing = await reqJson('PATCH', `/api/priest/bookings/999999999/sanctum-status`, {
      token: tokens.priest,
      body: { sanctum_status: 'in_progress' },
    });
    assert.equal(bCross.status, 404);
    assert.equal(bMissing.status, 404);
    assert.deepEqual(bCross.json, bMissing.json);
    assert.equal(bCross.json.code, 'RESOURCE_NOT_FOUND');
  });
});
