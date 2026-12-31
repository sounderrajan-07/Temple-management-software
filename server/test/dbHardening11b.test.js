import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';

describe('Task 11b: NUMERIC(14,2)/(14,4), Non-BYPASSRLS FORCE RLS, Immutability & Dual-Control', () => {
  let pool;
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `rls_verify_${nonce}`;
  let temple1;
  let temple2;
  let org1;

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'migrations must be idempotent');
    assert.ok(mig2.skipped.includes('0007'), 'migration 0007 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[task11b] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id, organization_id FROM temples ORDER BY id ASC LIMIT 2`);
    temple1 = tRes.rows[0].id;
    org1 = tRes.rows[0].organization_id;
    temple2 = tRes.rows[1].id;

    // Create temporary NOLOGIN NOBYPASSRLS role to verify true RLS enforcement (not neondb_owner!)
    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    // PG 16+/18 requires explicit membership grant so neondb_owner can execute SET LOCAL ROLE.
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
  });

  after(async () => {
    if (pool) {
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
    }
    await closeDb();
  });

  it('widened monetary columns are numeric(14,2) and inventory quantities are numeric(14,4)', async () => {
    const res = await pool.query(`
      SELECT table_name, column_name, numeric_precision, numeric_scale
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (
          (table_name = 'bookings' AND column_name = 'amount')
          OR (table_name = 'donations' AND column_name = 'amount')
          OR (table_name = 'ledger_entries' AND column_name = 'amount')
          OR (table_name = 'platform_invoices' AND column_name IN ('amount', 'gst_pct'))
          OR (table_name = 'inventory_items' AND column_name = 'quantity')
          OR (table_name = 'inventory_movements' AND column_name = 'quantity')
        )
    `);
    const map = Object.fromEntries(
      res.rows.map((r) => [`${r.table_name}.${r.column_name}`, `${r.numeric_precision},${r.numeric_scale}`])
    );
    assert.equal(map['bookings.amount'], '14,2');
    assert.equal(map['donations.amount'], '14,2');
    assert.equal(map['ledger_entries.amount'], '14,2');
    assert.equal(map['platform_invoices.amount'], '14,2');
    assert.equal(map['platform_invoices.gst_pct'], '5,2');
    assert.equal(map['inventory_items.quantity'], '14,4');
    assert.equal(map['inventory_movements.quantity'], '14,4');
  });

  it('FORCE RLS fails closed under non-BYPASSRLS role: unset context returns 0 rows, tenant isolation holds, support_grant_mode blocks finance writes', async () => {
    // 1. Unset context -> 0 rows on temples, bookings, donations, ledger_entries
    const unsetClient = await pool.connect();
    try {
      await unsetClient.query('BEGIN');
      await unsetClient.query(`SET LOCAL ROLE ${rlsRole}`);
      const r1 = await unsetClient.query(`SELECT COUNT(*)::int AS c FROM temples`);
      const r2 = await unsetClient.query(`SELECT COUNT(*)::int AS c FROM bookings`);
      const r3 = await unsetClient.query(`SELECT COUNT(*)::int AS c FROM donations`);
      const r4 = await unsetClient.query(`SELECT COUNT(*)::int AS c FROM ledger_entries`);
      assert.equal(r1.rows[0].c, 0);
      assert.equal(r2.rows[0].c, 0);
      assert.equal(r3.rows[0].c, 0);
      assert.equal(r4.rows[0].c, 0);
      await unsetClient.query('ROLLBACK');
    } catch (err) {
      await unsetClient.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      unsetClient.release();
    }

    // 2. Temple 1 context sees ONLY Temple 1, cannot see Temple 2, cannot insert into Temple 2
    await withTenantContext(
      pool,
      { roleScope: 'tenant', orgId: org1, templeId: temple1, userId: 1, supportGrantMode: false },
      async (client) => {
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        const t = await client.query(`SELECT id FROM temples`);
        assert.deepEqual(t.rows.map((r) => r.id), [temple1]);

        // Cross-tenant INSERT must fail RLS WITH CHECK (42501)
        await client.query('SAVEPOINT sp_cross_ins');
        await assert.rejects(
          () =>
            client.query(
              `INSERT INTO donations (temple_id, receipt_no, donor_name, amount, payment_method)
               VALUES ($1, $2, 'Evil', 100.00, 'UPI')`,
              [temple2, `RLS-X-${nonce.slice(-8)}`]
            ),
          (err) => err.code === '42501'
        );
        await client.query('ROLLBACK TO SAVEPOINT sp_cross_ins');

        // role_permissions read allows system defaults + own temple overrides
        const rp = await client.query(
          `SELECT COUNT(*)::int AS c FROM role_permissions WHERE organization_id IS NULL AND temple_id IS NULL`
        );
        assert.ok(rp.rows[0].c > 0);
      }
    );

    // 3. support_grant_mode = true blocks financial INSERT at DB layer (42501)
    await withTenantContext(
      pool,
      { roleScope: 'tenant', orgId: org1, templeId: temple1, userId: 1, supportGrantMode: true },
      async (client) => {
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        await assert.rejects(
          () =>
            client.query(
              `INSERT INTO donations (temple_id, receipt_no, donor_name, amount, payment_method)
               VALUES ($1, $2, 'Locked', 50.00, 'UPI')`,
              [temple1, `RLS-FL-${nonce.slice(-8)}`]
            ),
          (err) => err.code === '42501'
        );
      }
    );
  });

  it('immutability triggers block UPDATE and DELETE on audit_logs and inventory_movements (rolled back)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const aIns = await client.query(
        `INSERT INTO audit_logs (action, entity_type, temple_id) VALUES ('test.immutable', 'test', $1) RETURNING id`,
        [temple1]
      );
      const auditId = aIns.rows[0].id;

      await client.query('SAVEPOINT sp1');
      await assert.rejects(
        () => client.query(`UPDATE audit_logs SET action = 'tampered' WHERE id = $1`, [auditId]),
        (err) => err.code === '55000'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp1');

      await client.query('SAVEPOINT sp2');
      await assert.rejects(
        () => client.query(`DELETE FROM audit_logs WHERE id = $1`, [auditId]),
        (err) => err.code === '55000'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp2');

      const iIns = await client.query(
        `INSERT INTO inventory_items (temple_id, name, category, quantity, unit)
         VALUES ($1, $2, 'Test', 1, 'kg') RETURNING id`,
        [temple1, `T11b Item ${nonce}`]
      );
      const mIns = await client.query(
        `INSERT INTO inventory_movements (temple_id, item_id, movement_type, quantity)
         VALUES ($1, $2, 'in', 1.2500) RETURNING id`,
        [temple1, iIns.rows[0].id]
      );
      await client.query('SAVEPOINT sp3');
      await assert.rejects(
        () => client.query(`DELETE FROM inventory_movements WHERE id = $1`, [mIns.rows[0].id]),
        (err) => err.code === '55000'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp3');

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  it('dual-control CHECK constraints reject equal maker/checker on ledger_entries and equal actors on support_grants', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      await client.query('SAVEPOINT sp_le');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO ledger_entries (
               temple_id, entry_date, entry_type, category, description, amount, created_by_email, approved_by_email
             ) VALUES ($1, CURRENT_DATE, 'expense', 'Test', 'Self-approve', 100.00, 'same@temple.test', 'SAME@temple.test')`,
            [temple1]
          ),
        (err) => err.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_le');

      const uRes = await client.query(`SELECT id FROM users LIMIT 1`);
      const uid = uRes.rows[0].id;
      await client.query('SAVEPOINT sp_sg');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO support_grants (temple_id, approved_by, assigned_exec_id, reason, expires_at)
             VALUES ($1, $2, $2, 'self grant', NOW() + INTERVAL '1 hour')`,
            [temple1, uid]
          ),
        (err) => err.code === '23514'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_sg');

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
});
