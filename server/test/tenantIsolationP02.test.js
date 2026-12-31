import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import {
  signToken,
  requireAuth,
  enforceTenantScope,
  requireAdminPermission,
  requirePlatformRole,
} from '../src/middleware/auth.js';

describe('Task 3 (P0-2): Direct Platform Write Block, Tenant Param Mismatch & 404 Masking', () => {
  let server;
  let baseUrl;
  let pool;
  let mutatorCount = 0;

  const createdUserIds = [];
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const tokens = {};
  let temple1;
  let temple2;

  async function createTempUser({ templeId, role, label }) {
    const res = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [
        templeId,
        `Task3 ${label}`,
        `task3_${label}_${nonce}@example.test`,
        '$2a$10$testplaceholderhashdonotlogin000000000000000000000000',
        role,
      ]
    );
    const user = res.rows[0];
    createdUserIds.push(user.id);
    const jti = `jti_${crypto.randomBytes(12).toString('hex')}`;
    await pool.query(
      `INSERT INTO user_sessions (jti, user_id, user_email, user_role, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour')`,
      [jti, user.id, user.email, user.role]
    );
    return { user, token: signToken(user, { jti }, '1h') };
  }

  async function reqJson(method, path, { token, body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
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
    console.log(`[task3] mode=${db.mode}`);

    const tRes = await pool.query(`SELECT id, organization_id FROM temples ORDER BY id ASC LIMIT 2`);
    assert.ok(tRes.rows.length >= 2, 'need at least 2 temples');
    temple1 = tRes.rows[0].id;
    temple2 = tRes.rows[1].id;

    tokens.super_admin = (await createTempUser({ templeId: null, role: 'super_admin', label: 'sa' })).token;
    tokens.support_executive = (await createTempUser({ templeId: null, role: 'support_executive', label: 'se' })).token;
    tokens.platform_finance = (await createTempUser({ templeId: null, role: 'platform_finance', label: 'pf' })).token;
    tokens.temple_admin = (await createTempUser({ templeId: temple1, role: 'temple_admin', label: 'ta' })).token;

    const app = express();
    app.use(express.json());

    // Tenant write & read routes guarded by enforceTenantScope + requireAdminPermission
    app.post(
      '/api/tenant/items',
      requireAuth,
      enforceTenantScope,
      requireAdminPermission('Settings & RBAC', 'edit'),
      (req, res) => {
        mutatorCount += 1;
        res.json({ ok: true, temple_id: req.templeId });
      }
    );
    app.patch(
      '/api/tenant/temples/:templeId/settings',
      requireAuth,
      enforceTenantScope,
      requireAdminPermission('Settings & RBAC', 'edit'),
      (req, res) => {
        mutatorCount += 1;
        res.json({ ok: true, temple_id: req.templeId });
      }
    );
    app.get(
      '/api/tenant/temples/:templeId/overview',
      requireAuth,
      enforceTenantScope,
      requireAdminPermission('Overview', 'view'),
      (req, res) => {
        res.json({ ok: true, temple_id: req.templeId });
      }
    );

    // Direct requireAdminPermission write guard probe (even without enforceTenantScope)
    app.delete(
      '/api/tenant/direct-perm-check',
      requireAuth,
      requireAdminPermission('Settings & RBAC', 'delete'),
      (_req, res) => {
        mutatorCount += 1;
        res.json({ ok: true });
      }
    );

    // Legitimate platform console route
    app.get('/api/super/console-check', requireAuth, requirePlatformRole, (req, res) => {
      res.json({ ok: true, role: req.user.role });
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool && createdUserIds.length > 0) {
      await pool.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::int[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
    }
    await closeDb();
  });

  it('blocks direct platform roles from tenant writes with ?templeId=, body, or header bypass (403)', async () => {
    const startMutations = mutatorCount;
    for (const role of ['super_admin', 'support_executive', 'platform_finance']) {
      const r1 = await reqJson('POST', `/api/tenant/items?templeId=${temple1}`, {
        token: tokens[role],
        body: { temple_id: temple1, name: 'x' },
      });
      assert.equal(r1.status, 403, `${role} POST with ?templeId must be 403`);
      assert.equal(r1.json.code, 'PLATFORM_DIRECT_WRITE_FORBIDDEN');

      const r2 = await reqJson('PATCH', `/api/tenant/temples/${temple2}/settings`, {
        token: tokens[role],
        headers: { 'x-temple-id': String(temple2) },
        body: { name: 'y' },
      });
      assert.equal(r2.status, 403, `${role} PATCH with x-temple-id must be 403`);
      assert.equal(r2.json.code, 'PLATFORM_DIRECT_WRITE_FORBIDDEN');

      const r3 = await reqJson('DELETE', `/api/tenant/direct-perm-check`, {
        token: tokens[role],
      });
      assert.equal(r3.status, 403, `${role} DELETE via requireAdminPermission must be 403`);
      assert.equal(r3.json.code, 'PLATFORM_DIRECT_WRITE_FORBIDDEN');
    }
    assert.equal(mutatorCount, startMutations, 'zero tenant mutations allowed for direct platform roles');
  });

  it('rejects conflicting URL/query/body/header temple_id or organization_id with 422 TENANT_PARAM_MISMATCH', async () => {
    const tMismatch = await reqJson('PATCH', `/api/tenant/temples/${temple1}/settings?templeId=${temple2}`, {
      token: tokens.temple_admin,
      body: { temple_id: temple1 },
    });
    assert.equal(tMismatch.status, 422);
    assert.equal(tMismatch.json.code, 'TENANT_PARAM_MISMATCH');

    const orgMismatch = await reqJson('POST', `/api/tenant/items?organization_id=1`, {
      token: tokens.temple_admin,
      body: { organization_id: 2 },
    });
    assert.equal(orgMismatch.status, 422);
    assert.equal(orgMismatch.json.code, 'TENANT_PARAM_MISMATCH');
  });

  it('allows valid tenant admin write on own temple and masks cross-tenant probes with uniform 404', async () => {
    const own = await reqJson('PATCH', `/api/tenant/temples/${temple1}/settings`, {
      token: tokens.temple_admin,
      body: { temple_id: temple1 },
    });
    assert.equal(own.status, 200);
    assert.equal(own.json.temple_id, temple1);

    const foreign = await reqJson('GET', `/api/tenant/temples/${temple2}/overview`, {
      token: tokens.temple_admin,
    });
    const nonexistent = await reqJson('GET', `/api/tenant/temples/999999999/overview`, {
      token: tokens.temple_admin,
    });
    assert.equal(foreign.status, 404);
    assert.equal(nonexistent.status, 404);
    assert.deepEqual(foreign.json, nonexistent.json);
    assert.equal(foreign.json.code, 'RESOURCE_NOT_FOUND');
  });

  it('preserves platform console read routes', async () => {
    for (const role of ['super_admin', 'support_executive', 'platform_finance']) {
      const res = await reqJson('GET', '/api/super/console-check', { token: tokens[role] });
      assert.equal(res.status, 200);
      assert.equal(res.json.role, role);
    }
  });
});
