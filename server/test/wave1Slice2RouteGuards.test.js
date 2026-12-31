import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import templeOpsRouter from '../src/routes/templeOps.js';
import operationsRouter from '../src/routes/operations.js';
import rbacRouter from '../src/routes/rbac.js';

describe('Wave 1 — Slice 2: reports/presets & admin/notifications Permission Guards + Uniform 404 Masking', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdPresetIds = [];
  const createdNotifIds = [];
  const createdUserIds = [];
  let temple1;
  let temple2;
  let notif1;
  let notif2;
  let commsUser1;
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
    console.log(`[wave1-slice2] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    // Temporary comms_coordinator user for user_notification_prefs FK (no audit_logs written by this suite)
    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'comms_coordinator', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `Wave1 S2 Comms`, `wave1_s2_comms_${nonce}@example.test`]
    );
    commsUser1 = uRes.rows[0];
    createdUserIds.push(commsUser1.id);

    const makeTok = (id, role, temple_id) =>
      signToken({ id, email: `${role}_${nonce}@example.test`, role, temple_id, full_name: `Wave1S2 ${role}` }, {}, '30m');

    tokens.temple_admin = makeTok(null, 'temple_admin', temple1);
    tokens.accountant = makeTok(null, 'accountant', temple1);
    tokens.comms_coordinator = signToken(commsUser1, {}, '30m');
    tokens.counter_staff = makeTok(null, 'counter_staff', temple1);
    tokens.priest = makeTok(null, 'priest', temple1);
    tokens.gate_staff = makeTok(null, 'gate_staff', temple1);
    tokens.volunteer = makeTok(null, 'volunteer', temple1);

    // Seed one temp notification in each temple (prevents GET /admin/notifications from auto-seeding rows)
    const n1 = await pool.query(
      `INSERT INTO admin_notifications (temple_id, type, title, body, link, is_read)
       VALUES ($1, 'query', $2, 'Temp T1', '/admin/communications', FALSE) RETURNING id`,
      [temple1, `Wave1 S2 Notif T1 ${nonce}`]
    );
    notif1 = n1.rows[0].id;
    createdNotifIds.push(notif1);

    const n2 = await pool.query(
      `INSERT INTO admin_notifications (temple_id, type, title, body, link, is_read)
       VALUES ($1, 'query', $2, 'Temp T2', '/admin/communications', FALSE) RETURNING id`,
      [temple2, `Wave1 S2 Notif T2 ${nonce}`]
    );
    notif2 = n2.rows[0].id;
    createdNotifIds.push(notif2);

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', templeOpsRouter);
    app.use('/api', operationsRouter);
    app.use('/api/rbac', rbacRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdPresetIds.length > 0) {
        await pool.query(`DELETE FROM saved_report_schedules WHERE id = ANY($1::int[])`, [createdPresetIds]);
      }
      if (createdNotifIds.length > 0) {
        await pool.query(`DELETE FROM admin_notifications WHERE id = ANY($1::int[])`, [createdNotifIds]);
      }
      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM user_notification_prefs WHERE user_id = ANY($1::int[])`, [createdUserIds]);
        await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
      }

      const counts = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM saved_report_schedules WHERE id = ANY($1::int[])) AS presets_rem,
           (SELECT COUNT(*)::int FROM admin_notifications WHERE id = ANY($2::int[])) AS notifs_rem,
           (SELECT COUNT(*)::int FROM user_notification_prefs WHERE user_id = ANY($3::int[])) AS prefs_rem,
           (SELECT COUNT(*)::int FROM users WHERE id = ANY($3::int[])) AS users_rem`,
        [createdPresetIds, createdNotifIds, createdUserIds]
      );
      const c = counts.rows[0];
      assert.deepEqual(c, { presets_rem: 0, notifs_rem: 0, prefs_rem: 0, users_rem: 0 });
      console.log(`[wave1-slice2] cleanup=${JSON.stringify(c)}`);
    }
    await closeDb();
  });

  it('rejects unauthenticated requests with 401 on reports/presets and admin/notifications', async () => {
    const calls = [
      ['GET', '/api/reports/presets'],
      ['POST', '/api/reports/presets', { name: 'Anon' }],
      ['GET', '/api/admin/notifications'],
      ['PATCH', `/api/admin/notifications/${notif1}/read`, {}],
      ['POST', '/api/admin/notifications/read-all', {}],
      ['PUT', '/api/admin/notifications/preferences', { query: false }],
    ];
    for (const [method, urlPath, body] of calls) {
      const res = await reqJson(method, urlPath, { body });
      assert.equal(res.status, 401, `${method} ${urlPath} should require auth`);
    }
  });

  it('guards reports/presets with Finance Ledger permissions (allows temple_admin/accountant, denies unpermitted roles, masks cross-tenant probes)', async () => {
    for (const role of ['priest', 'gate_staff', 'volunteer', 'counter_staff', 'comms_coordinator']) {
      const g = await reqJson('GET', '/api/reports/presets', { token: tokens[role] });
      assert.equal(g.status, 403, `GET /reports/presets should deny ${role}`);
      const p = await reqJson('POST', '/api/reports/presets', {
        token: tokens[role],
        body: { name: `Denied ${role}` },
      });
      assert.equal(p.status, 403, `POST /reports/presets should deny ${role}`);
    }

    // Authorized: temple_admin and accountant
    const adminCreate = await reqJson('POST', '/api/reports/presets', {
      token: tokens.temple_admin,
      body: { name: `Admin Preset ${nonce}`, report_type: 'daily_collection' },
    });
    assert.equal(adminCreate.status, 201);
    assert.equal(adminCreate.json.temple_id, temple1);
    createdPresetIds.push(adminCreate.json.id);

    const accCreate = await reqJson('POST', '/api/reports/presets', {
      token: tokens.accountant,
      body: { name: `Accountant Preset ${nonce}`, report_type: 'daily_collection' },
    });
    assert.equal(accCreate.status, 201);
    assert.equal(accCreate.json.temple_id, temple1);
    createdPresetIds.push(accCreate.json.id);

    const accList = await reqJson('GET', '/api/reports/presets', { token: tokens.accountant });
    assert.equal(accList.status, 200);
    assert.ok(Array.isArray(accList.json), 'legacy response shape must remain unwrapped array');
    assert.ok(accList.json.some((r) => r.id === accCreate.json.id));

    // Cross-tenant query/body probes return uniform 404 RESOURCE_NOT_FOUND
    const crossGet = await reqJson('GET', `/api/reports/presets?templeId=${temple2}`, { token: tokens.temple_admin });
    const crossPost = await reqJson('POST', '/api/reports/presets', {
      token: tokens.accountant,
      body: { name: 'Cross', temple_id: temple2 },
    });
    assert.equal(crossGet.status, 404);
    assert.equal(crossPost.status, 404);
    assert.equal(crossGet.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(crossGet.json, crossPost.json);

    // Accountant hybrid cut remains intact on Settings & RBAC
    const cut = await reqJson('GET', '/api/rbac/permissions', { token: tokens.accountant });
    assert.equal(cut.status, 403);
    assert.equal(cut.json.code, 'ACCOUNTANT_RBAC_CUT');
  });

  it('guards admin/notifications, allows authorized roles (including comms_coordinator), and returns uniform 404 on cross-tenant/missing IDs', async () => {
    for (const role of ['gate_staff', 'volunteer']) {
      const g = await reqJson('GET', '/api/admin/notifications', { token: tokens[role] });
      assert.equal(g.status, 403, `GET /admin/notifications should deny ${role}`);
      const r = await reqJson('PATCH', `/api/admin/notifications/${notif1}/read`, { token: tokens[role], body: {} });
      assert.equal(r.status, 403, `PATCH /read should deny ${role}`);
      const ra = await reqJson('POST', '/api/admin/notifications/read-all', { token: tokens[role], body: {} });
      assert.equal(ra.status, 403, `POST /read-all should deny ${role}`);
      const pr = await reqJson('PUT', '/api/admin/notifications/preferences', { token: tokens[role], body: { query: false } });
      assert.equal(pr.status, 403, `PUT /preferences should deny ${role}`);
    }

    // counter_staff has Communications view=true, edit=false
    const csGet = await reqJson('GET', '/api/admin/notifications', { token: tokens.counter_staff });
    assert.equal(csGet.status, 200);
    const csWrite = await reqJson('POST', '/api/admin/notifications/read-all', { token: tokens.counter_staff, body: {} });
    assert.equal(csWrite.status, 403);

    // comms_coordinator can read notifications and update own preferences
    const commsGet = await reqJson('GET', '/api/admin/notifications', { token: tokens.comms_coordinator });
    assert.equal(commsGet.status, 200);
    assert.ok(commsGet.json.notifications.some((n) => n.id === notif1));
    assert.ok(!commsGet.json.notifications.some((n) => n.id === notif2), 'must never leak foreign temple notification');

    const commsPrefs = await reqJson('PUT', '/api/admin/notifications/preferences', {
      token: tokens.comms_coordinator,
      body: { query: false, new_booking: true },
    });
    assert.equal(commsPrefs.status, 200);
    assert.equal(commsPrefs.json.user_id, commsUser1.id);
    assert.equal(commsPrefs.json.query, false);

    // Cross-tenant, nonexistent, and malformed ID probes all return uniform 404 RESOURCE_NOT_FOUND
    const crossProbe = await reqJson('PATCH', `/api/admin/notifications/${notif2}/read`, {
      token: tokens.temple_admin,
      body: {},
    });
    const missingProbe = await reqJson('PATCH', `/api/admin/notifications/999999999/read`, {
      token: tokens.temple_admin,
      body: {},
    });
    const badIdProbe = await reqJson('PATCH', `/api/admin/notifications/not-a-number/read`, {
      token: tokens.temple_admin,
      body: {},
    });
    assert.equal(crossProbe.status, 404);
    assert.equal(missingProbe.status, 404);
    assert.equal(badIdProbe.status, 404);
    assert.equal(crossProbe.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(crossProbe.json, missingProbe.json);
    assert.deepEqual(crossProbe.json, badIdProbe.json);

    // Authorized read on own temple's notification + read-all must leave temple2's notification untouched
    const ownRead = await reqJson('PATCH', `/api/admin/notifications/${notif1}/read`, {
      token: tokens.comms_coordinator,
      body: {},
    });
    assert.equal(ownRead.status, 200);
    assert.equal(ownRead.json.is_read, true);

    const t2Check = await pool.query(`SELECT is_read FROM admin_notifications WHERE id = $1`, [notif2]);
    assert.equal(t2Check.rows[0].is_read, false, 'temple2 notification must remain unread');
  });
});
