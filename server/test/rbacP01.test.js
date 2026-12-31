import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { signToken, requireAuth } from '../src/middleware/auth.js';
import rbacRouter from '../src/routes/rbac.js';

describe('Task 2 (P0-1): RBAC Role Allowlist, Session Revocation, Self-Guard & 404 Masking', () => {
  let server;
  let baseUrl;
  let pool;

  const createdUserIds = [];
  const createdJtis = [];
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  let adminUser;
  let adminToken;
  let targetUser;
  let targetJti;
  let targetToken;
  let otherTempleUser;

  async function createTempUser({ templeId, role, label }) {
    const res = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, temple_id, full_name, email, role, is_active`,
      [
        templeId,
        `Test ${label}`,
        `task2_${label}_${nonce}@example.test`,
        '$2a$10$testplaceholderhashdonotlogin000000000000000000000000',
        role,
      ]
    );
    const user = res.rows[0];
    createdUserIds.push(user.id);
    return user;
  }

  async function createSession(user) {
    const jti = `jti_${crypto.randomBytes(12).toString('hex')}`;
    createdJtis.push(jti);
    await pool.query(
      `INSERT INTO user_sessions (jti, user_id, user_email, user_role, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour')`,
      [jti, user.id, user.email, user.role]
    );
    return { jti, token: signToken(user, { jti }, '1h') };
  }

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
    console.log(`[task2] mode=${db.mode}`);

    // Use existing temples 1 and 2 in Neon without altering them.
    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 2`);
    assert.ok(tRes.rows.length >= 2, 'need at least 2 temples for cross-tenant masking test');
    const temple1 = tRes.rows[0].id;
    const temple2 = tRes.rows[1].id;

    adminUser = await createTempUser({ templeId: temple1, role: 'temple_admin', label: 'admin' });
    const adminSess = await createSession(adminUser);
    adminToken = adminSess.token;

    targetUser = await createTempUser({ templeId: temple1, role: 'priest', label: 'target' });
    const targetSess = await createSession(targetUser);
    targetJti = targetSess.jti;
    targetToken = targetSess.token;

    otherTempleUser = await createTempUser({
      templeId: temple2,
      role: 'priest',
      label: 'other_temple',
    });

    const app = express();
    app.use(express.json());
    app.use('/api/rbac', rbacRouter);
    app.get('/api/probe-auth', requireAuth, (req, res) => {
      res.json({ ok: true, user_id: req.user.id });
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (pool && createdUserIds.length > 0) {
      // audit_logs is append-only (trg_audit_logs_immutable, migration 0007); clean up mutable
      // records and only delete temp users not referenced by immutable audit_logs (ON DELETE SET NULL
      // fires BEFORE UPDATE on audit_logs).
      await pool.query(`DELETE FROM refresh_tokens WHERE user_id = ANY($1::int[])`, [createdUserIds]);
      await pool.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::int[])`, [createdUserIds]);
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
          `[rbacP01] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
        );
      }
    }
    await closeDb();
  });

  it('rejects all platform_* / platform roles with 403 and leaves target unchanged', async () => {
    const blockedRoles = [
      'super_admin',
      'platform_admin',
      'support_executive',
      'platform_finance',
      'read_only_auditor',
      'platform_custom',
    ];
    for (const badRole of blockedRoles) {
      const { status, json } = await reqJson('PATCH', `/api/rbac/users/${targetUser.id}/role`, {
        token: adminToken,
        body: { role: badRole },
      });
      assert.equal(status, 403, `Expected 403 for role=${badRole}, got ${status}`);
      assert.equal(json.code, 'FORBIDDEN_PLATFORM_ROLE');
    }

    const dbUser = await pool.query(`SELECT role FROM users WHERE id = $1`, [targetUser.id]);
    assert.equal(dbUser.rows[0].role, 'priest');
    const sess = await pool.query(`SELECT revoked_at FROM user_sessions WHERE jti = $1`, [targetJti]);
    assert.equal(sess.rows[0].revoked_at, null);
  });

  it('rejects unknown/non-allowlisted roles with 422', async () => {
    const { status, json } = await reqJson('PATCH', `/api/rbac/users/${targetUser.id}/role`, {
      token: adminToken,
      body: { role: 'wizard_king' },
    });
    assert.equal(status, 422);
    assert.equal(json.code, 'INVALID_TENANT_ROLE');
  });

  it('blocks self-role escalation and self-deactivation with 403', async () => {
    const { status, json } = await reqJson('PATCH', `/api/rbac/users/${adminUser.id}/role`, {
      token: adminToken,
      body: { role: 'accountant', is_active: false },
    });
    assert.equal(status, 403);
    assert.equal(json.code, 'SELF_ROLE_CHANGE_FORBIDDEN');
  });

  it('returns uniform 404 RESOURCE_NOT_FOUND for cross-tenant and nonexistent user IDs', async () => {
    const crossTenant = await reqJson('PATCH', `/api/rbac/users/${otherTempleUser.id}/role`, {
      token: adminToken,
      body: { role: 'accountant' },
    });
    const nonexistent = await reqJson('PATCH', `/api/rbac/users/999999999/role`, {
      token: adminToken,
      body: { role: 'accountant' },
    });
    assert.equal(crossTenant.status, 404);
    assert.equal(nonexistent.status, 404);
    assert.deepEqual(crossTenant.json, nonexistent.json);
    assert.equal(crossTenant.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('updates valid tenant role, revokes target sessions, logs audit entry, and rejects revoked token (401)', async () => {
    // Confirm target token works BEFORE role change.
    const beforeProbe = await reqJson('GET', '/api/probe-auth', { token: targetToken });
    assert.equal(beforeProbe.status, 200);

    const { status, json } = await reqJson('PATCH', `/api/rbac/users/${targetUser.id}/role`, {
      token: adminToken,
      body: { role: 'accountant' },
    });
    assert.equal(status, 200);
    // Preserve legacy flat JSON object shape for client/src/api.js
    assert.equal(json.id, targetUser.id);
    assert.equal(json.role, 'accountant');

    // Target's active session must be revoked in DB.
    const sess = await pool.query(`SELECT revoked_at FROM user_sessions WHERE jti = $1`, [targetJti]);
    assert.ok(sess.rows[0].revoked_at, 'target session should have revoked_at set');

    // Audit log row must exist with actor, target, and before/after role.
    const audit = await pool.query(
      `SELECT actor_user_id, action, entity_id, old_value, new_value
       FROM audit_logs
       WHERE action = 'user.role_updated' AND entity_id = $1
       ORDER BY id DESC LIMIT 1`,
      [String(targetUser.id)]
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_user_id, adminUser.id);
    assert.equal(audit.rows[0].old_value.role, 'priest');
    assert.equal(audit.rows[0].new_value.role, 'accountant');
    assert.equal(audit.rows[0].new_value.revoked_sessions, 1);

    // Subsequent authenticated request with revoked token MUST return 401.
    const afterProbe = await reqJson('GET', '/api/probe-auth', { token: targetToken });
    assert.equal(afterProbe.status, 401);
  });
});
