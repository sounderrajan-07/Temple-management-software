import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import operationsRouter from '../src/routes/operations.js';
import templeOpsRouter from '../src/routes/templeOps.js';
import communicationsRouter from '../src/routes/communications.js';

describe('Wave 1 — Slice 8c-3: operations, templeOps & communications under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c3_rls_${nonce}`;
  const createdUserIds = [];
  const createdFestivalIds = [];
  const createdBookingIds = [];
  const createdDayCloseIds = [];
  const createdMsgIds = [];
  const createdNotifIds = [];
  const createdRegIds = [];
  const createdServiceIds = [];
  const createdItemIds = [];
  let temple1;
  let temple2;
  let service1;
  let festival1;
  let msg1;
  let msgForeign;
  let msgOtherDev;
  let tokens = {};
  let users = {};
  const today = new Date().toISOString().slice(0, 10);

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
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      // keep raw text
    }
    return { status: res.status, data };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8c3] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 2`);
    assert.ok(tRes.rows.length >= 2, 'need at least 2 verified temples');
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const mkUser = async (role, tid, label) => {
      const email = `s8c3_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [tid, `S8c3 ${label}`, email, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    users.admin = await mkUser('temple_admin', temple1, 'admin');
    users.counter = await mkUser('counter_staff', temple1, 'counter');
    users.eventLead = await mkUser('event_lead', temple1, 'eventlead');
    users.priest = await mkUser('priest', temple1, 'priest');
    users.storekeeper = await mkUser('storekeeper', temple1, 'storekeeper');
    users.comms = await mkUser('comms_coordinator', temple1, 'comms');
    users.gate = await mkUser('gate_staff', temple1, 'gate');
    users.volunteer = await mkUser('volunteer', temple1, 'volunteer');
    users.devotee = await mkUser('devotee', temple1, 'devotee');
    users.superAdmin = await mkUser('super_admin', null, 'sa');

    tokens.admin = signToken(users.admin, {}, '30m');
    tokens.counter = signToken(users.counter, {}, '30m');
    tokens.eventLead = signToken(users.eventLead, {}, '30m');
    tokens.priest = signToken(users.priest, {}, '30m');
    tokens.storekeeper = signToken(users.storekeeper, {}, '30m');
    tokens.comms = signToken(users.comms, {}, '30m');
    tokens.gate = signToken(users.gate, {}, '30m');
    tokens.volunteer = signToken(users.volunteer, {}, '30m');
    tokens.devotee = signToken(users.devotee, {}, '30m');
    tokens.impersonated = signToken(
      users.counter,
      {
        impersonated_by: { id: users.superAdmin.id, email: users.superAdmin.email, role: 'super_admin' },
        impersonation_reason: 'RLS check',
      },
      '30m'
    );

    const sRes = await pool.query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, is_active)
       VALUES ($1, $2, 'Daily Seva', 'Main', 30, 250.00, TRUE) RETURNING id, price`,
      [temple1, `S8c3 Seva ${nonce}`]
    );
    service1 = sRes.rows[0];
    createdServiceIds.push(service1.id);

    const fRes = await pool.query(
      `INSERT INTO festivals (temple_id, title, festival_date, description, expected_devotees, capacity, registered_count, budget, status)
       VALUES ($1, $2, CURRENT_DATE + 5, 'Test', 50, 20, 0, 5000, 'upcoming') RETURNING id`,
      [temple1, `S8c3 Fest ${nonce}`]
    );
    festival1 = fRes.rows[0];
    createdFestivalIds.push(festival1.id);

    const m1 = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_email, devotee_phone, category, subject, message, status)
       VALUES ($1, 'S8c3 Devotee', $2, '9000100001', 'Seva', $3, 'My own msg', 'open') RETURNING id`,
      [temple1, users.devotee.email, `Own ${nonce}`]
    );
    msg1 = m1.rows[0];
    createdMsgIds.push(msg1.id);

    const mOther = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_email, devotee_phone, category, subject, message, status)
       VALUES ($1, 'Other Devotee', $2, '9000100002', 'Seva', $3, 'Not yours', 'open') RETURNING id`,
      [temple1, `other_${nonce}@example.test`, `Other ${nonce}`]
    );
    msgOtherDev = mOther.rows[0];
    createdMsgIds.push(msgOtherDev.id);

    const mFor = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_email, devotee_phone, category, subject, message, status)
       VALUES ($1, 'Foreign Devotee', $2, '9000100003', 'Seva', $3, 'Cross tenant', 'open') RETURNING id`,
      [temple2, `foreign_${nonce}@example.test`, `Foreign ${nonce}`]
    );
    msgForeign = mFor.rows[0];
    createdMsgIds.push(msgForeign.id);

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
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO ${rlsRole}`);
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
    app.use('/api', operationsRouter);
    app.use('/api', templeOpsRouter);
    app.use('/api/communications', communicationsRouter);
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

      await pool.query(`DELETE FROM notification_logs WHERE temple_id = $1 AND message_preview LIKE $2`, [temple1, `%${nonce}%`]).catch(() => {});
      await pool.query(`DELETE FROM admin_notifications WHERE temple_id = $1 AND title LIKE $2`, [temple1, `%S8c3%`]).catch(() => {});
      if (createdNotifIds.length > 0) {
        await pool.query(`DELETE FROM notification_logs WHERE id = ANY($1::int[])`, [createdNotifIds]).catch(() => {});
      }
      if (createdDayCloseIds.length > 0) {
        await pool.query(`DELETE FROM counter_day_closes WHERE id = ANY($1::int[])`, [createdDayCloseIds]).catch(() => {});
      }
      if (createdBookingIds.length > 0) {
        await pool.query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]).catch(() => {});
      }
      if (createdRegIds.length > 0) {
        await pool.query(`DELETE FROM festival_registrations WHERE id = ANY($1::int[])`, [createdRegIds]).catch(() => {});
      }
      if (createdFestivalIds.length > 0) {
        await pool.query(`DELETE FROM festivals WHERE id = ANY($1::int[])`, [createdFestivalIds]).catch(() => {});
      }
      await pool.query(`DELETE FROM festivals WHERE temple_id = $1 AND title LIKE $2`, [temple1, `S8c3%${nonce}%`]).catch(() => {});
      if (createdServiceIds.length > 0) {
        await pool.query(`DELETE FROM poojas_services WHERE id = ANY($1::int[])`, [createdServiceIds]).catch(() => {});
      }
      if (createdMsgIds.length > 0) {
        await pool.query(`DELETE FROM seva_messages WHERE id = ANY($1::int[])`, [createdMsgIds]).catch(() => {});
      }
      if (createdItemIds.length > 0) {
        // Note: inventory_movements is append-only (0007 immutable trigger), so only delete items without movements.
        const delItems = await pool.query(
          `DELETE FROM inventory_items i
           WHERE i.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m.item_id = i.id)`,
          [createdItemIds]
        ).catch(() => ({ rowCount: 0 }));
        console.log(`[wave1-slice8c3] inventory_items deleted=${delItems.rowCount} (immutable inventory_movements retained if present)`);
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
        console.log(`[wave1-slice8c3] cleanup users deleted=${delRes.rowCount} retained_deactivated=${retRes.rowCount} (audit_logs immutable)`);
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

  it('operations: config/search/live-truth/command-extras, booking pricing, day-close locks, festival RBAC & public smoke under NOBYPASSRLS', async () => {
    const cfg = await reqJson('GET', '/api/admin/config', { token: tokens.admin });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.temple.id, temple1);
    assert.ok(cfg.data.rolePermissions);

    const search = await reqJson('GET', `/api/admin/search?q=${encodeURIComponent(nonce)}`, { token: tokens.admin });
    assert.equal(search.status, 200);
    assert.ok(Array.isArray(search.data.festivals));

    const truth = await reqJson('GET', '/api/admin/live-truth', { token: tokens.admin });
    assert.equal(truth.status, 200);
    assert.equal(truth.data.temple_id, temple1);

    const extras = await reqJson('GET', '/api/admin/command-extras', { token: tokens.admin });
    assert.equal(extras.status, 200, 'annadhanam_logs query must succeed cleanly');
    assert.equal(typeof extras.data.annadhanamToday?.served, 'number');
    assert.ok(extras.data.annadhanamToday.served >= 0);
    assert.equal(extras.data.annadhanamToday.planned, 0);

    const bBad = await reqJson('POST', '/api/bookings', {
      token: tokens.counter,
      body: {
        devotee_name: 'Tamper',
        devotee_phone: '9000000011',
        service_id: service1.id,
        booking_date: today,
        time_slot: '07:00 AM',
        amount: 1,
      },
    });
    assert.equal(bBad.status, 422);
    assert.equal(bBad.data.code, 'SERVER_DERIVED_FIELD');

    const bOk = await reqJson('POST', '/api/bookings', {
      token: tokens.counter,
      body: {
        devotee_name: `S8c3 Book ${nonce}`,
        devotee_phone: '9000000011',
        service_id: service1.id,
        booking_date: today,
        time_slot: '07:00 AM',
        quantity: 2,
      },
    });
    assert.equal(bOk.status, 201);
    assert.equal(bOk.data.booking.status, 'pending');
    assert.equal(Number(bOk.data.booking.amount), 500);
    createdBookingIds.push(bOk.data.booking.id);

    const dcBlocked = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.impersonated,
      body: { date: today, opening_float: 0, counted_cash: 0 },
    });
    assert.equal(dcBlocked.status, 403);
    assert.equal(dcBlocked.data.code, 'SUPPORT_FINANCE_LOCKED');

    const dcOk = await reqJson('POST', '/api/counter/day-close', {
      token: tokens.counter,
      body: { date: today, opening_float: 0, counted_cash: 0 },
    });
    assert.equal(dcOk.status, 201);
    createdDayCloseIds.push(dcOk.data.id);

    await assert.rejects(
      () =>
        withTenantContext(
          pool,
          { roleScope: 'tenant', templeId: temple1, userId: users.counter.id, supportGrantMode: true },
          (client) =>
            client.query(
              `INSERT INTO counter_day_closes (temple_id, close_date, user_id, user_email, opening_float, expected_cash, expected_upi, expected_card, counted_cash, variance, status)
               VALUES ($1, '2026-01-01', $2, 'blk@example.test', 0, 0, 0, 0, 0, 0, 'locked')`,
              [temple1, users.counter.id]
            )
        ),
      (err) => err.code === '42501'
    );

    const festDenied = await reqJson('POST', '/api/festivals', {
      token: tokens.priest,
      body: { title: `Denied ${nonce}`, festival_date: today },
    });
    assert.equal(festDenied.status, 403);

    const festOk = await reqJson('POST', '/api/festivals', {
      token: tokens.eventLead,
      body: { title: `S8c3 Lead ${nonce}`, festival_date: today },
    });
    assert.equal(festOk.status, 201);
    createdFestivalIds.push(festOk.data.id);

    // Slice 8b public routes smoke check under NOBYPASSRLS
    const pubFest = await reqJson('GET', `/api/festivals?templeId=${temple1}`);
    assert.equal(pubFest.status, 200);
    assert.ok(Array.isArray(pubFest.data));

    const pubSvc = await reqJson('GET', `/api/services?templeId=${temple1}`);
    assert.equal(pubSvc.status, 200);
    assert.ok(Array.isArray(pubSvc.data));

    const pubPanch = await reqJson('GET', `/api/panchangam?templeId=${temple1}`);
    assert.equal(pubPanch.status, 200);

    // Unauthenticated POST /donations is now rejected at auth middleware (401)
    const unauthDon = await reqJson('POST', '/api/donations', {
      body: { temple_id: temple1, donor_name: 'Unauth', amount: 100 },
    });
    assert.equal(unauthDon.status, 401, 'unauthenticated POST /donations must return 401');
  });

  it('templeOps: festivals, devotee registration, inventory movement & immutable trigger under NOBYPASSRLS', async () => {
    const fList = await reqJson('GET', '/api/ops/festivals', { token: tokens.eventLead });
    assert.equal(fList.status, 200);
    assert.ok(fList.data.some((f) => f.id === festival1.id));

    const reg = await reqJson('POST', `/api/ops/festivals/${festival1.id}/register`, {
      token: tokens.devotee,
      body: { temple_id: temple1, devotee_name: 'S8c3 Devotee', devotee_phone: '9000100001', members_count: 2 },
    });
    assert.equal(reg.status, 201);
    createdRegIds.push(reg.data.id);

    const invAdd = await reqJson('POST', '/api/ops/inventory', {
      token: tokens.storekeeper,
      body: { name: `S8c3 Camphor ${nonce}`, quantity: 10, min_threshold: 2 },
    });
    assert.equal(invAdd.status, 201);
    createdItemIds.push(invAdd.data.id);

    const invMove = await reqJson('POST', `/api/ops/inventory/${invAdd.data.id}/move`, {
      token: tokens.storekeeper,
      body: { movement_type: 'out', quantity: 3, reason: 'Evening Aarti' },
    });
    assert.equal(invMove.status, 200);
    assert.equal(Number(invMove.data.item.quantity), 7);

    // Confirm restricted role cannot DELETE immutable inventory_movements
    await assert.rejects(
      () =>
        withTenantContext(
          pool,
          { roleScope: 'tenant', templeId: temple1, userId: users.storekeeper.id },
          (client) => client.query(`DELETE FROM inventory_movements WHERE item_id = $1`, [invAdd.data.id])
        ),
      (err) => err.code === '42501'
    );
  });

  it('communications: comms_coordinator staff CRUD, cross-tenant 404, role 403s & devotee self-service under NOBYPASSRLS', async () => {
    const gateRes = await reqJson('GET', '/api/communications/messages', { token: tokens.gate });
    assert.equal(gateRes.status, 403);
    const volRes = await reqJson('GET', '/api/communications/darshan/scheduled', { token: tokens.volunteer });
    assert.equal(volRes.status, 403);

    const staffMsgs = await reqJson('GET', '/api/communications/messages', { token: tokens.comms });
    assert.equal(staffMsgs.status, 200);
    assert.ok(staffMsgs.data.some((m) => m.id === msg1.id));
    assert.ok(!staffMsgs.data.some((m) => m.id === msgForeign.id));

    const assignOk = await reqJson('PATCH', `/api/communications/messages/${msg1.id}/assign`, {
      token: tokens.comms,
      body: { assigned_to: 'Pt. Shastri' },
    });
    assert.equal(assignOk.status, 200);
    assert.equal(assignOk.data.assigned_to, 'Pt. Shastri');

    const replyOk = await reqJson('PATCH', `/api/communications/messages/${msg1.id}/reply`, {
      token: tokens.comms,
      body: { reply_text: `S8c3 reply ${nonce}` },
    });
    assert.equal(replyOk.status, 200);

    const replyCross = await reqJson('PATCH', `/api/communications/messages/${msgForeign.id}/reply`, {
      token: tokens.comms,
      body: { reply_text: 'blocked' },
    });
    assert.equal(replyCross.status, 404);
    assert.equal(replyCross.data.code, 'RESOURCE_NOT_FOUND');

    const devMsgs = await reqJson('GET', '/api/communications/messages', { token: tokens.devotee });
    assert.equal(devMsgs.status, 200);
    assert.ok(devMsgs.data.some((m) => m.id === msg1.id));
    assert.ok(!devMsgs.data.some((m) => m.id === msgOtherDev.id), 'devotee must not see another devotee message');
    assert.ok(!devMsgs.data.some((m) => m.id === msgForeign.id), 'devotee must not see foreign temple message');
  });
});
