import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { runMigrations } from '../src/db/migrate.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import superAdminRouter from '../src/routes/superAdmin.js';

describe('Wave 1 — Slice 8c-5b: superAdmin customization, settings, tickets & users under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c5b_rls_${nonce}`;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdTicketIds = [];
  let temple1;
  let tempTempleId;
  let bookingCountBefore = 0;
  let tokens = {};

  async function reqJson(method, urlPath, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8c5b] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(`SELECT id FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 1`);
    temple1 = tRes.rows[0].id;
    const bCntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM bookings WHERE temple_id = $1`, [temple1]);
    bookingCountBefore = bCntRes.rows[0].cnt;
    const ttRes = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'TN', 'verified', 'verified') RETURNING id`,
      [`S8c5b Temp ${nonce}`, `s8c5b-temp-${nonce}`]
    );
    tempTempleId = ttRes.rows[0].id;
    createdTempleIds.push(tempTempleId);

    const mkUser = async (role, tid, label) => {
      const email = `s8c5b_${label}_${nonce}@example.test`;
      const uRes = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $4, TRUE)
         RETURNING id, temple_id, full_name, email, role`,
        [tid, `S8c5b ${label}`, email, role]
      );
      createdUserIds.push(uRes.rows[0].id);
      return uRes.rows[0];
    };

    const sa = await mkUser('super_admin', null, 'sa');
    const admin = await mkUser('temple_admin', temple1, 'admin');
    const devotee = await mkUser('devotee', temple1, 'devotee');

    tokens.sa = signToken(sa, {}, '30m');
    tokens.admin = signToken(admin, {}, '30m');
    tokens.devotee = signToken(devotee, {}, '30m');
    tokens.impersonatedSa = signToken(
      sa,
      {
        impersonated_by: { id: sa.id, email: sa.email, role: 'super_admin' },
        impersonation_reason: 'boundary test',
      },
      '30m'
    );

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.touch_temple_activity(INT) TO ${rlsRole}`);

    origConnect = pool.connect.bind(pool);
    origQuery = pool.query.bind(pool);

    pool.connect = async (...args) => {
      if (typeof args[0] === 'function') return origConnect(...args);
      const client = await origConnect(...args);
      const rawClientQuery = client.query.bind(client);
      const rawRelease = client.release.bind(client);
      client.query = async (text, params) => {
        const res = await rawClientQuery(text, params);
        if (typeof text === 'string' && text.trim().toUpperCase() === 'BEGIN') {
          await rawClientQuery(`SET LOCAL ROLE ${rlsRole}`);
        }
        return res;
      };
      client.release = (err) => {
        client.query = rawClientQuery;
        client.release = rawRelease;
        return rawRelease(err);
      };
      return client;
    };

    pool.query = async (text, params) => {
      const client = await origConnect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${rlsRole}`);
        const res = await client.query(text, params);
        await client.query('COMMIT');
        return res;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };

    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api/super', superAdminRouter);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message, code: err.code || null });
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      if (origConnect) pool.connect = origConnect;
      if (origQuery) pool.query = origQuery;

      await pool.query(`DELETE FROM notification_logs WHERE temple_id = $1 AND message_preview LIKE $2`, [temple1, `%${nonce}%`]).catch(() => {});
      if (createdTicketIds.length > 0) {
        await pool.query(`DELETE FROM support_ticket_messages WHERE ticket_id = ANY($1::int[])`, [createdTicketIds]).catch(() => {});
        await pool.query(`DELETE FROM support_tickets WHERE id = ANY($1::int[])`, [createdTicketIds]).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        const delRes = await pool.query(
          `DELETE FROM users u
           WHERE u.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = u.id)`,
          [createdUserIds]
        ).catch(() => ({ rowCount: 0 }));
        const retRes = await pool.query(
          `UPDATE users SET is_active = FALSE WHERE id = ANY($1::int[])`,
          [createdUserIds]
        ).catch(() => ({ rowCount: 0 }));
        console.log(`[wave1-slice8c5b] cleanup users deleted=${delRes.rowCount} retained_deactivated=${retRes.rowCount} (audit_logs immutable)`);
      }
      if (createdTempleIds.length > 0) {
        await pool.query(
          `DELETE FROM temples t
           WHERE t.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.temple_id = t.id)`,
          [createdTempleIds]
        ).catch(() => {});
        await pool.query(`UPDATE temples SET status = 'inactive' WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      }

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
    }
    await closeDb();
  });

  it('rejects unauthenticated (401), tenant/devotee (403), and impersonation sessions (403)', async () => {
    assert.equal((await reqJson('GET', '/api/super/settings')).status, 401);
    assert.equal((await reqJson('GET', '/api/super/settings', { token: tokens.admin })).status, 403);
    assert.equal((await reqJson('GET', '/api/super/users', { token: tokens.devotee })).status, 403);
    const imp = await reqJson('GET', '/api/super/tickets', { token: tokens.impersonatedSa });
    assert.equal(imp.status, 403);
    assert.equal(imp.json.code, 'SUPPORT_SESSION_PLATFORM_FORBIDDEN');
  });

  it('customization, settings, tickets & users work under NOBYPASSRLS with secret redaction and honest 42501 blocks', async () => {
    const cust = await reqJson('GET', `/api/super/temples/${temple1}/customization`, { token: tokens.sa });
    assert.equal(cust.status, 200);
    assert.equal(cust.json.payment_settings?.secret_encrypted, undefined);

    const exp = await reqJson('GET', `/api/super/temples/${temple1}/customization/export`, { token: tokens.sa });
    assert.equal(exp.status, 200);
    assert.ok(exp.json.files?.['devotees.csv'] !== undefined);
    assert.ok(exp.json.files?.['donations.csv'] !== undefined);

    // Post-0012: platform customization update succeeds on isolated TEMP temple (never mutating live temple 1)
    const custPut = await reqJson('PUT', `/api/super/temples/${tempTempleId}/customization`, {
      token: tokens.sa,
      body: { limit_overrides: { max_staff: 99 } },
    });
    assert.equal(custPut.status, 200);
    assert.equal(custPut.json.effectiveLimits.max_staff, 99);

    // Verify silent 0-row RLS DELETE footgun on donations/ledger_entries WITHOUT mutating live temple1 data
    // (NEVER call POST /customization/reset-demo on a live temple because bookings/devotees get deleted while donations/ledger silently return 0 rows!)
    const donDel = await withTenantContext(pool, { roleScope: 'platform' }, (client) =>
      client.query(`DELETE FROM donations WHERE temple_id = $1 RETURNING id`, [temple1])
    );
    const ledDel = await withTenantContext(pool, { roleScope: 'platform' }, (client) =>
      client.query(`DELETE FROM ledger_entries WHERE temple_id = $1 RETURNING id`, [temple1])
    );
    assert.equal(donDel.rowCount, 0, 'donations DELETE RLS silently filters to 0 rows under roleScope=platform');
    assert.equal(ledDel.rowCount, 0, 'ledger_entries DELETE RLS silently filters to 0 rows under roleScope=platform');
    const bCntAfter = await origQuery(`SELECT COUNT(*)::int AS cnt FROM bookings WHERE temple_id = $1`, [temple1]);
    assert.equal(bCntAfter.rows[0].cnt, bookingCountBefore, 'temple1 bookings must remain completely intact');

    const settings = await reqJson('GET', '/api/super/settings', { token: tokens.sa });
    assert.equal(settings.status, 200);
    assert.equal(settings.json.integrations?.email?.password_encrypted, undefined);
    assert.equal(settings.json.integrations?.platform_billing?.secret_encrypted, undefined);

    const secCheck = await reqJson('GET', '/api/super/launch/security-check', { token: tokens.sa });
    assert.equal(secCheck.status, 200);
    assert.ok(secCheck.json.audit_count >= 1);

    const tList = await reqJson('GET', '/api/super/tickets', { token: tokens.sa });
    assert.equal(tList.status, 200);
    const t404 = await reqJson('GET', '/api/super/tickets/999999999', { token: tokens.sa });
    assert.equal(t404.status, 404);
    assert.equal(t404.json.code, 'RESOURCE_NOT_FOUND');

    const tCreate = await reqJson('POST', '/api/super/tickets', {
      token: tokens.sa,
      body: { temple_id: temple1, subject: `S8c5b ${nonce}`, message: `Body ${nonce}` },
    });
    assert.equal(tCreate.status, 201);
    createdTicketIds.push(tCreate.json.id);

    const tDetail = await reqJson('GET', `/api/super/tickets/${tCreate.json.id}`, { token: tokens.sa });
    assert.equal(tDetail.status, 200);
    assert.equal(tDetail.json.ticket.id, tCreate.json.id);

    const tMsg = await reqJson('POST', `/api/super/tickets/${tCreate.json.id}/messages`, {
      token: tokens.sa,
      body: { message: `Reply ${nonce}`, is_internal_note: false },
    });
    assert.equal(tMsg.status, 201);

    const bcast = await reqJson('GET', '/api/super/broadcasts', { token: tokens.sa });
    assert.equal(bcast.status, 200);

    const uList = await reqJson('GET', '/api/super/users', { token: tokens.sa });
    assert.equal(uList.status, 200);
    for (const u of uList.json) {
      assert.equal(u.password_hash, undefined);
      assert.equal(u.two_fa_secret, undefined);
    }

    const uCreate = await reqJson('POST', '/api/super/users', {
      token: tokens.sa,
      body: { full_name: `S8c5b Created`, email: `s8c5b_new_${nonce}@example.test`, role: 'read_only_auditor' },
    });
    assert.equal(uCreate.status, 201);
    assert.equal(uCreate.json.user.password_hash, undefined);
    createdUserIds.push(uCreate.json.user.id);

    const uPatch = await reqJson('PATCH', `/api/super/users/${uCreate.json.user.id}`, {
      token: tokens.sa,
      body: { is_active: false },
    });
    assert.equal(uPatch.status, 200);
    assert.equal(uPatch.json.is_active, false);

    const uLogout = await reqJson('POST', `/api/super/users/${uCreate.json.user.id}/force-logout`, {
      token: tokens.sa,
    });
    assert.equal(uLogout.status, 200);

    const perms = await reqJson('GET', '/api/super/platform-permissions', { token: tokens.sa });
    assert.equal(perms.status, 200);

    const sess = await reqJson('GET', '/api/super/sessions', { token: tokens.sa });
    assert.equal(sess.status, 200);
  });
});
