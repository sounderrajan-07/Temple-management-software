import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';
import devoteePortalRouter from '../src/routes/devoteePortal.js';
import devoteesDonationsRouter from '../src/routes/devoteesDonations.js';
import financeRouter from '../src/routes/finance.js';

describe('Wave 1 — Slice 8c-6a: donations, repeat-booking, devotee isolation, impersonation locks & counted_cash under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c6a_rls_${nonce}`;
  let tempTempleId;
  let createdServiceId;
  const createdUserIds = [];
  const createdBookingIds = [];
  const createdDonationIds = [];
  const createdDayCloseIds = [];
  let devA;
  let devB;
  let devNoTemple;
  let bookingDevA;
  let bookingDevB;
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
    console.log(`[wave1-slice8c6a] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    // Isolated temp temple so live temple 1 is never touched.
    const tRes = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status, enabled_modules)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified', '["bookings","donations","finance","devotees","festivals","communications"]'::jsonb)
       RETURNING id`,
      [`S8c6a Temp Temple ${nonce}`, `s8c6a-temp-${nonce}`.toLowerCase()]
    );
    tempTempleId = tRes.rows[0].id;

    const mkUser = async (role, tid, label, { fullName, phone, email } = {}) => {
      const uEmail = email || `s8c6a_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, full_name, email, phone, role`,
        [tid, fullName || `S8c6a ${label} ${nonce}`, uEmail, phone ?? null, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    const sharedName = `Same Name Devotee ${nonce}`;
    devA = await mkUser('devotee', tempTempleId, 'devA', { fullName: sharedName, phone: '9111600001' });
    devB = await mkUser('devotee', tempTempleId, 'devB', { fullName: sharedName, phone: '9111600002' });
    devNoTemple = await mkUser('devotee', null, 'devNoTemple', { phone: '9111600003' });
    const admin = await mkUser('temple_admin', tempTempleId, 'admin');
    const accountant = await mkUser('accountant', tempTempleId, 'accountant');
    const counter = await mkUser('counter_staff', tempTempleId, 'counter');
    const priest = await mkUser('priest', tempTempleId, 'priest');

    tokens.devA = signToken(devA, {}, '30m');
    tokens.devB = signToken(devB, {}, '30m');
    tokens.devNoTemple = signToken(devNoTemple, {}, '30m');
    tokens.admin = signToken(admin, {}, '30m');
    tokens.accountant = signToken(accountant, {}, '30m');
    tokens.counter = signToken(counter, {}, '30m');
    tokens.priest = signToken(priest, {}, '30m');
    tokens.impersonatedAdmin = signToken(
      admin,
      {
        impersonated_by: { id: 1, email: `sa_${nonce}@example.test`, role: 'super_admin' },
        impersonation_reason: 'Slice 8c-6a finance lock test',
      },
      '30m'
    );
    tokens.impersonatedDev = signToken(
      devA,
      {
        impersonated_by: { id: 1, email: `sa_${nonce}@example.test`, role: 'super_admin' },
        impersonation_reason: 'Slice 8c-6a repeat booking lock test',
      },
      '30m'
    );

    const svcRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, duration_mins, price, is_active)
       VALUES ($1, $2, 'Daily Seva', 30, 501.00, TRUE) RETURNING id`,
      [tempTempleId, `S8c6a Archana ${nonce}`]
    );
    createdServiceId = svcRes.rows[0].id;

    // Booking A has deliberately stale amount (100.00) to confirm repeat-booking re-derives 501.00 * 2 = 1002.00
    const ba = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, service_id, service_name, devotee_name, devotee_phone, booking_date, time_slot, quantity, amount, payment_mode, status, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, '07:00 AM', 2, 100.00, 'UPI', 'confirmed', $7) RETURNING id`,
      [tempTempleId, `S86A-A-${nonce.slice(-4)}`, createdServiceId, `S8c6a Archana ${nonce}`, sharedName, devA.phone, devA.id]
    );
    bookingDevA = ba.rows[0].id;
    createdBookingIds.push(bookingDevA);

    // Booking B shares exact same devotee_name as Devotee A!
    const bb = await pool.query(
      `INSERT INTO bookings (temple_id, booking_code, service_id, service_name, devotee_name, devotee_phone, booking_date, time_slot, quantity, amount, payment_mode, status, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, '08:00 AM', 1, 501.00, 'UPI', 'confirmed', $7) RETURNING id`,
      [tempTempleId, `S86A-B-${nonce.slice(-4)}`, createdServiceId, `S8c6a Archana ${nonce}`, sharedName, devB.phone, devB.id]
    );
    bookingDevB = bb.rows[0].id;
    createdBookingIds.push(bookingDevB);

    // Two donations sharing exact same donor_name!
    const da = await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, donor_email, donor_phone, cause, amount, payment_method, is_anonymous)
       VALUES ($1, $2, $3, $4, $5, 'Daily Annadhanam', 251.00, 'UPI', FALSE) RETURNING id`,
      [tempTempleId, `S86A-DA-${nonce.slice(-4)}`, sharedName, devA.email, devA.phone]
    );
    createdDonationIds.push(da.rows[0].id);
    const dbDon = await pool.query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, donor_email, donor_phone, cause, amount, payment_method, is_anonymous)
       VALUES ($1, $2, $3, $4, $5, 'Daily Annadhanam', 999.00, 'UPI', FALSE) RETURNING id`,
      [tempTempleId, `S86A-DB-${nonce.slice(-4)}`, sharedName, devB.email, devB.phone]
    );
    createdDonationIds.push(dbDon.rows[0].id);

    // Day-close row with non-zero variance to verify counted_cash (not missing actual_cash)
    const dc = await pool.query(
      `INSERT INTO counter_day_closes (temple_id, close_date, user_id, user_email, opening_float, expected_cash, expected_upi, expected_card, counted_cash, variance, status)
       VALUES ($1, '2099-11-20', $2, $3, 0, 500.00, 0, 0, 350.00, -150.00, 'pending_approval') RETURNING id`,
      [tempTempleId, counter.id, counter.email]
    );
    createdDayCloseIds.push(dc.rows[0].id);

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    for (const sig of [
      'auth_lookup_user_by_email(TEXT)',
      'auth_lookup_refresh_token(TEXT)',
      'auth_lookup_temple_status(INT)',
      'public_lookup_temple_by_slug(TEXT)',
      'public_list_verified_temples()',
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
    app.use('/api/finance', financeRouter);
    app.use('/api', operationsRouter);
    app.use('/api', devoteesDonationsRouter);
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

      await pool.query(`DELETE FROM notification_logs WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM ledger_entries WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM counter_day_closes WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM donations WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM bookings WHERE temple_id = $1`, [tempTempleId]).catch(() => {});
      await pool.query(`DELETE FROM devotee_profiles WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      if (createdServiceId) {
        await pool.query(`DELETE FROM poojas_services WHERE id = $1`, [createdServiceId]).catch(() => {});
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
      const delTemple = await pool.query(
        `DELETE FROM temples t
         WHERE t.id = $1
           AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
        [tempTempleId]
      ).catch(() => ({ rowCount: 0 }));
      if (delTemple.rowCount === 0) {
        await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = $1`, [tempTempleId]).catch(() => {});
      }
      console.log(`[wave1-slice8c6a] cleanup temp_temple=${tempTempleId} deleted=${delTemple.rowCount} (audit_logs immutable)`);

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
    }
    await closeDb();
  });

  it('POST /donations enforces auth, role permissions, impersonation lock, and succeeds for staff under NOBYPASSRLS', async () => {
    const unauth = await reqJson('POST', '/api/donations', {
      body: { temple_id: tempTempleId, donor_name: 'Anon', amount: 100 },
    });
    assert.equal(unauth.status, 401);

    const devDenied = await reqJson('POST', '/api/donations', {
      token: tokens.devA,
      body: { donor_name: 'Devotee Direct', amount: 100 },
    });
    assert.equal(devDenied.status, 403);

    const priestDenied = await reqJson('POST', '/api/donations', {
      token: tokens.priest,
      body: { donor_name: 'Priest Attempt', amount: 100 },
    });
    assert.equal(priestDenied.status, 403);

    const locked = await reqJson('POST', '/api/donations', {
      token: tokens.impersonatedAdmin,
      body: { donor_name: 'Impersonated', amount: 100 },
    });
    assert.equal(locked.status, 403);
    assert.equal(locked.json.code, 'SUPPORT_FINANCE_LOCKED');

    const badAmt = await reqJson('POST', '/api/donations', {
      token: tokens.counter,
      body: { donor_name: 'Bad Amount', amount: -50 },
    });
    assert.equal(badAmt.status, 400);

    const ok = await reqJson('POST', '/api/donations', {
      token: tokens.counter,
      body: {
        donor_name: `Staff Donor ${nonce}`,
        donor_phone: '9111600088',
        cause: 'Daily Annadhanam',
        amount: 501.25,
        payment_method: 'Cash',
        is_80g: true,
      },
    });
    assert.equal(ok.status, 201);
    assert.equal(Number(ok.json.donation.amount), 501.25);
    assert.equal(ok.json.donation.temple_id, tempTempleId);
    createdDonationIds.push(ok.json.donation.id);

    const ledgerRes = await origQuery(
      `SELECT amount FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [tempTempleId, ok.json.donation.receipt_no]
    );
    assert.equal(ledgerRes.rows.length, 1);
    assert.equal(Number(ledgerRes.rows[0].amount), 501.25);
  });

  it('impersonation locks protect booking mutations, devotee merge & recurring reminders; refund_amount validated', async () => {
    for (const [m, p, body] of [
      ['PATCH', `/api/bookings/${bookingDevA}/status`, { status: 'cancelled' }],
      ['POST', '/api/bookings/bulk', { ids: [bookingDevA], action: 'cancelled' }],
      ['POST', '/api/devotees/merge', { primaryId: 1, duplicateId: 2 }],
      ['POST', '/api/donations/recurring/send-reminders', {}],
      ['POST', `/api/devotee/repeat-booking/${bookingDevA}`, {}],
    ]) {
      const tok = p.startsWith('/api/devotee/') ? tokens.impersonatedDev : tokens.impersonatedAdmin;
      const r = await reqJson(m, p, { token: tok, body });
      assert.equal(r.status, 403, `${m} ${p} must return 403 during impersonation`);
      assert.equal(r.json.code, 'SUPPORT_FINANCE_LOCKED');
    }

    for (const badRefund of [-10, 'abc', 10.123, 500]) {
      const r = await reqJson('PATCH', `/api/bookings/${bookingDevA}/status`, {
        token: tokens.admin,
        body: { status: 'cancelled', refund_amount: badRefund },
      });
      assert.equal(r.status, 422, `refund_amount=${badRefund} must be rejected`);
    }
  });

  it('devoteePortal prevents same-name collisions, blocks null temple_id fallback, and pending repeat-booking derives server price', async () => {
    const homeA = await reqJson('GET', '/api/devotee/home', { token: tokens.devA });
    assert.equal(homeA.status, 200);
    assert.ok(homeA.json.bookings.some((b) => b.id === bookingDevA));
    assert.ok(!homeA.json.bookings.some((b) => b.id === bookingDevB), 'same-name devotee booking must NOT leak');
    assert.ok(homeA.json.donations.some((d) => Number(d.amount) === 251));
    assert.ok(!homeA.json.donations.some((d) => Number(d.amount) === 999), 'same-name devotee donation must NOT leak');

    const profNoTemple = await reqJson('PUT', '/api/devotee/profile', {
      token: tokens.devNoTemple,
      body: { gotra: 'Kashyapa' },
    });
    assert.equal(profNoTemple.status, 403);
    assert.equal(profNoTemple.json.code, 'TEMPLE_ASSIGNMENT_REQUIRED');

    const repNoTemple = await reqJson('POST', `/api/devotee/repeat-booking/${bookingDevA}`, {
      token: tokens.devNoTemple,
    });
    assert.equal(repNoTemple.status, 403);
    assert.equal(repNoTemple.json.code, 'TEMPLE_ASSIGNMENT_REQUIRED');

    // Cross-devotee repeat in same temple -> uniform 404 RESOURCE_NOT_FOUND
    const crossDev = await reqJson('POST', `/api/devotee/repeat-booking/${bookingDevB}`, {
      token: tokens.devA,
    });
    const missing = await reqJson('POST', '/api/devotee/repeat-booking/999999999', {
      token: tokens.devA,
    });
    assert.equal(crossDev.status, 404);
    assert.equal(crossDev.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(crossDev.json, missing.json);

    // Own repeat -> 201 pending, server-derived price (501.00 * 2 = 1002.00, NOT stale 100.00), 0 ledger_entries
    const ownRep = await reqJson('POST', `/api/devotee/repeat-booking/${bookingDevA}`, {
      token: tokens.devA,
    });
    assert.equal(ownRep.status, 201);
    assert.equal(ownRep.json.booking.status, 'pending');
    assert.equal(Number(ownRep.json.booking.amount), 1002);
    assert.equal(ownRep.json.booking.created_by_user_id, devA.id);
    assert.ok(ownRep.json.booking.payment_expires_at, 'must set payment_expires_at hold');
    createdBookingIds.push(ownRep.json.booking.id);

    const ledgerRes = await origQuery(
      `SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE temple_id = $1 AND reference_code = $2`,
      [tempTempleId, ownRep.json.booking.booking_code]
    );
    assert.equal(ledgerRes.rows[0].cnt, 0, 'pending repeat-booking must write zero ledger_entries');
  });

  it('finance accountant-home uses dc.counted_cash and command-extras queries annadhanam_logs under NOBYPASSRLS', async () => {
    const accHome = await reqJson('GET', '/api/finance/accountant-home', { token: tokens.accountant });
    assert.equal(accHome.status, 200);
    const varianceAlert = accHome.json.anomalies.find((a) => a.type === 'Cash Variance');
    assert.ok(varianceAlert, 'must report Cash Variance from dc.counted_cash - dc.expected_cash');
    assert.match(varianceAlert.message, /-150/);

    const extras = await reqJson('GET', '/api/admin/command-extras', { token: tokens.admin });
    assert.equal(extras.status, 200);
    assert.deepEqual(extras.json.annadhanamToday, { served: 0, planned: 0 });
  });
});
