import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const { Pool } = pg;

let pgPool = null;
let pgliteInstance = null;
let dbInitPromise = null;
let dbMode = 'postgres';

const DEFAULT_CONNECTION_TIMEOUT_MS = 20000; // Covers Neon cold-wake (~7.5s+)
const DEFAULT_IDLE_TIMEOUT_MS = 30000;
const DEFAULT_QUERY_TIMEOUT_MS = 30000;

export function buildPgPoolConfig(rawUrl) {
  const parsed = new URL(rawUrl);
  const isLocal = /localhost|127\.0\.0\.1/.test(parsed.hostname);
  const sslMode = parsed.searchParams.get('sslmode');

  // Strip sslmode aliases that trigger pg v9 deprecation warnings when configuring ssl explicitly.
  if (sslMode && ['prefer', 'require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    parsed.searchParams.delete('sslmode');
  }

  const connectionTimeoutMillis = Number(
    process.env.PG_CONNECTION_TIMEOUT_MS || DEFAULT_CONNECTION_TIMEOUT_MS
  );
  const idleTimeoutMillis = Number(
    process.env.PG_IDLE_TIMEOUT_MS || DEFAULT_IDLE_TIMEOUT_MS
  );
  const query_timeout = Number(
    process.env.PG_QUERY_TIMEOUT_MS || DEFAULT_QUERY_TIMEOUT_MS
  );
  const max = Number(process.env.PG_POOL_MAX || 10);

  const sslDisabled = sslMode === 'disable' || isLocal;
  const rejectUnauthorized =
    process.env.PG_SSL_REJECT_UNAUTHORIZED === 'false' ? false : true;

  return {
    connectionString: parsed.toString(),
    connectionTimeoutMillis,
    idleTimeoutMillis,
    query_timeout,
    max,
    ...(sslDisabled ? {} : { ssl: { rejectUnauthorized } }),
  };
}

export async function getDb({ requirePostgres = false } = {}) {
  const strictPostgres = requirePostgres || process.env.REQUIRE_POSTGRES === 'true';

  if (pgPool) {
    return { query: (text, params) => pgPool.query(text, params), mode: dbMode };
  }
  if (pgliteInstance) {
    if (strictPostgres) {
      throw new Error(
        'REQUIRE_POSTGRES is set, but active DB connection is PGlite. Refusing fallback.'
      );
    }
    return { query: (text, params) => pgliteInstance.query(text, params), mode: dbMode };
  }
  if (dbInitPromise) {
    const db = await dbInitPromise;
    if (strictPostgres && db.mode !== 'postgres') {
      throw new Error(
        'REQUIRE_POSTGRES is set, but active DB connection is PGlite. Refusing fallback.'
      );
    }
    return db;
  }

  dbInitPromise = (async () => {
    const usePglite = process.env.USE_PGLITE === 'true' || !process.env.DATABASE_URL;

    if (strictPostgres && usePglite) {
      throw new Error(
        'Real PostgreSQL is required (REQUIRE_POSTGRES=true): set DATABASE_URL and ensure USE_PGLITE is not "true". Silent PGlite fallback is disabled.'
      );
    }

    if (!usePglite && process.env.DATABASE_URL) {
      pgPool = new Pool(buildPgPoolConfig(process.env.DATABASE_URL));
      await pgPool.query('SELECT 1');
      dbMode = 'postgres';
      console.log('✅ Connected to external PostgreSQL via DATABASE_URL');
      return { query: (text, params) => pgPool.query(text, params), mode: dbMode };
    }

    if (process.env.VERCEL) {
      throw new Error('DATABASE_URL is required when running on Vercel (PGlite cannot persist in serverless).');
    }

    const { PGlite } = await import('@electric-sql/pglite');
    const dataDir = path.resolve(__dirname, '../../data/pgdata');
    fs.mkdirSync(dataDir, { recursive: true });
    pgliteInstance = new PGlite(dataDir);
    await pgliteInstance.waitReady;
    dbMode = 'pglite';
    console.log(`✅ Connected to local PostgreSQL (PGlite) at ${dataDir}`);
    return { query: (text, params) => pgliteInstance.query(text, params), mode: dbMode };
  })().catch((err) => {
    dbInitPromise = null;
    if (pgPool) {
      pgPool.end().catch(() => {});
      pgPool = null;
    }
    throw err;
  });

  return dbInitPromise;
}

export function createPgPool(rawUrl) {
  if (!rawUrl) {
    throw new Error('PostgreSQL connection URL is required.');
  }
  return new Pool(buildPgPoolConfig(rawUrl));
}

export async function getPgPool({ requirePostgres = false } = {}) {
  await getDb({ requirePostgres });
  if (!pgPool) {
    throw new Error('Active DB connection is not a PostgreSQL Pool.');
  }
  return pgPool;
}

export function getMigratorDatabaseUrl() {
  return process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL || '';
}

export async function closeDb() {
  dbInitPromise = null;
  if (pgPool) {
    const poolToClose = pgPool;
    pgPool = null;
    await poolToClose.end();
  }
  if (pgliteInstance) {
    const instanceToClose = pgliteInstance;
    pgliteInstance = null;
    await instanceToClose.close();
  }
}

export async function query(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}

export async function execSql(sqlText) {
  const db = await getDb();
  if (pgliteInstance) {
    return pgliteInstance.exec(sqlText);
  }
  return pgPool.query(sqlText);
}
