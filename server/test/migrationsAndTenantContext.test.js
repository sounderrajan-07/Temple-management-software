import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';

describe('Task 11a: Migration Runner, Organizations Expand & SET LOCAL Helper', () => {
  after(async () => {
    await closeDb();
  });

  it('runs migrations idempotently twice and tracks version/checksum in schema_migrations', async () => {
    const first = await runMigrations();
    const second = await runMigrations();

    assert.ok(second.applied.length === 0, 'second migration run must apply zero migrations');
    assert.ok(second.skipped.includes('0001'), 'migration 0001 must be skipped on second run');
    console.log(
      `[task11a] first.applied=${JSON.stringify(first.applied)} second.skipped=${JSON.stringify(second.skipped)} usedMigratorUrl=${first.usedMigratorUrl}`
    );

    const pool = await getPgPool({ requirePostgres: true });
    const migRes = await pool.query(
      `SELECT version, name, checksum FROM schema_migrations WHERE version = '0001'`
    );
    assert.equal(migRes.rows.length, 1);
    assert.equal(migRes.rows[0].name, 'organizations_and_temple_org_fk');
    assert.match(migRes.rows[0].checksum, /^[a-f0-9]{64}$/);
  });

  it('creates organizations table and backfills existing temples without losing data', async () => {
    const pool = await getPgPool({ requirePostgres: true });
    const stats = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM organizations) AS org_count,
        (SELECT COUNT(*)::int FROM temples) AS temple_count,
        (SELECT COUNT(*)::int FROM temples WHERE organization_id IS NULL) AS null_org_count
    `);
    const row = stats.rows[0];
    assert.ok(row.org_count >= 1, 'at least one organization should exist');
    assert.ok(row.temple_count >= 1, 'existing temples should be preserved');
    assert.equal(row.null_org_count, 0, 'all existing temples should be linked to an organization');

    // Confirm integer PK on temples.id is preserved for /super/temples/:id compatibility.
    const pkRes = await pool.query(`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'temples' AND column_name = 'id'
    `);
    assert.equal(pkRes.rows[0].data_type, 'integer');
    console.log(`[task11a] mode=postgres org_count=${row.org_count} temple_count=${row.temple_count} null_org_count=${row.null_org_count}`);
  });

  it('withTenantContext sets transaction-local vars and resets cleanly after COMMIT', async () => {
    const pool = await getPgPool({ requirePostgres: true });

    const inside = await withTenantContext(
      pool,
      {
        roleScope: 'tenant',
        orgId: 'org_test_1',
        templeId: 'tmp_test_42',
        userId: 'usr_test_99',
        supportGrantMode: true,
      },
      async (client) => {
        const res = await client.query(`
          SELECT
            current_setting('app.role_scope', true) AS role_scope,
            current_setting('app.current_org_id', true) AS org_id,
            current_setting('app.current_temple_id', true) AS temple_id,
            current_setting('app.current_user_id', true) AS user_id,
            current_setting('app.support_grant_mode', true) AS support_grant_mode
        `);
        return res.rows[0];
      }
    );

    assert.deepEqual(inside, {
      role_scope: 'tenant',
      org_id: 'org_test_1',
      temple_id: 'tmp_test_42',
      user_id: 'usr_test_99',
      support_grant_mode: 'true',
    });

    // Verify no bleed to the next pooled query after COMMIT.
    const afterRes = await pool.query(`
      SELECT
        current_setting('app.role_scope', true) AS role_scope,
        current_setting('app.current_org_id', true) AS org_id,
        current_setting('app.current_temple_id', true) AS temple_id,
        current_setting('app.current_user_id', true) AS user_id,
        current_setting('app.support_grant_mode', true) AS support_grant_mode
    `);
    for (const [k, v] of Object.entries(afterRes.rows[0])) {
      assert.ok(v === null || v === '', `Expected ${k} to reset after COMMIT, got "${v}"`);
    }
  });

  it('withTenantContext resets cleanly after ROLLBACK and handles special characters safely', async () => {
    const pool = await getPgPool({ requirePostgres: true });
    const nasty = "tmp_1'; DROP TABLE users; --";

    await assert.rejects(
      () =>
        withTenantContext(
          pool,
          { roleScope: 'tenant', orgId: 'org_x', templeId: nasty, userId: 'usr_x' },
          async (client) => {
            const res = await client.query(
              `SELECT current_setting('app.current_temple_id', true) AS temple_id`
            );
            assert.equal(res.rows[0].temple_id, nasty);
            throw new Error('intentional rollback');
          }
        ),
      /intentional rollback/
    );

    const afterRes = await pool.query(`
      SELECT
        current_setting('app.current_temple_id', true) AS temple_id,
        current_setting('app.role_scope', true) AS role_scope
    `);
    for (const [k, v] of Object.entries(afterRes.rows[0])) {
      assert.ok(v === null || v === '', `Expected ${k} to reset after ROLLBACK, got "${v}"`);
    }
  });

  it('withTenantContext rejects invalid roleScope values', async () => {
    const pool = await getPgPool({ requirePostgres: true });
    await assert.rejects(
      () => withTenantContext(pool, { roleScope: 'super_root' }, async () => {}),
      /Invalid app\.role_scope/
    );
  });
});
