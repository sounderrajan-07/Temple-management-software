import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { sendV1Data, v1ErrorHandler } from '../src/middleware/apiV1.js';
import { requireIdempotencyKey } from '../src/middleware/idempotency.js';
import { computeEtag, setEtag, assertIfMatch } from '../src/utils/etag.js';
import { parseLimit, encodeCursor, decodeCursor, buildCursorPage } from '../src/utils/pagination.js';

describe('Task 10: DB-Backed Idempotency-Key, If-Match ETag & Cursor Pagination', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const scopePrefix = `task10_${nonce}`;
  let execCount = 0;
  let failOnce = false;
  let slowMs = 0;

  async function reqJson(method, path, { headers = {}, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'migrations must be idempotent');
    assert.ok(mig2.skipped.includes('0006'), 'migration 0006 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task10] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const app = express();
    app.use(requestIdMiddleware);
    app.use(express.json());

    app.post(
      '/api/v1/test-idem',
      requireIdempotencyKey({
        getScopeKey: (req) => `${scopePrefix}|tenant:${req.headers['x-test-tenant'] || '1'}`,
      }),
      async (req, res) => {
        execCount += 1;
        if (slowMs > 0) {
          await new Promise((r) => setTimeout(r, slowMs));
        }
        if (failOnce) {
          failOnce = false;
          return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'boom' } });
        }
        return sendV1Data(res, { echoed: req.body, run: execCount }, undefined, 201);
      }
    );

    const currentEtag = computeEtag(3);
    app.patch('/api/v1/test-etag', (req, res) => {
      if (!assertIfMatch(req, res, currentEtag)) return;
      setEtag(res, computeEtag(4));
      return sendV1Data(res, { version: 4 });
    });

    app.use(v1ErrorHandler);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      await pool.query(`DELETE FROM idempotency_keys WHERE scope_key LIKE $1`, [`${scopePrefix}%`]);
    }
    await closeDb();
  });

  it('rejects missing or invalid Idempotency-Key with 400', async () => {
    const missing = await reqJson('POST', '/api/v1/test-idem', { body: { a: 1 } });
    assert.equal(missing.status, 400);
    assert.equal(missing.json.error.code, 'IDEMPOTENCY_KEY_REQUIRED');

    const bad = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': 'bad key with spaces!' },
      body: { a: 1 },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error.code, 'IDEMPOTENCY_KEY_INVALID');
  });

  it('executes once, replays saved response with X-Idempotency-Replayed, isolates tenants, and rejects payload mismatch', async () => {
    execCount = 0;
    const key = `key_${nonce}_1`;

    // First call executes handler (with key order {b,a})
    const r1 = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': key, 'x-test-tenant': 'A' },
      body: { b: 2, a: 1 },
    });
    assert.equal(r1.status, 201);
    assert.equal(execCount, 1);
    assert.equal(r1.headers.get('x-idempotency-replayed'), null);

    // Replay with canonically identical payload {a,b} -> replays without re-running handler
    const r2 = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': key, 'x-test-tenant': 'A' },
      body: { a: 1, b: 2 },
    });
    assert.equal(r2.status, 201);
    assert.equal(execCount, 1, 'handler must NOT re-run on replay');
    assert.equal(r2.headers.get('x-idempotency-replayed'), 'true');
    assert.deepEqual(r2.json, r1.json);

    // Different payload with same key -> 422 IDEMPOTENCY_PAYLOAD_MISMATCH
    const mismatch = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': key, 'x-test-tenant': 'A' },
      body: { a: 999 },
    });
    assert.equal(mismatch.status, 422);
    assert.equal(mismatch.json.error.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

    // Different tenant with same key -> does NOT collide
    const otherTenant = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': key, 'x-test-tenant': 'B' },
      body: { a: 999 },
    });
    assert.equal(otherTenant.status, 201);
    assert.equal(execCount, 2);
  });

  it('returns 409 IDEMPOTENCY_IN_PROGRESS for concurrent duplicate and cleans up on 500', async () => {
    const raceKey = `race_${nonce}`;
    slowMs = 1800;
    const p1 = reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': raceKey, 'x-test-tenant': 'C' },
      body: { x: 1 },
    });
    await new Promise((r) => setTimeout(r, 600));
    const p2 = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': raceKey, 'x-test-tenant': 'C' },
      body: { x: 1 },
    });
    const r1 = await p1;
    slowMs = 0;

    assert.equal(r1.status, 201);
    assert.equal(p2.status, 409);
    assert.equal(p2.json.error.code, 'IDEMPOTENCY_IN_PROGRESS');

    // 500 releases slot so retry succeeds
    const retryKey = `err_${nonce}`;
    failOnce = true;
    const f1 = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': retryKey, 'x-test-tenant': 'D' },
      body: { y: 1 },
    });
    assert.equal(f1.status, 500);
    await new Promise((r) => setTimeout(r, 150)); // allow async slot DELETE to finish

    const f2 = await reqJson('POST', '/api/v1/test-idem', {
      headers: { 'Idempotency-Key': retryKey, 'x-test-tenant': 'D' },
      body: { y: 1 },
    });
    assert.equal(f2.status, 201);
  });

  it('enforces If-Match ETag: 428 missing, 409 stale, 200 matching quoted ETag', async () => {
    const missing = await reqJson('PATCH', '/api/v1/test-etag', { body: {} });
    assert.equal(missing.status, 428);
    assert.equal(missing.json.error.code, 'PRECONDITION_REQUIRED');

    const stale = await reqJson('PATCH', '/api/v1/test-etag', {
      headers: { 'If-Match': '"v1"' },
      body: {},
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.error.code, 'VERSION_CONFLICT');

    const ok = await reqJson('PATCH', '/api/v1/test-etag', {
      headers: { 'If-Match': '"v3"' },
      body: {},
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('etag'), '"v4"');
  });

  it('cursor pagination enforces default/max limits, rejects bad cursors, and traverses tie sort values cleanly', () => {
    assert.equal(parseLimit(undefined), 25);
    assert.equal(parseLimit('100'), 100);
    assert.throws(() => parseLimit('0'), (e) => e.status === 400 && e.code === 'INVALID_LIMIT');
    assert.throws(() => parseLimit('101'), (e) => e.status === 400 && e.code === 'INVALID_LIMIT');
    assert.throws(() => parseLimit('abc'), (e) => e.status === 400 && e.code === 'INVALID_LIMIT');

    assert.throws(() => decodeCursor('not_valid_base64!'), (e) => e.status === 400 && e.code === 'INVALID_CURSOR');
    assert.throws(() => decodeCursor('a'.repeat(513)), (e) => e.status === 400 && e.code === 'INVALID_CURSOR');

    const dataset = [
      { ts: '2026-12-30T10:00:00Z', id: 5 },
      { ts: '2026-12-30T10:00:00Z', id: 4 },
      { ts: '2026-12-30T10:00:00Z', id: 3 },
      { ts: '2026-12-30T09:00:00Z', id: 2 },
      { ts: '2026-12-30T09:00:00Z', id: 1 },
    ];
    const p1 = buildCursorPage(dataset.slice(0, 3), 2, (r) => ({ sortValue: r.ts, id: r.id }));
    assert.equal(p1.items.length, 2);
    assert.equal(p1.meta.has_more, true);
    assert.equal(p1.meta.limit, 2);
    assert.deepEqual(decodeCursor(p1.meta.next_cursor), { sortValue: '2026-12-30T10:00:00Z', id: 4 });

    const p2 = buildCursorPage(dataset.slice(2, 5), 2, (r) => ({ sortValue: r.ts, id: r.id }));
    assert.equal(p2.items.length, 2);
    assert.equal(p2.meta.has_more, true);

    const p3 = buildCursorPage(dataset.slice(4), 2, (r) => ({ sortValue: r.ts, id: r.id }));
    assert.equal(p3.items.length, 1);
    assert.equal(p3.meta.has_more, false);
    assert.equal(p3.meta.next_cursor, null);

    const allIds = [...p1.items, ...p2.items, ...p3.items].map((r) => r.id);
    assert.deepEqual(allIds, [5, 4, 3, 2, 1]);
  });
});
