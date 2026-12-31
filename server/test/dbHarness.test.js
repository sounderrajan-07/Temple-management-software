import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildPgPoolConfig, getDb, closeDb } from '../src/db/pool.js';
import { seedDemoOperationalData } from '../src/db/init.js';

describe('Task 1: Real PostgreSQL (Neon) Test Harness & Prod Seed Guard', () => {
  after(async () => {
    await closeDb();
  });

  it('buildPgPoolConfig normalizes sslmode without pg v9 warning and sets cold-wake timeout', () => {
    const cfg = buildPgPoolConfig(
      'postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/neondb?sslmode=require'
    );
    assert.ok(!cfg.connectionString.includes('sslmode=require'), 'sslmode=require should be stripped');
    assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
    assert.ok(cfg.connectionTimeoutMillis >= 15000, 'connectionTimeoutMillis should cover Neon cold-wake');
    assert.ok(cfg.query_timeout >= 15000, 'query_timeout should be configured');
  });

  it('refuses silent PGlite fallback when REQUIRE_POSTGRES=true and USE_PGLITE=true', async () => {
    const prevRequire = process.env.REQUIRE_POSTGRES;
    const prevUsePglite = process.env.USE_PGLITE;
    process.env.REQUIRE_POSTGRES = 'true';
    process.env.USE_PGLITE = 'true';
    try {
      await assert.rejects(
        () => getDb({ requirePostgres: true }),
        /Silent PGlite fallback is disabled|Real PostgreSQL is required/
      );
    } finally {
      if (prevRequire === undefined) delete process.env.REQUIRE_POSTGRES;
      else process.env.REQUIRE_POSTGRES = prevRequire;
      if (prevUsePglite === undefined) delete process.env.USE_PGLITE;
      else process.env.USE_PGLITE = prevUsePglite;
    }
  });

  it('connects to real Neon PostgreSQL (not PGlite) and runs SELECT 1', async () => {
    const prevRequire = process.env.REQUIRE_POSTGRES;
    const prevUsePglite = process.env.USE_PGLITE;
    process.env.REQUIRE_POSTGRES = 'true';
    process.env.USE_PGLITE = 'false';
    try {
      const start = Date.now();
      const db = await getDb({ requirePostgres: true });
      const elapsedMs = Date.now() - start;

      assert.equal(db.mode, 'postgres', 'must connect to real postgres, not pglite');

      const res = await db.query(
        'SELECT 1 AS ok, current_database() AS db_name, version() AS pg_version'
      );
      assert.equal(res.rows[0].ok, 1);
      assert.match(res.rows[0].pg_version, /PostgreSQL/i);
      console.log(
        `[dbHarness] mode=${db.mode} db=${res.rows[0].db_name} connect_ms=${elapsedMs} version="${res.rows[0].pg_version.split(',')[0]}"`
      );
    } finally {
      if (prevRequire === undefined) delete process.env.REQUIRE_POSTGRES;
      else process.env.REQUIRE_POSTGRES = prevRequire;
      if (prevUsePglite === undefined) delete process.env.USE_PGLITE;
      else process.env.USE_PGLITE = prevUsePglite;
    }
  });

  it('seedDemoOperationalData() does NOT run when NODE_ENV=production', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const result = await seedDemoOperationalData();
      assert.deepEqual(result, { skipped: true, reason: 'production' });
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
