import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { resolveJwtSecret, signToken, requireAuth } from '../src/middleware/auth.js';
import {
  encryptSecret,
  decryptSecret,
  isEncryptedV1,
  resolveEncryptionKey,
} from '../src/utils/secretBox.js';
import { generateTotpCode } from '../src/utils/totp.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';
import superAdminUsersRouter from '../src/routes/superAdminUsers.js';

describe('Task 6 (P0-4): JWT_SECRET Enforcement, v1 Envelope Encryption & Rate Limiting', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const createdUserIds = [];
  let testUser;
  let testToken;

  const TEST_KEY_HEX = crypto.randomBytes(32).toString('hex');

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'migrations must be idempotent');
    assert.ok(mig2.skipped.includes('0003'), 'migration 0003 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task6] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES (NULL, 'Task6 Admin', $1, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'super_admin', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [`task6_sa_${nonce}@example.test`]
    );
    testUser = uRes.rows[0];
    createdUserIds.push(testUser.id);
    testToken = signToken(testUser, {}, '30m');

    const app = express();
    app.use(express.json());
    app.use('/api/super', requireAuth, superAdminUsersRouter);

    const tightLimiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Slow down' });
    app.post('/api/test-rate-limit', tightLimiter, (_req, res) => res.json({ ok: true }));

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool && createdUserIds.length > 0) {
      // audit_logs is append-only (trg_audit_logs_immutable, migration 0007); ON DELETE SET NULL
      // also triggers BEFORE UPDATE on audit_logs, so only delete unreferenced temp users and
      // deactivate any temp users retained for immutable audit_logs FK integrity.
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
          `[authHardeningP04] Note: retained ${retained.rows.length} deactivated temp user(s) referenced by immutable audit_logs (ON DELETE SET NULL blocked by trg_audit_logs_immutable)`
        );
      }
    }
    await closeDb();
  });

  it('rejects missing, short (<32), and placeholder JWT_SECRET in non-dev environments', () => {
    assert.throws(() => resolveJwtSecret({ NODE_ENV: 'production' }), /required/);
    assert.throws(() => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'too_short' }), /at least 32/);
    assert.throws(
      () => resolveJwtSecret({ NODE_ENV: 'staging', JWT_SECRET: 'templeos_dev_secret_change_in_production' }),
      /placeholder/
    );
    const strong = crypto.randomBytes(32).toString('hex');
    assert.equal(resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: strong }), strong);
  });

  it('rejects missing encryption key in non-dev and round-trips v1 AES-256-GCM envelope with random IV & tamper check', () => {
    assert.throws(() => resolveEncryptionKey({ NODE_ENV: 'production' }), /Missing or invalid/);

    const env = { NODE_ENV: 'production', TOTP_ENCRYPTION_KEY: TEST_KEY_HEX };
    const e1 = encryptSecret('JBSWY3DPEHPK3PXP', { dekId: 'dek_test_1', env });
    const e2 = encryptSecret('JBSWY3DPEHPK3PXP', { dekId: 'dek_test_1', env });

    assert.ok(isEncryptedV1(e1));
    assert.match(e1, /^v1:dek_test_1:[A-Za-z0-9+/=]+$/);
    assert.notEqual(e1, e2, 'repeated encryptions must produce distinct ciphertexts (random IV)');

    const d1 = decryptSecret(e1, { env });
    assert.equal(d1.plaintext, 'JBSWY3DPEHPK3PXP');
    assert.equal(d1.isLegacyPlaintext, false);
    assert.equal(d1.dekId, 'dek_test_1');

    // Tamper check (flip last byte before base64 re-encode)
    const parts = e1.split(':');
    const raw = Buffer.from(parts[2], 'base64');
    raw[raw.length - 1] ^= 0xff;
    const tampered = `${parts[0]}:${parts[1]}:${raw.toString('base64')}`;
    assert.throws(() => decryptSecret(tampered, { env }));

    // Legacy plaintext dual-read compatibility
    const legacy = decryptSecret('LEGACYBASE32SECRET', { allowLegacyPlaintext: true, env });
    assert.equal(legacy.plaintext, 'LEGACYBASE32SECRET');
    assert.equal(legacy.isLegacyPlaintext, true);
  });

  it('persists v1:... ciphertext (not plaintext) during 2FA enrollment in Neon and verifies TOTP', async () => {
    const setupRes = await fetch(`${baseUrl}/api/super/users/me/2fa/setup`, {
      method: 'POST',
      headers: { authorization: `Bearer ${testToken}` },
    });
    assert.equal(setupRes.status, 200);
    const setupJson = await setupRes.json();
    assert.ok(setupJson.secret);

    const dbRow = await pool.query(`SELECT two_fa_secret FROM users WHERE id = $1`, [testUser.id]);
    const stored = dbRow.rows[0].two_fa_secret;
    assert.ok(isEncryptedV1(stored), 'two_fa_secret must be stored as v1:... envelope');
    assert.notEqual(stored, setupJson.secret, 'plaintext secret must never be persisted');

    const code = generateTotpCode(setupJson.secret);
    const verifyRes = await fetch(`${baseUrl}/api/super/users/me/2fa/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${testToken}` },
      body: JSON.stringify({ code }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = await verifyRes.json();
    assert.equal(verifyJson.two_fa_enabled, true);
  });

  it('returns 429 with Retry-After and RateLimit-* headers when rate limit is exceeded', async () => {
    const r1 = await fetch(`${baseUrl}/api/test-rate-limit`, { method: 'POST' });
    const r2 = await fetch(`${baseUrl}/api/test-rate-limit`, { method: 'POST' });
    const r3 = await fetch(`${baseUrl}/api/test-rate-limit`, { method: 'POST' });

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1, 'Retry-After header must be present');
    assert.equal(r3.headers.get('ratelimit-limit'), '2');
    assert.equal(r3.headers.get('ratelimit-remaining'), '0');
    const body = await r3.json();
    assert.equal(body.code, 'RATE_LIMITED');
  });
});
