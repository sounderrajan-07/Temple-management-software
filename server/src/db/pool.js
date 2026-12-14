import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { Pool } = pg;

let pgPool = null;
let pgliteInstance = null;
let dbMode = 'postgres';

export async function getDb() {
  if (pgPool) return { query: (text, params) => pgPool.query(text, params), mode: dbMode };
  if (pgliteInstance) return { query: (text, params) => pgliteInstance.query(text, params), mode: dbMode };

  const usePglite = process.env.USE_PGLITE === 'true' || !process.env.DATABASE_URL;

  if (!usePglite && process.env.DATABASE_URL) {
    pgPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pgPool.query('SELECT 1');
    dbMode = 'postgres';
    console.log('✅ Connected to external PostgreSQL via DATABASE_URL');
    return { query: (text, params) => pgPool.query(text, params), mode: dbMode };
  }

  const dataDir = path.resolve(__dirname, '../../data/pgdata');
  fs.mkdirSync(dataDir, { recursive: true });
  pgliteInstance = new PGlite(dataDir);
  await pgliteInstance.waitReady;
  dbMode = 'pglite';
  console.log(`✅ Connected to local PostgreSQL (PGlite) at ${dataDir}`);
  return { query: (text, params) => pgliteInstance.query(text, params), mode: dbMode };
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
