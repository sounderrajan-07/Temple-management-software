import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { getDb, closeDb } from '../src/db/pool.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { createV1Router, v1ErrorHandler } from '../src/middleware/apiV1.js';
import { formatMoney, toMoneyObject } from '../src/utils/money.js';

describe('Task 9: /api/v1 Foundation Middleware, request_id, 404 Masking & Exact Money Helper', () => {
  let server;
  let baseUrl;

  before(async () => {
    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    console.log(`[task9] mode=${db.mode}`);

    const app = express();
    app.use(requestIdMiddleware);
    app.use(express.json());

    // Legacy health route (must stay unwrapped for client/src/api.js)
    app.get('/api/health', (_req, res) => {
      res.json({ ok: true, service: 'TempleOS API', timestamp: new Date().toISOString() });
    });

    // Dedicated error probe mounted inside /api/v1 envelope error handler
    app.get('/api/v1-error-probe', (_req, _res, next) => {
      const err = new Error('SELECT secret FROM pg_shadow WHERE 1=1');
      err.severity = 'ERROR';
      err.routine = 'parserOpenTable';
      err.status = 500;
      next(err);
    }, v1ErrorHandler);

    app.use('/api/v1', createV1Router({ checkDb: () => getDb({ requirePostgres: true }) }));

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeDb();
  });

  it('GET /api/v1/health returns enveloped data matching X-Request-Id header with no secret leakage', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(res.status, 200);
    const headerId = res.headers.get('x-request-id');
    assert.ok(headerId && headerId.length >= 8);

    const body = await res.json();
    assert.equal(body.request_id, headerId);
    assert.equal(body.data.ok, true);
    assert.equal(body.data.version, 'v1');
    assert.equal(body.data.db_mode, 'postgres');
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes('neon.tech') && !serialized.includes('postgres://'));
  });

  it('echoes safe X-Request-Id and replaces malformed/injection-like X-Request-Id', async () => {
    const goodId = 'client-trace_12345';
    const rGood = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'X-Request-Id': goodId },
    });
    assert.equal(rGood.headers.get('x-request-id'), goodId);
    assert.equal((await rGood.json()).request_id, goodId);

    const badIds = ['bad id with spaces', 'a'.repeat(129), 'evil;rm -rf /'];
    for (const bad of badIds) {
      const rBad = await fetch(`${baseUrl}/api/v1/health`, {
        headers: { 'X-Request-Id': bad },
      });
      const echoed = rBad.headers.get('x-request-id');
      assert.notEqual(echoed, bad);
      assert.match(echoed, /^req_[0-9a-f-]+$/);
    }
  });

  it('unknown /api/v1/* returns uniform 404 RESOURCE_NOT_FOUND envelope', async () => {
    const res = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(res.status, 404);
    const headerId = res.headers.get('x-request-id');
    const body = await res.json();
    assert.equal(body.request_id, headerId);
    assert.equal(body.error.code, 'RESOURCE_NOT_FOUND');
    assert.equal(body.error.message, 'Resource not found');
  });

  it('strips stack traces and SQL details in /api/v1 error handler when NODE_ENV=production', async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = await fetch(`${baseUrl}/api/v1-error-probe`);
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.error.code, 'INTERNAL_ERROR');
      assert.equal(body.error.message, 'Internal server error');
      assert.equal(body.error.details, undefined);
      const raw = JSON.stringify(body);
      assert.ok(!raw.includes('pg_shadow') && !raw.includes('stack'));
    } finally {
      if (prev === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prev;
    }
  });

  it('money.js formats exact decimal strings without float drift and rejects invalid values', () => {
    assert.equal(formatMoney('500'), '500.00');
    assert.equal(formatMoney('500.5'), '500.50');
    assert.equal(formatMoney(19.99), '19.99');
    assert.equal(formatMoney('100000000000.01'), '100000000000.01');
    assert.equal(formatMoney('-0.00'), '0.00');
    assert.deepEqual(toMoneyObject('251.5', 'inr'), { amount: '251.50', currency: 'INR' });

    assert.throws(() => formatMoney(NaN));
    assert.throws(() => formatMoney(Infinity));
    assert.throws(() => formatMoney('abc'));
    assert.throws(() => formatMoney('1.234', 2));
  });

  it('legacy GET /api/health keeps its original unwrapped shape for client/src/api.js', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, 'TempleOS API');
    assert.equal(body.data, undefined, 'legacy route must NOT be wrapped in { data } envelope');
    assert.equal(body.request_id, undefined, 'legacy route must NOT add request_id to JSON body');
  });
});
