import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import communicationsRouter from '../src/routes/communications.js';

describe('Wave 1 — Slice 3: Migration 0008 Communications RBAC, IDOR Fix & Assign Audit Fix', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdMessageIds = [];
  const createdNotifLogIds = [];
  const createdUserIds = [];
  let temple1;
  let temple2;
  let msg1;
  let msg2;
  let adminUser1;
  let commsUser1;
  let devoteeEmail;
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
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'second migration run must apply zero migrations');
    assert.ok(mig2.skipped.includes('0008'), 'migration 0008 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[wave1-slice3] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const mkUser = async (templeId, role, label) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [templeId, `Wave1 S3 ${label}`, `wave1_s3_${label}_${nonce}@example.test`, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    adminUser1 = await mkUser(temple1, 'temple_admin', 'admin1');
    commsUser1 = await mkUser(temple1, 'comms_coordinator', 'comms1');
    devoteeEmail = `wave1_s3_devotee_${nonce}@example.test`;

    tokens.temple_admin = signToken(adminUser1, {}, '30m');
    tokens.comms_coordinator = signToken(commsUser1, {}, '30m');
    tokens.gate_staff = signToken(
      { id: null, email: `gate_${nonce}@example.test`, role: 'gate_staff', temple_id: temple1, full_name: 'Gate' },
      {},
      '30m'
    );
    tokens.volunteer = signToken(
      { id: null, email: `vol_${nonce}@example.test`, role: 'volunteer', temple_id: temple1, full_name: 'Volunteer' },
      {},
      '30m'
    );
    tokens.devotee = signToken(
      { id: null, email: devoteeEmail, role: 'devotee', temple_id: temple1, full_name: 'Devotee S3' },
      {},
      '30m'
    );

    const m1 = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_email, category, subject, message, status)
       VALUES ($1, 'Devotee T1', $2, 'Seva Enquiry', $3, 'Hello T1', 'open') RETURNING id`,
      [temple1, devoteeEmail, `Wave1 S3 Msg1 ${nonce}`]
    );
    msg1 = m1.rows[0].id;
    createdMessageIds.push(msg1);

    const m2 = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_email, category, subject, message, status)
       VALUES ($1, 'Devotee T2', $2, 'Seva Enquiry', $3, 'Hello T2', 'open') RETURNING id`,
      [temple2, `other_devotee_${nonce}@example.test`, `Wave1 S3 Msg2 ${nonce}`]
    );
    msg2 = m2.rows[0].id;
    createdMessageIds.push(msg2);

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api/communications', communicationsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdNotifLogIds.length > 0) {
        await pool.query(`DELETE FROM notification_logs WHERE id = ANY($1::int[])`, [createdNotifLogIds]);
      }
      if (createdMessageIds.length > 0) {
        await pool.query(`DELETE FROM seva_messages WHERE id = ANY($1::int[])`, [createdMessageIds]);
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
            `[wave1-slice3] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
          );
        }
      }

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM seva_messages WHERE id = ANY($1::int[])) AS messages_rem,
           (SELECT COUNT(*)::int FROM notification_logs WHERE id = ANY($2::int[])) AS notif_logs_rem`,
        [createdMessageIds, createdNotifLogIds]
      );
      assert.deepEqual(rem.rows[0], { messages_rem: 0, notif_logs_rem: 0 });
      console.log(`[wave1-slice3] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('seeds Communications rows via 0008 idempotently with zero duplicates and preserves least-privilege matrix', async () => {
    const res = await pool.query(
      `SELECT role_name, can_view, can_create, can_edit, can_delete, can_approve, can_export, COUNT(*)::int AS cnt
       FROM role_permissions
       WHERE organization_id IS NULL AND temple_id IS NULL
         AND module = 'Communications' AND module_key = 'communications'
       GROUP BY role_name, can_view, can_create, can_edit, can_delete, can_approve, can_export
       ORDER BY role_name`
    );
    const byRole = Object.fromEntries(res.rows.map((r) => [r.role_name, r]));
    assert.equal(res.rows.every((r) => r.cnt === 1), true, 'zero duplicate Communications rows');
    assert.equal(byRole.comms_coordinator.can_view, true);
    assert.equal(byRole.comms_coordinator.can_create, true);
    assert.equal(byRole.comms_coordinator.can_edit, true);
    assert.equal(byRole.gate_staff.can_view, false);
    assert.equal(byRole.gate_staff.can_edit, false);
    assert.equal(byRole.volunteer.can_view, false);
    assert.equal(byRole.volunteer.can_edit, false);
    assert.equal(byRole.storekeeper.can_view, false);
    assert.equal(byRole.event_lead.can_view, true);
    assert.equal(byRole.event_lead.can_edit, false);
    assert.equal(byRole.priest_coordinator.can_view, true);
    assert.equal(byRole.priest_coordinator.can_edit, false);
  });

  it('rejects unauthenticated requests with 401 on guarded communications endpoints', async () => {
    for (const [method, urlPath, body] of [
      ['GET', '/api/communications/messages'],
      ['GET', '/api/communications/darshan/scheduled'],
      ['PATCH', `/api/communications/messages/${msg1}/reply`, { reply_text: 'Hi' }],
      ['PATCH', `/api/communications/messages/${msg1}/assign`, { assigned_to: 'Someone' }],
    ]) {
      const r = await reqJson(method, urlPath, { body });
      assert.equal(r.status, 401, `${method} ${urlPath} should require auth`);
    }
  });

  it('denies gate_staff/volunteer (403) and allows temple_admin/comms_coordinator (200) via real 0008 DB rows', async () => {
    for (const role of ['gate_staff', 'volunteer']) {
      const m = await reqJson('GET', '/api/communications/messages', { token: tokens[role] });
      assert.equal(m.status, 403, `GET /messages should deny ${role}`);
      const d = await reqJson('GET', '/api/communications/darshan/scheduled', { token: tokens[role] });
      assert.equal(d.status, 403, `GET /darshan/scheduled should deny ${role}`);
    }

    for (const role of ['temple_admin', 'comms_coordinator']) {
      const m = await reqJson('GET', '/api/communications/messages', { token: tokens[role] });
      assert.equal(m.status, 200, `GET /messages should allow ${role}`);
      assert.ok(Array.isArray(m.json), 'legacy response shape must remain unwrapped array');
      assert.ok(m.json.some((row) => row.id === msg1));
      assert.ok(!m.json.some((row) => row.id === msg2), 'must never leak foreign temple message');

      const d = await reqJson('GET', '/api/communications/darshan/scheduled', { token: tokens[role] });
      assert.equal(d.status, 200, `GET /darshan/scheduled should allow ${role}`);
      assert.ok(Array.isArray(d.json));
    }

    // Devotee self-service view stays strictly scoped to own messages + own temple
    const devRes = await reqJson('GET', '/api/communications/messages', { token: tokens.devotee });
    assert.equal(devRes.status, 200);
    assert.deepEqual(devRes.json.map((r) => r.id), [msg1]);

    const devCross = await reqJson('GET', `/api/communications/messages?templeId=${temple2}`, { token: tokens.devotee });
    assert.equal(devCross.status, 404);
    assert.equal(devCross.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('blocks cross-tenant reply/assign with uniform 404 RESOURCE_NOT_FOUND and leaves foreign row untouched', async () => {
    const crossReply = await reqJson('PATCH', `/api/communications/messages/${msg2}/reply`, {
      token: tokens.comms_coordinator,
      body: { reply_text: 'Cross-tenant attempt' },
    });
    const missingReply = await reqJson('PATCH', `/api/communications/messages/999999999/reply`, {
      token: tokens.comms_coordinator,
      body: { reply_text: 'Missing' },
    });
    const badReply = await reqJson('PATCH', `/api/communications/messages/not-an-id/reply`, {
      token: tokens.comms_coordinator,
      body: { reply_text: 'Bad ID' },
    });
    assert.equal(crossReply.status, 404);
    assert.equal(missingReply.status, 404);
    assert.equal(badReply.status, 404);
    assert.equal(crossReply.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(crossReply.json, missingReply.json);
    assert.deepEqual(crossReply.json, badReply.json);

    const crossAssign = await reqJson('PATCH', `/api/communications/messages/${msg2}/assign`, {
      token: tokens.temple_admin,
      body: { assigned_to: 'Intruder' },
    });
    const missingAssign = await reqJson('PATCH', `/api/communications/messages/999999999/assign`, {
      token: tokens.temple_admin,
      body: { assigned_to: 'Missing' },
    });
    assert.equal(crossAssign.status, 404);
    assert.equal(missingAssign.status, 404);
    assert.equal(crossAssign.json.code, 'RESOURCE_NOT_FOUND');
    assert.deepEqual(crossAssign.json, missingAssign.json);

    const checkForeign = await pool.query(
      `SELECT status, reply_text, assigned_to FROM seva_messages WHERE id = $1`,
      [msg2]
    );
    assert.deepEqual(checkForeign.rows[0], { status: 'open', reply_text: null, assigned_to: null });
  });

  it('allows valid assign (no ReferenceError/500) and records seva_message.assigned audit log entry', async () => {
    const res = await reqJson('PATCH', `/api/communications/messages/${msg1}/assign`, {
      token: tokens.comms_coordinator,
      body: { assigned_to: 'Pt. Subramanian' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.id, msg1);
    assert.equal(res.json.assigned_to, 'Pt. Subramanian');

    const auditRes = await pool.query(
      `SELECT action, entity_type, entity_id, temple_id, new_value
       FROM audit_logs
       WHERE actor_user_id = $1 AND action = 'seva_message.assigned' AND entity_id = $2
       ORDER BY id DESC LIMIT 1`,
      [commsUser1.id, String(msg1)]
    );
    assert.equal(auditRes.rows.length, 1);
    assert.equal(auditRes.rows[0].entity_type, 'seva_messages');
    assert.equal(auditRes.rows[0].temple_id, temple1);
    assert.deepEqual(auditRes.rows[0].new_value, { assigned_to: 'Pt. Subramanian' });
  });
});
