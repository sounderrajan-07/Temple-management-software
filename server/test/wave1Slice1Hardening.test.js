import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { getDb, getPgPool, getMigratorDatabaseUrl, closeDb } from '../src/db/pool.js';
import {
  runMigrations,
  isPoolerConnectionString,
  assertDirectConnectionForNoTransaction,
} from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import adminSettingsRouter, { escapeCsvCell } from '../src/routes/adminSettings.js';

/** Minimal RFC 4180 CSV parser (handles quoted fields, escaped quotes, embedded newlines). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

describe('Wave 1 — Slice 1: CSV Formula-Injection Neutralization & -- no-transaction Pooler Guard', () => {
  let server;
  let baseUrl;
  let pool;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const actorEmail = `wave1_s1_${nonce}@example.test`;
  const createdDevoteeIds = [];
  let temple1;
  let adminToken;
  let accountantToken;

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'second migration run must be idempotent');
    assert.ok(mig2.skipped.includes('0007'), 'migration 0007 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[wave1-slice1] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id FROM temples ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0].id;

    // Use id: null so audit_logs FK allows cleanup of mutable rows without colliding with trg_audit_logs_immutable.
    adminToken = signToken(
      { id: null, email: actorEmail, role: 'temple_admin', temple_id: temple1, full_name: 'Wave1 S1 Admin' },
      {},
      '30m'
    );
    accountantToken = signToken(
      { id: null, email: `acc_${actorEmail}`, role: 'accountant', temple_id: temple1, full_name: 'Wave1 S1 Accountant' },
      {},
      '30m'
    );

    const samples = [
      {
        full_name: `=CMD|' /C calc'!A0 [${nonce}]`,
        phone: `+1+1`,
        email: `@SUM(A1)`,
        gotra: `-1+1`,
        nakshatra: `\t=1+1`,
      },
      {
        full_name: `\r=HYPERLINK("http://x","click") [${nonce}]`,
        phone: `  =2+2`,
        email: `quote "name", line1\nline2`,
        gotra: `-12.50`,
        nakshatra: `Rohini`,
      },
    ];

    for (const s of samples) {
      const ins = await pool.query(
        `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, preferred_language)
         VALUES ($1, $2, $3, $4, $5, $6, 'en') RETURNING id`,
        [temple1, s.full_name, s.phone, s.email, s.gotra, s.nakshatra]
      );
      createdDevoteeIds.push(ins.rows[0].id);
    }

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api', adminSettingsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool && createdDevoteeIds.length > 0) {
      await pool.query(`DELETE FROM devotees WHERE id = ANY($1::int[])`, [createdDevoteeIds]);
      const rem = await pool.query(
        `SELECT COUNT(*)::int AS c FROM devotees WHERE id = ANY($1::int[])`,
        [createdDevoteeIds]
      );
      assert.equal(rem.rows[0].c, 0, 'all temp devotee rows must be deleted');
      console.log(`[wave1-slice1] cleanup: devotees_remaining=${rem.rows[0].c}`);
    }
    await closeDb();
  });

  it('escapeCsvCell neutralizes formula triggers, quotes RFC 4180 chars, and preserves plain numerics', () => {
    assert.equal(escapeCsvCell('=CMD|calc'), `"'=CMD|calc"`);
    assert.equal(escapeCsvCell('+1+1'), `"'+1+1"`);
    assert.equal(escapeCsvCell('-1+1'), `"'-1+1"`);
    assert.equal(escapeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
    assert.equal(escapeCsvCell('\t=1+1'), `"'\t=1+1"`);
    assert.equal(escapeCsvCell('\r=1+1'), `"'\r=1+1"`);
    assert.equal(escapeCsvCell('  =SUM(A1)'), `"'  =SUM(A1)"`);
    assert.equal(escapeCsvCell('a, "b"\nc'), '"a, ""b""\nc"');
    assert.equal(escapeCsvCell(-12.5), '"-12.5"');
    assert.equal(escapeCsvCell('-12.50'), '"-12.50"');
    assert.equal(escapeCsvCell('100.00'), '"100.00"');
    assert.equal(escapeCsvCell(null), '""');
    assert.equal(escapeCsvCell(undefined), '""');
  });

  it('GET /api/admin/settings/export/devotees neutralizes CSV payloads, preserves headers/status, and writes data.exported audit log', async () => {
    const res = await fetch(`${baseUrl}/api/admin/settings/export/devotees`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="templeos-devotees.csv"');

    const text = await res.text();
    const rows = parseCsv(text);
    const headers = rows[0];
    assert.deepEqual(headers, [
      'id',
      'full_name',
      'phone',
      'email',
      'gotra',
      'nakshatra',
      'preferred_language',
    ]);

    const byId = new Map(rows.slice(1).map((r) => [Number(r[0]), Object.fromEntries(headers.map((h, i) => [h, r[i]]))]));

    const row1 = byId.get(createdDevoteeIds[0]);
    assert.ok(row1, 'first temp devotee must be present in CSV');
    assert.equal(row1.full_name, `'=CMD|' /C calc'!A0 [${nonce}]`);
    assert.equal(row1.phone, `'+1+1`);
    assert.equal(row1.email, `'@SUM(A1)`);
    assert.equal(row1.gotra, `'-1+1`);
    assert.equal(row1.nakshatra, `'\t=1+1`);

    const row2 = byId.get(createdDevoteeIds[1]);
    assert.ok(row2, 'second temp devotee must be present in CSV');
    assert.equal(row2.full_name, `'\r=HYPERLINK("http://x","click") [${nonce}]`);
    assert.equal(row2.phone, `'  =2+2`);
    assert.equal(row2.email, `quote "name", line1\nline2`);
    assert.equal(row2.gotra, `-12.50`);
    assert.equal(row2.nakshatra, `Rohini`);

    const auditRes = await pool.query(
      `SELECT action, entity_type, entity_id, temple_id, new_value
       FROM audit_logs
       WHERE actor_email = $1 AND action = 'data.exported'
       ORDER BY id DESC LIMIT 1`,
      [actorEmail]
    );
    assert.equal(auditRes.rows.length, 1);
    assert.equal(auditRes.rows[0].entity_type, 'devotees');
    assert.equal(auditRes.rows[0].temple_id, temple1);
    assert.equal(auditRes.rows[0].new_value.format, 'csv');
    assert.ok(auditRes.rows[0].new_value.row_count >= 2);
    console.log(`[wave1-slice1] audit_log_verified action=data.exported entity=devotees (note: audit_logs is immutable per migration 0007 trg_audit_logs_immutable)`);
  });

  it('rejects unknown :entity values and keeps accountant export permission intact', async () => {
    const unknownRes = await fetch(`${baseUrl}/api/admin/settings/export/secrets`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(unknownRes.status, 400);
    const unknownJson = await unknownRes.json();
    assert.deepEqual(unknownJson, { error: 'Unsupported export entity' });

    // Confirm accountant hybrid cut still allows domain-permitted export on unknown-free route
    const accRes = await fetch(`${baseUrl}/api/admin/settings/export/devotees`, {
      headers: { authorization: `Bearer ${accountantToken}` },
    });
    assert.equal(accRes.status, 200);
    assert.equal(accRes.headers.get('content-type'), 'text/csv; charset=utf-8');
    await accRes.text();
  });

  it('migrate.js detects -pooler URLs and rejects -- no-transaction migrations on pooler connections', async () => {
    const poolerUrl = 'postgresql://user:pass@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';
    const directUrl = 'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require';

    assert.equal(isPoolerConnectionString(poolerUrl), true);
    assert.equal(isPoolerConnectionString(directUrl), false);
    assert.equal(isPoolerConnectionString(''), false);

    assert.throws(
      () => assertDirectConnectionForNoTransaction(poolerUrl, { filename: '9999_idx.sql', allowPoolerOverride: false }),
      /DATABASE_MIGRATOR_URL.*non-pooler/is
    );
    assert.doesNotThrow(() =>
      assertDirectConnectionForNoTransaction(directUrl, { filename: '9999_idx.sql', allowPoolerOverride: false })
    );
    assert.doesNotThrow(() =>
      assertDirectConnectionForNoTransaction(poolerUrl, { filename: '9999_idx.sql', allowPoolerOverride: true })
    );

    // Real Neon integration test using active -pooler connection string + temp migration dir
    const activeUrl = getMigratorDatabaseUrl();
    assert.equal(isPoolerConnectionString(activeUrl), true, 'expected active Neon DATABASE_URL to be a -pooler URL');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'templeos-wave1-s1-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, '9999_test_no_transaction.sql'),
        '-- no-transaction\nSELECT 1;\n',
        'utf8'
      );
      await assert.rejects(
        () =>
          runMigrations({
            migrationsDir: tmpDir,
            connectionString: activeUrl,
            allowPoolerNoTransaction: false,
          }),
        /9999_test_no_transaction\.sql.*-- no-transaction.*DATABASE_MIGRATOR_URL/is
      );

      const checkRes = await pool.query(
        `SELECT COUNT(*)::int AS c FROM schema_migrations WHERE version = '9999'`
      );
      assert.equal(checkRes.rows[0].c, 0, 'blocked -- no-transaction migration must not be recorded');
      console.log(`[wave1-slice1] pooler_guard_verified migration_9999_recorded=${checkRes.rows[0].c}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
