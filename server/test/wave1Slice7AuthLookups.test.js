import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Wave 1 — Slice 7: Migration 0009 Narrow SECURITY DEFINER Auth/Public Lookups under NOBYPASSRLS', () => {
  let pool;
  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s7_rls_${nonce}`;
  const testEmail = `s7_login_${nonce}@example.test`;
  const testTokenHash = crypto.createHash('sha256').update(`s7_rt_${nonce}`).digest('hex');
  const createdUserIds = [];
  const createdRtIds = [];
  let temple1;

  before(async () => {
    const mig1 = await runMigrations();
    const mig2 = await runMigrations();
    assert.equal(mig2.applied.length, 0, 'second migration run must apply zero migrations');
    assert.ok(mig2.skipped.includes('0009'), 'migration 0009 must be skipped on second run');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(
      `[wave1-slice7] mode=${db.mode} mig1.applied=${JSON.stringify(mig1.applied)} mig2.skipped=${JSON.stringify(mig2.skipped)}`
    );

    const tRes = await pool.query(`SELECT id, slug FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0];

    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'S7 Test User', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'temple_admin', TRUE)
       RETURNING id`,
      [temple1.id, testEmail]
    );
    createdUserIds.push(uRes.rows[0].id);

    const rtRes = await pool.query(
      `INSERT INTO refresh_tokens (token_hash, user_id, jti, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '1 day') RETURNING id`,
      [testTokenHash, uRes.rows[0].id, crypto.randomUUID()]
    );
    createdRtIds.push(rtRes.rows[0].id);

    // Create temporary NOLOGIN NOBYPASSRLS role with least-privilege grants mirroring roles.sql
    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO ${rlsRole}`);
  });

  after(async () => {
    if (pool) {
      if (createdRtIds.length > 0) {
        await pool.query(`DELETE FROM refresh_tokens WHERE id = ANY($1::int[])`, [createdRtIds]).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      }
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_refresh_token(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.auth_lookup_temple_status(INT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});

      const rem = await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM refresh_tokens WHERE id = ANY($1::int[])) AS rt_rem,
           (SELECT COUNT(*)::int FROM users WHERE id = ANY($2::int[])) AS users_rem,
           (SELECT COUNT(*)::int FROM pg_roles WHERE rolname = $3) AS role_rem`,
        [createdRtIds, createdUserIds, rlsRole]
      );
      assert.deepEqual(rem.rows[0], { rt_rem: 0, users_rem: 0, role_rem: 0 });
      console.log(`[wave1-slice7] cleanup=${JSON.stringify(rem.rows[0])}`);
    }
    await closeDb();
  });

  it('0009 functions are SECURITY DEFINER with pinned search_path and revoked from PUBLIC', async () => {
    const names = [
      'auth_lookup_user_by_email',
      'auth_lookup_refresh_token',
      'auth_lookup_temple_status',
      'public_lookup_temple_by_slug',
    ];
    const res = await pool.query(
      `SELECT p.proname, p.prosecdef, p.proconfig,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])
       ORDER BY p.proname`,
      [names]
    );
    assert.equal(res.rows.length, 4);
    for (const r of res.rows) {
      assert.equal(r.prosecdef, true, `${r.proname} must be SECURITY DEFINER`);
      assert.ok(
        Array.isArray(r.proconfig) && r.proconfig.includes('search_path=public, pg_temp'),
        `${r.proname} must pin search_path=public, pg_temp, got ${JSON.stringify(r.proconfig)}`
      );
      assert.equal(r.public_exec, false, `${r.proname} must NOT be executable by PUBLIC`);
    }
  });

  it('under NOBYPASSRLS role: exact-match lookups work, wildcards/empty fail closed, direct FORCE RLS SELECT returns 0 rows, and audit_logs UPDATE/DELETE/TRUNCATE are denied', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE ${rlsRole}`);

      // 1. Direct unscoped SELECT on FORCE RLS tables returns 0 rows
      const tDirect = await client.query(`SELECT COUNT(*)::int AS c FROM temples`);
      const bDirect = await client.query(`SELECT COUNT(*)::int AS c FROM bookings`);
      assert.equal(tDirect.rows[0].c, 0);
      assert.equal(bDirect.rows[0].c, 0);

      // 2. auth_lookup_user_by_email: exact match succeeds (case-insensitive), wildcard/empty returns 0
      const uHit = await client.query(`SELECT id, email, role FROM public.auth_lookup_user_by_email($1)`, [testEmail.toUpperCase()]);
      assert.equal(uHit.rows.length, 1);
      assert.equal(uHit.rows[0].email, testEmail);
      assert.equal((await client.query(`SELECT * FROM public.auth_lookup_user_by_email('%')`)).rows.length, 0);
      assert.equal((await client.query(`SELECT * FROM public.auth_lookup_user_by_email('   ')`)).rows.length, 0);

      // 3. auth_lookup_refresh_token: exact hash succeeds, empty/wrong returns 0
      const rtHit = await client.query(`SELECT user_id, email FROM public.auth_lookup_refresh_token($1)`, [testTokenHash]);
      assert.equal(rtHit.rows.length, 1);
      assert.equal(rtHit.rows[0].email, testEmail);
      assert.equal((await client.query(`SELECT * FROM public.auth_lookup_refresh_token('nope')`)).rows.length, 0);

      // 4. auth_lookup_temple_status: exact id succeeds, invalid returns 0
      const tsHit = await client.query(`SELECT id, status FROM public.auth_lookup_temple_status($1)`, [temple1.id]);
      assert.equal(tsHit.rows.length, 1);
      assert.equal(tsHit.rows[0].id, temple1.id);
      assert.equal((await client.query(`SELECT * FROM public.auth_lookup_temple_status(0)`)).rows.length, 0);

      // 5. public_lookup_temple_by_slug: exact slug returns safe metadata only (no payment_settings/secrets)
      const slugHit = await client.query(`SELECT * FROM public.public_lookup_temple_by_slug($1)`, [temple1.slug]);
      assert.equal(slugHit.rows.length, 1);
      assert.equal('payment_settings' in slugHit.rows[0], false);
      assert.equal('temple_settings' in slugHit.rows[0], false);
      assert.equal('documents' in slugHit.rows[0], false);
      assert.equal((await client.query(`SELECT * FROM public.public_lookup_temple_by_slug('%')`)).rows.length, 0);

      // 6. Least-privilege denies UPDATE/DELETE/TRUNCATE on audit_logs (42501 permission denied)
      await client.query('SAVEPOINT sp_upd');
      await assert.rejects(
        () => client.query(`UPDATE public.audit_logs SET action = 'tamper' WHERE FALSE`),
        (err) => err.code === '42501'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_upd');

      await client.query('SAVEPOINT sp_del');
      await assert.rejects(
        () => client.query(`DELETE FROM public.audit_logs WHERE FALSE`),
        (err) => err.code === '42501'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_del');

      await client.query('SAVEPOINT sp_trunc');
      await assert.rejects(
        () => client.query(`TRUNCATE TABLE public.audit_logs`),
        (err) => err.code === '42501'
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_trunc');

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
});
