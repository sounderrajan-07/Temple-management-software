import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import rbacRouter from '../src/routes/rbac.js';
import adminSettingsRouter from '../src/routes/adminSettings.js';

describe('Task 8 (P1-6): Tenant-Scoped role_permissions, website_mobile Seed, Accountant Cut & users_role_check', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdUserIds = [];
  const createdPermIds = [];
  let temple1;
  let temple2;
  let admin1User;
  let admin1Token;
  let admin2Token;
  let accountant1User;
  let accountant1Token;

  async function reqRaw(method, path, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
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
      json = JSON.parse(text);
    } catch {
      // CSV response
    }
    return { status: res.status, text, json };
  }

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'migrations must be idempotent');
    assert.ok(mig2.skipped.includes('0005'), 'migration 0005 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task8] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    const mkUser = async (templeId, role, label) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [templeId, `Task8 ${label}`, `task8_${label}_${nonce}@example.test`, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };

    admin1User = await mkUser(temple1, 'temple_admin', 'admin1');
    const admin2User = await mkUser(temple2, 'temple_admin', 'admin2');
    accountant1User = await mkUser(temple1, 'accountant', 'acc1');

    admin1Token = signToken(admin1User, {}, '30m');
    admin2Token = signToken(admin2User, {}, '30m');
    accountant1Token = signToken(accountant1User, {}, '30m');

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api/rbac', rbacRouter);
    app.use('/api', adminSettingsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (createdPermIds.length > 0) {
        await pool.query(`DELETE FROM role_permissions WHERE id = ANY($1::int[])`, [createdPermIds]);
      }
      if (createdUserIds.length > 0) {
        // audit_logs is append-only (trg_audit_logs_immutable, migration 0007); delete unreferenced
        // temp users and deactivate any referenced by immutable audit_logs (ON DELETE SET NULL fires
        // BEFORE UPDATE on audit_logs).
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
            `[tenantRbacP16] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
          );
        }
      }
    }
    await closeDb();
  });

  it('seeds website_mobile ("Website & Mobile") once with zero duplicates', async () => {
    const res = await pool.query(
      `SELECT COUNT(*)::int AS cnt, COUNT(DISTINCT role_name)::int AS distinct_roles
       FROM role_permissions
       WHERE organization_id IS NULL AND temple_id IS NULL
         AND module_key = 'website_mobile' AND module = 'Website & Mobile'`
    );
    assert.ok(res.rows[0].cnt >= 10);
    assert.equal(res.rows[0].cnt, res.rows[0].distinct_roles, 'no duplicate system default rows');
  });

  it('copy-on-writes temple override without mutating system default or other temple, and masks cross-tenant 404', async () => {
    const sysRes = await pool.query(
      `SELECT id, can_edit FROM role_permissions
       WHERE organization_id IS NULL AND temple_id IS NULL
         AND role_name = 'priest' AND module = 'Inventory'`
    );
    assert.equal(sysRes.rows.length, 1);
    const sysRow = sysRes.rows[0];
    assert.equal(sysRow.can_edit, false);

    // Temple 1 toggles Inventory edit for priest -> creates temple_id=temple1 override row
    const patchRes = await reqRaw('PATCH', `/api/rbac/permissions/${sysRow.id}`, {
      token: admin1Token,
      body: { can_edit: true },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(Number(patchRes.json.temple_id), temple1);
    assert.equal(patchRes.json.can_edit, true);
    assert.notEqual(patchRes.json.id, sysRow.id, 'must clone to temple override, not overwrite system default');
    createdPermIds.push(patchRes.json.id);

    // System default MUST remain unchanged
    const sysAfter = await pool.query(`SELECT can_edit FROM role_permissions WHERE id = $1`, [sysRow.id]);
    assert.equal(sysAfter.rows[0].can_edit, false);

    // Temple 2 sees unchanged false in GET /api/rbac/permissions
    const t2Matrix = await reqRaw('GET', '/api/rbac/permissions', { token: admin2Token });
    assert.equal(t2Matrix.status, 200);
    const t2PriestInv = t2Matrix.json.find((r) => r.role_name === 'priest' && r.module === 'Inventory');
    assert.equal(t2PriestInv.can_edit, false);

    // Temple 2 probing Temple 1's override ID gets uniform 404 RESOURCE_NOT_FOUND
    const crossProbe = await reqRaw('PATCH', `/api/rbac/permissions/${patchRes.json.id}`, {
      token: admin2Token,
      body: { can_edit: false },
    });
    const missingProbe = await reqRaw('PATCH', `/api/rbac/permissions/999999999`, {
      token: admin2Token,
      body: { can_edit: false },
    });
    assert.equal(crossProbe.status, 404);
    assert.equal(missingProbe.status, 404);
    assert.deepEqual(crossProbe.json, missingProbe.json);
    assert.equal(crossProbe.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('enforces accountant hybrid cut: allows logged devotees export, denies Settings & RBAC', async () => {
    const expRes = await reqRaw('GET', '/api/admin/settings/export/devotees', {
      token: accountant1Token,
    });
    assert.equal(expRes.status, 200);
    assert.ok(expRes.text.length > 0);

    const auditRes = await pool.query(
      `SELECT action, entity_type FROM audit_logs WHERE actor_user_id = $1 AND action = 'data.exported' ORDER BY id DESC LIMIT 1`,
      [accountant1User.id]
    );
    assert.equal(auditRes.rows.length, 1);
    assert.equal(auditRes.rows[0].entity_type, 'devotees');

    // Accountant denied Settings & RBAC read & write
    const rbacDenied = await reqRaw('GET', '/api/rbac/permissions', { token: accountant1Token });
    assert.equal(rbacDenied.status, 403);
    assert.equal(rbacDenied.json.code, 'ACCOUNTANT_RBAC_CUT');

    // Temple admin cannot grant Settings & RBAC to accountant either
    const accSettingRow = await pool.query(
      `SELECT id FROM role_permissions WHERE organization_id IS NULL AND temple_id IS NULL AND role_name = 'accountant' AND module = 'Settings & RBAC'`
    );
    const grantAttempt = await reqRaw('PATCH', `/api/rbac/permissions/${accSettingRow.rows[0].id}`, {
      token: admin1Token,
      body: { can_edit: true },
    });
    assert.equal(grantAttempt.status, 403);
    assert.equal(grantAttempt.json.code, 'ACCOUNTANT_RBAC_CUT');
  });

  it('expanded users_role_check allows newly unlocked roles and rejects invalid role strings', async () => {
    for (const newRole of ['priest_coordinator', 'storekeeper', 'event_lead']) {
      const ins = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, role`,
        [temple1, `Task8 ${newRole}`, `task8_${newRole}_${nonce}@example.test`, newRole]
      );
      createdUserIds.push(ins.rows[0].id);
      assert.equal(ins.rows[0].role, newRole);
    }

    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
           VALUES ($1, 'Bad Role', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'invalid_role_xyz', TRUE)`,
          [temple1, `task8_bad_${nonce}@example.test`]
        ),
      (err) => err.code === '23514'
    );
  });
});
