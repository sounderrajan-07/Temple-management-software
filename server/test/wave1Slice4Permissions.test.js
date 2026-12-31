import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';
import templeOpsRouter from '../src/routes/templeOps.js';
import rbacRouter from '../src/routes/rbac.js';

describe('Wave 1 — Slice 4: Remaining operations.js & templeOps.js Route Guards + Festival Perm Alignment', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdBookingIds = [];
  const createdFestivalIds = [];
  const createdTicketIds = [];
  const createdUserIds = [];
  let temple1;
  let temple2;
  let booking1;
  let booking2;
  let ticket2;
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
    console.log(`[wave1-slice4] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const mkTok = (role) =>
      signToken({ id: null, email: `s4_${role}_${nonce}@example.test`, role, temple_id: temple1, full_name: `S4 ${role}` }, {}, '30m');

    for (const role of [
      'temple_admin',
      'accountant',
      'counter_staff',
      'event_lead',
      'priest',
      'comms_coordinator',
      'gate_staff',
      'volunteer',
      'storekeeper',
      'devotee',
    ]) {
      tokens[role] = mkTok(role);
    }

    const b1 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status)
       VALUES ($1, $2, 'S4 T1 Devotee', '9840000001', 'Archana', CURRENT_DATE, '07:00 AM', 100.00, 'confirmed') RETURNING id`,
      [temple1, `BK-S4A-${nonce.slice(-6)}`]
    );
    booking1 = b1.rows[0].id;
    createdBookingIds.push(booking1);

    const b2 = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status)
       VALUES ($1, $2, 'S4 T2 Devotee', '9840000002', 'Archana', CURRENT_DATE, '07:00 AM', 100.00, 'confirmed') RETURNING id`,
      [temple2, `BK-S4B-${nonce.slice(-6)}`]
    );
    booking2 = b2.rows[0].id;
    createdBookingIds.push(booking2);

    const t2 = await pool.query(
      `INSERT INTO support_tickets (ticket_code, temple_id, created_by_email, subject, category, priority, status, sla_due_at)
       VALUES ($1, $2, $3, 'Foreign Ticket', 'General', 'medium', 'open', NOW() + INTERVAL '4 hours') RETURNING id`,
      [`TKT-S4-${nonce.slice(-6)}`, temple2, `t2_${nonce}@example.test`]
    );
    ticket2 = t2.rows[0].id;
    createdTicketIds.push(ticket2);

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', operationsRouter);
    app.use('/api', templeOpsRouter);
    app.use('/api/rbac', rbacRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdTicketIds.length > 0) {
        await pool.query(`DELETE FROM support_ticket_messages WHERE ticket_id = ANY($1::int[])`, [createdTicketIds]);
        await pool.query(`DELETE FROM support_tickets WHERE id = ANY($1::int[])`, [createdTicketIds]);
      }
      if (createdFestivalIds.length > 0) {
        await pool.query(`DELETE FROM festivals WHERE id = ANY($1::int[])`, [createdFestivalIds]);
      }
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
      }
      if (createdUserIds.length > 0) {
        await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        );
        await pool.query(`UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`, [createdUserIds]);
      }

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM bookings WHERE id = ANY($1::int[])) AS bookings_rem,
           (SELECT COUNT(*)::int FROM festivals WHERE id = ANY($2::int[])) AS festivals_rem,
           (SELECT COUNT(*)::int FROM support_tickets WHERE id = ANY($3::int[])) AS tickets_rem`,
        [createdBookingIds, createdFestivalIds, createdTicketIds]
      );
      assert.deepEqual(rem.rows[0], { bookings_rem: 0, festivals_rem: 0, tickets_rem: 0 });
      console.log(`[wave1-slice4] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('rejects unauthenticated requests with 401 across all newly guarded staff endpoints', async () => {
    const calls = [
      ['GET', '/api/admin/live-truth'],
      ['GET', '/api/admin/config'],
      ['GET', '/api/admin/search?q=test'],
      ['GET', '/api/bookings/slot-availability'],
      ['GET', '/api/bookings/lookup?code=BK-X'],
      ['POST', `/api/bookings/${booking1}/remind`, {}],
      ['GET', '/api/counter/day-close'],
      ['POST', '/api/festivals', { title: 'Anon', festival_date: '2026-12-31' }],
      ['GET', '/api/ops/festivals'],
      ['GET', '/api/admin/tickets'],
      ['GET', `/api/admin/tickets/${ticket2}`],
      ['POST', '/api/admin/tickets', { subject: 'S', message: 'M' }],
      ['POST', `/api/admin/tickets/${ticket2}/reply`, { message: 'R' }],
    ];
    for (const [method, urlPath, body] of calls) {
      const r = await reqJson(method, urlPath, { body });
      assert.equal(r.status, 401, `${method} ${urlPath} should require auth`);
    }
  });

  it('aligns POST /festivals to Festivals permission and guards GET /ops/festivals', async () => {
    // Denied on POST /festivals: priest (had Poojas & Services previously!), gate_staff, volunteer, accountant, counter_staff
    for (const role of ['priest', 'gate_staff', 'volunteer', 'accountant', 'counter_staff']) {
      const r = await reqJson('POST', '/api/festivals', {
        token: tokens[role],
        body: { title: `Denied ${role}`, festival_date: '2026-12-31' },
      });
      assert.equal(r.status, 403, `POST /festivals should deny ${role}`);
    }

    // Allowed on POST /festivals: event_lead & temple_admin
    for (const role of ['event_lead', 'temple_admin']) {
      const r = await reqJson('POST', '/api/festivals', {
        token: tokens[role],
        body: { title: `S4 Fest ${role} ${nonce}`, festival_date: '2026-12-31' },
      });
      assert.equal(r.status, 201, `POST /festivals should allow ${role}`);
      createdFestivalIds.push(r.json.id);
    }

    // GET /ops/festivals: allowed for event_lead/temple_admin, denied for priest/accountant/counter_staff
    assert.equal((await reqJson('GET', '/api/ops/festivals', { token: tokens.event_lead })).status, 200);
    assert.equal((await reqJson('GET', '/api/ops/festivals', { token: tokens.temple_admin })).status, 200);
    for (const role of ['priest', 'accountant', 'counter_staff']) {
      assert.equal((await reqJson('GET', '/api/ops/festivals', { token: tokens[role] })).status, 403);
    }

    // Public GET /festivals remains accessible without auth and scoped to templeId
    const pub = await reqJson('GET', `/api/festivals?templeId=${temple1}`);
    assert.equal(pub.status, 200);
    assert.ok(Array.isArray(pub.json));
  });

  it('guards counter/day-close, bookings lookup/slot-availability/remind, admin overview/config/search & tickets', async () => {
    // GET /counter/day-close: counter_staff, accountant, temple_admin allowed; priest/gate_staff/volunteer denied
    for (const role of ['counter_staff', 'accountant', 'temple_admin']) {
      assert.equal((await reqJson('GET', '/api/counter/day-close', { token: tokens[role] })).status, 200);
    }
    for (const role of ['priest', 'gate_staff', 'volunteer', 'event_lead']) {
      assert.equal((await reqJson('GET', '/api/counter/day-close', { token: tokens[role] })).status, 403);
    }

    // GET /bookings/slot-availability & /lookup: counter_staff/accountant/temple_admin allowed; gate_staff/volunteer denied
    assert.equal((await reqJson('GET', '/api/bookings/slot-availability', { token: tokens.counter_staff })).status, 200);
    const bkRes = await pool.query(`SELECT booking_code FROM bookings WHERE id = $1`, [booking1]);
    assert.equal((await reqJson('GET', `/api/bookings/lookup?code=${bkRes.rows[0].booking_code}`, { token: tokens.counter_staff })).status, 200);
    for (const role of ['gate_staff', 'volunteer', 'storekeeper']) {
      assert.equal((await reqJson('GET', '/api/bookings/slot-availability', { token: tokens[role] })).status, 403);
      assert.equal((await reqJson('GET', `/api/bookings/lookup?code=${bkRes.rows[0].booking_code}`, { token: tokens[role] })).status, 403);
    }

    // GET /admin/live-truth & /admin/search: denied for gate_staff/volunteer; allowed for temple_admin/accountant
    assert.equal((await reqJson('GET', '/api/admin/live-truth', { token: tokens.temple_admin })).status, 200);
    assert.equal((await reqJson('GET', '/api/admin/search?q=S4', { token: tokens.accountant })).status, 200);
    for (const role of ['gate_staff', 'volunteer']) {
      assert.equal((await reqJson('GET', '/api/admin/live-truth', { token: tokens[role] })).status, 403);
      assert.equal((await reqJson('GET', '/api/admin/search?q=S4', { token: tokens[role] })).status, 403);
    }

    // GET /admin/config: allows portal staff (including comms_coordinator/event_lead), denies devotee
    assert.equal((await reqJson('GET', '/api/admin/config', { token: tokens.comms_coordinator })).status, 200);
    assert.equal((await reqJson('GET', '/api/admin/config', { token: tokens.event_lead })).status, 200);
    assert.equal((await reqJson('GET', '/api/admin/config', { token: tokens.devotee })).status, 403);

    // /admin/tickets: allowed for temple_admin/comms_coordinator/accountant; denied for gate_staff/volunteer
    assert.equal((await reqJson('GET', '/api/admin/tickets', { token: tokens.temple_admin })).status, 200);
    assert.equal((await reqJson('GET', '/api/admin/tickets', { token: tokens.comms_coordinator })).status, 200);
    assert.equal((await reqJson('GET', '/api/admin/tickets', { token: tokens.gate_staff })).status, 403);
    assert.equal((await reqJson('GET', '/api/admin/tickets', { token: tokens.volunteer })).status, 403);

    // ACCOUNTANT_RBAC_CUT stays intact
    const cut = await reqJson('GET', '/api/rbac/permissions', { token: tokens.accountant });
    assert.equal(cut.status, 403);
    assert.equal(cut.json.code, 'ACCOUNTANT_RBAC_CUT');
  });

  it('returns uniform 404 RESOURCE_NOT_FOUND on cross-tenant/missing/invalid remind and ticket probes', async () => {
    const remCross = await reqJson('POST', `/api/bookings/${booking2}/remind`, { token: tokens.temple_admin, body: {} });
    const remMiss = await reqJson('POST', `/api/bookings/999999999/remind`, { token: tokens.temple_admin, body: {} });
    const remBad = await reqJson('POST', `/api/bookings/bad-id/remind`, { token: tokens.temple_admin, body: {} });
    assert.equal(remCross.status, 404);
    assert.equal(remCross.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(remCross.json, remMiss.json);
    assert.deepEqual(remCross.json, remBad.json);

    const tktCross = await reqJson('GET', `/api/admin/tickets/${ticket2}`, { token: tokens.temple_admin });
    const tktMiss = await reqJson('GET', `/api/admin/tickets/999999999`, { token: tokens.temple_admin });
    const tktBad = await reqJson('GET', `/api/admin/tickets/bad-id`, { token: tokens.temple_admin });
    assert.equal(tktCross.status, 404);
    assert.equal(tktCross.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(tktCross.json, tktMiss.json);
    assert.deepEqual(tktCross.json, tktBad.json);

    const repCross = await reqJson('POST', `/api/admin/tickets/${ticket2}/reply`, {
      token: tokens.temple_admin,
      body: { message: 'Cross-tenant' },
    });
    assert.equal(repCross.status, 404);
    assert.deepEqual(repCross.json, tktMiss.json);
  });
});
