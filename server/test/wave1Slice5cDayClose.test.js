import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';

describe('Wave 1 — Slice 5c: POST /counter/day-close Hardening & Server-Computed Expected Cash', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const closeDate = '2099-12-15'; // isolated far-future date so zero collision with live bookings/donations
  const createdBookingIds = [];
  const createdDayCloseIds = [];
  const createdUserIds = [];
  let temple1;
  let temple2;
  let counterUser;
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
    console.log(`[wave1-slice5c] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'S5c Counter Staff', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'counter_staff', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `s5c_counter_${nonce}@example.test`]
    );
    counterUser = uRes.rows[0];
    createdUserIds.push(counterUser.id);

    tokens.counter_staff = signToken(counterUser, {}, '30m');
    const mkTok = (role, extra = {}) =>
      signToken({ id: null, email: `s5c_${role}_${nonce}@example.test`, role, temple_id: temple1, full_name: `S5c ${role}` }, extra, '30m');

    tokens.temple_admin = mkTok('temple_admin');
    tokens.priest = mkTok('priest');
    tokens.gate_staff = mkTok('gate_staff');
    tokens.volunteer = mkTok('volunteer');
    tokens.storekeeper = mkTok('storekeeper');
    tokens.event_lead = mkTok('event_lead');
    tokens.comms_coordinator = mkTok('comms_coordinator');
    tokens.super_admin = mkTok('super_admin');
    tokens.impersonated = mkTok('temple_admin', {
      impersonated_by: { id: 1, email: `sa_${nonce}@example.test`, role: 'super_admin' },
      impersonation_reason: 'Support check',
    });

    // Seed bookings on isolated far-future date:
    // 1. confirmed counter Cash 100.10 (MUST COUNT)
    // 2. completed counter cash (lowercase) 50.20 (MUST COUNT)
    // 3. confirmed counter UPI 200.00 (MUST COUNT toward expected_upi)
    // 4. pending counter Cash 999.00 (MUST BE EXCLUDED!)
    // 5. cancelled counter Cash 500.00 (MUST BE EXCLUDED!)
    // 6. waitlist counter Cash 300.00 (MUST BE EXCLUDED!)
    // 7. confirmed online Cash 400.00 (MUST BE EXCLUDED — not counter channel!)
    const rows = [
      ['confirmed', 'counter', 'Cash', 100.10],
      ['completed', 'counter', 'cash', 50.20],
      ['confirmed', 'counter', 'UPI', 200.00],
      ['pending', 'counter', 'Cash', 999.00],
      ['cancelled', 'counter', 'Cash', 500.00],
      ['waitlist', 'counter', 'Cash', 300.00],
      ['confirmed', 'online', 'Cash', 400.00],
    ];
    for (let i = 0; i < rows.length; i++) {
      const [status, channel, mode, amt] = rows[i];
      const b = await pool.query(
        `INSERT INTO bookings (temple_id, booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, channel, status)
         VALUES ($1, $2, 'S5c Devotee', '9840000099', 'Archana', $3::date, '07:00 AM', $4, $5, $6, $7) RETURNING id`,
        [temple1, `BK-S5C-${i}-${nonce.slice(-5)}`, closeDate, amt, mode, channel, status]
      );
      createdBookingIds.push(b.rows[0].id);
    }

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', operationsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdDayCloseIds.length > 0) {
        await pool.query(`DELETE FROM counter_day_closes WHERE id = ANY($1::int[])`, [createdDayCloseIds]);
      }
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
      }
      if (createdUserIds.length > 0) {
        // audit_logs is append-only (trg_audit_logs_immutable, migration 0007); delete unreferenced
        // temp users and deactivate any retained for immutable audit_logs FK integrity.
        await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        );
        const retained = await pool.query(
          `UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[]) RETURNING id`,
          [createdUserIds]
        );
        if (retained.rows.length > 0) {
          console.log(
            `[wave1-slice5c] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
          );
        }
      }

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM counter_day_closes WHERE id = ANY($1::int[])) AS day_closes_rem,
           (SELECT COUNT(*)::int FROM bookings WHERE id = ANY($2::int[])) AS bookings_rem`,
        [createdDayCloseIds, createdBookingIds]
      );
      assert.deepEqual(rem.rows[0], { day_closes_rem: 0, bookings_rem: 0 });
      console.log(`[wave1-slice5c] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('rejects unauthenticated (401), unpermitted roles & direct platform writes (403), impersonation (403 SUPPORT_FINANCE_LOCKED), and tenant mismatch (422)', async () => {
    const anon = await reqJson('POST', '/api/counter/day-close', { body: { date: closeDate, counted_cash: 0 } });
    assert.equal(anon.status, 401);

    for (const role of ['priest', 'gate_staff', 'volunteer', 'storekeeper', 'event_lead', 'comms_coordinator', 'super_admin']) {
      const r = await reqJson('POST', '/api/counter/day-close', {
        token: tokens[role],
        body: { date: closeDate, counted_cash: 100 },
      });
      assert.equal(r.status, 403, `POST /counter/day-close should deny ${role}`);
    }

    const imp = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.impersonated,
      body: { date: closeDate, counted_cash: 100 },
    });
    assert.equal(imp.status, 403);
    assert.equal(imp.json.code, 'SUPPORT_FINANCE_LOCKED');

    const mismatch = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.counter_staff,
      body: { date: closeDate, temple_id: temple2, counted_cash: 100 },
    });
    assert.equal(mismatch.status, 404);
    assert.equal(mismatch.json.code, 'RESOURCE_NOT_FOUND');

    const conflict = await reqJson('POST', `/api/counter/day-close?templeId=${temple1}`, {
      token: tokens.counter_staff,
      body: { date: closeDate, temple_id: temple2, counted_cash: 100 },
    });
    assert.equal(conflict.status, 422);
    assert.equal(conflict.json.code, 'TENANT_PARAM_MISMATCH');
  });

  it('rejects client-supplied expected_cash/variance (422 SERVER_DERIVED_FIELD) and invalid/negative amounts (422) with zero DB writes', async () => {
    for (const badBody of [
      { date: closeDate, counted_cash: 0, expected_cash: 1 },
      { date: closeDate, counted_cash: 0, expected_upi: 0 },
      { date: closeDate, counted_cash: 0, variance: 0 },
      { date: closeDate, counted_cash: 0, system_total: 10 },
    ]) {
      const r = await reqJson('POST', '/api/counter/day-close', { token: tokens.counter_staff, body: badBody });
      assert.equal(r.status, 422);
      assert.equal(r.json.code, 'SERVER_DERIVED_FIELD');
    }

    for (const badAmt of [-10, 'abc', 12.345, '10.999']) {
      const r = await reqJson('POST', '/api/counter/day-close', {
        token: tokens.counter_staff,
        body: { date: closeDate, counted_cash: badAmt },
      });
      assert.equal(r.status, 422);
      assert.equal(r.json.code, 'INVALID_AMOUNT');
    }

    const dbCheck = await pool.query(
      `SELECT COUNT(*)::int AS c FROM counter_day_closes WHERE temple_id = $1 AND close_date = $2::date`,
      [temple1, closeDate]
    );
    assert.equal(dbCheck.rows[0].c, 0, 'rejected requests must write zero rows');
  });

  it('computes expected_cash/variance server-side in integer paise, excludes pending/cancelled/waitlist/online cash, and writes audit_logs', async () => {
    // Expected cash = 100.10 + 50.20 = 150.30 (pending 999, cancelled 500, waitlist 300, online 400 excluded!)
    // Expected UPI  = 200.00
    // Opening float = 50.00 -> Expected drawer cash = 200.30
    // Counted cash  = 190.25 -> Variance = 190.25 - 200.30 = -10.05 (pending_approval)
    const g = await reqJson('GET', `/api/counter/day-close?date=${closeDate}`, { token: tokens.counter_staff });
    assert.equal(g.status, 200);
    assert.equal(g.json.expectedCash, 150.3);
    assert.equal(g.json.expectedUpi, 200);
    assert.equal(g.json.expectedCard, 0);

    const p = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.counter_staff,
      body: { date: closeDate, opening_float: 50.0, counted_cash: 190.25, variance_note: 'Short 10.05' },
    });
    assert.equal(p.status, 201);
    createdDayCloseIds.push(p.json.id);

    assert.equal(p.json.expected_cash, '150.30');
    assert.equal(p.json.expected_upi, '200.00');
    assert.equal(p.json.expected_card, '0.00');
    assert.equal(p.json.opening_float, '50.00');
    assert.equal(p.json.counted_cash, '190.25');
    assert.equal(p.json.variance, '-10.05');
    assert.equal(p.json.status, 'pending_approval');

    const auditRes = await pool.query(
      `SELECT action, entity_type, entity_id, temple_id, new_value
       FROM audit_logs
       WHERE actor_user_id = $1 AND entity_type = 'counter_day_close' AND entity_id = $2
       ORDER BY id DESC LIMIT 1`,
      [counterUser.id, String(p.json.id)]
    );
    assert.equal(auditRes.rows.length, 1);
    assert.equal(auditRes.rows[0].action, 'counter.day_close_pending_approval');
    assert.equal(auditRes.rows[0].new_value.expected_cash, '150.30');
    assert.equal(auditRes.rows[0].new_value.variance, '-10.05');

    // Exact drawer match -> status = 'locked' (upsert on same user/date/temple)
    const exact = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.counter_staff,
      body: { date: closeDate, opening_float: 50.0, counted_cash: 200.3, variance_note: 'Exact' },
    });
    assert.equal(exact.status, 201);
    assert.equal(exact.json.id, p.json.id);
    assert.equal(exact.json.variance, '0.00');
    assert.equal(exact.json.status, 'locked');
  });
});
