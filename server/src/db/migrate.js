import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createPgPool, getMigratorDatabaseUrl } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Fixed 64-bit advisory lock key for TempleOS migrations.
const MIGRATION_LOCK_KEY = 984712031;

/**
 * Returns true when the PostgreSQL URL hostname contains Neon's PgBouncer `-pooler` marker.
 * Session-level advisory locks and `CONCURRENTLY` DDL are unsafe behind transaction poolers.
 */
export function isPoolerConnectionString(connectionString) {
  if (!connectionString || typeof connectionString !== 'string') return false;
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname.toLowerCase().includes('-pooler');
  } catch {
    return false;
  }
}

/**
 * Guards `-- no-transaction` migrations against running over a Neon `-pooler` connection
 * unless explicitly overridden for local/test edge cases.
 */
export function assertDirectConnectionForNoTransaction(
  connectionString,
  {
    filename = '(no-transaction)',
    allowPoolerOverride = process.env.ALLOW_POOLER_NO_TRANSACTION === 'true',
  } = {}
) {
  if (!allowPoolerOverride && isPoolerConnectionString(connectionString)) {
    throw new Error(
      `Migration ${filename} uses "-- no-transaction", which requires a direct (non-pooler) PostgreSQL connection because session-level pg_advisory_lock and CONCURRENTLY DDL are unsafe behind Neon PgBouncer (-pooler). Set DATABASE_MIGRATOR_URL to the direct non-pooler connection string (or set ALLOW_POOLER_NO_TRANSACTION=true only for local/test edge cases).`
    );
  }
}

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function parseMigrationFilename(filename) {
  const match = filename.match(/^(\d{4})_([a-zA-Z0-9_-]+)\.sql$/);
  if (!match) return null;
  return { version: match[1], name: match[2], filename };
}

function loadMigrationFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map(parseMigrationFilename)
    .filter(Boolean)
    .sort((a, b) => a.version.localeCompare(b.version));
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      execution_ms INTEGER NOT NULL DEFAULT 0
    );
  `);
}

/**
 * Idempotent expand-and-contract SQL migration runner.
 * Uses DATABASE_MIGRATOR_URL when set, falling back to DATABASE_URL.
 * Never falls back to PGlite.
 */
export async function runMigrations({
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  connectionString = getMigratorDatabaseUrl(),
  lockTimeoutMs = Number(process.env.MIGRATION_LOCK_TIMEOUT_MS || 5000),
  statementTimeoutMs = Number(process.env.MIGRATION_STATEMENT_TIMEOUT_MS || 30000),
  allowPoolerNoTransaction = process.env.ALLOW_POOLER_NO_TRANSACTION === 'true',
} = {}) {
  if (!connectionString) {
    throw new Error(
      'Migrations require DATABASE_MIGRATOR_URL or DATABASE_URL. Silent PGlite fallback is disabled.'
    );
  }
  if (process.env.USE_PGLITE === 'true' && !process.env.DATABASE_MIGRATOR_URL) {
    throw new Error(
      'Refusing to run SQL migrations with USE_PGLITE=true. Set DATABASE_MIGRATOR_URL or USE_PGLITE=false.'
    );
  }

  const pool = createPgPool(connectionString);
  const client = await pool.connect();
  const applied = [];
  const skipped = [];

  try {
    await client.query(`SELECT set_config('lock_timeout', $1, false)`, [`${lockTimeoutMs}ms`]);
    await client.query(`SELECT set_config('statement_timeout', $1, false)`, [
      `${statementTimeoutMs}ms`,
    ]);
    await ensureMigrationsTable(client);

    const existingRes = await client.query(
      'SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC'
    );
    const existingByVersion = new Map(existingRes.rows.map((r) => [r.version, r]));

    const files = loadMigrationFiles(migrationsDir);
    for (const file of files) {
      const fullPath = path.join(migrationsDir, file.filename);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = sha256(sql);
      const prev = existingByVersion.get(file.version);

      if (prev) {
        if (prev.checksum !== checksum) {
          throw new Error(
            `Migration checksum drift for ${file.filename}: recorded=${prev.checksum} current=${checksum}. Never edit an already-applied migration.`
          );
        }
        skipped.push(file.version);
        continue;
      }

      const noTransaction = /^--\s*no-transaction\b/im.test(sql);
      const started = Date.now();

      if (noTransaction) {
        assertDirectConnectionForNoTransaction(connectionString, {
          filename: file.filename,
          allowPoolerOverride: allowPoolerNoTransaction,
        });
        // Session-level advisory lock for non-transactional DDL on direct (non-pooler) connections.
        await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
        try {
          const recheck = await client.query(
            'SELECT checksum FROM schema_migrations WHERE version = $1',
            [file.version]
          );
          if (recheck.rows[0]) {
            if (recheck.rows[0].checksum !== checksum) {
              throw new Error(`Migration checksum drift for ${file.filename}`);
            }
            skipped.push(file.version);
            continue;
          }
          await client.query(sql);
          const executionMs = Date.now() - started;
          await client.query(
            `INSERT INTO schema_migrations (version, name, checksum, execution_ms)
             VALUES ($1, $2, $3, $4)`,
            [file.version, file.name, checksum, executionMs]
          );
        } catch (err) {
          throw new Error(`Migration ${file.filename} failed: ${err.message}`, { cause: err });
        } finally {
          await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
        }
      } else {
        await client.query('BEGIN');
        try {
          // Use transaction-scoped advisory lock (safe with PgBouncer transaction poolers like Neon -pooler).
          await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
          const recheck = await client.query(
            'SELECT checksum FROM schema_migrations WHERE version = $1',
            [file.version]
          );
          if (recheck.rows[0]) {
            if (recheck.rows[0].checksum !== checksum) {
              throw new Error(`Migration checksum drift for ${file.filename}`);
            }
            await client.query('ROLLBACK');
            skipped.push(file.version);
            continue;
          }
          await client.query(sql);
          const executionMs = Date.now() - started;
          await client.query(
            `INSERT INTO schema_migrations (version, name, checksum, execution_ms)
             VALUES ($1, $2, $3, $4)`,
            [file.version, file.name, checksum, executionMs]
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${file.filename} failed: ${err.message}`, { cause: err });
        }
      }

      applied.push(file.version);
    }

    return {
      applied,
      skipped,
      total: files.length,
      usedMigratorUrl: Boolean(process.env.DATABASE_MIGRATOR_URL),
    };
  } finally {
    client.release();
    await pool.end();
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  runMigrations()
    .then((result) => {
      console.log(
        `[db:migrate] done — applied=${result.applied.length} (${result.applied.join(',') || 'none'}), skipped=${result.skipped.length}, usedMigratorUrl=${result.usedMigratorUrl}`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error('[db:migrate] error:', err.message);
      process.exit(1);
    });
}
