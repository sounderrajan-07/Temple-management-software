import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import { requireIdempotencyKey } from '../src/middleware/idempotency.js';
import communicationsRouter from '../src/routes/communications.js';

const TIER1_RLS_TABLES = [
  'devotees',
  'finance_period_locks',
  'festival_registrations',
  'organizations',
  'annadhanam_logs',
  'staff_schedules_leaves',
  'temple_subscriptions',
  'platform_invoices',
  'support_tickets',
  'support_ticket_messages',
  'temple_drafts',
  'saved_report_schedules',
  'devotee_profiles',
  'seva_messages',
  'virtual_queue_tokens',
];

const UNTOUCHED_NON_RLS_TABLES = [
  // Migration 0014 reserved
  'users',
  'user_sessions',
  'refresh_tokens',
  'idempotency_keys',
  // Tier 2
  'notification_logs',
  'admin_notifications',
  'user_notification_prefs',
  'temple_media',
  'coupons',
  // Global / public catalog
  'schema_migrations',
  'subscription_plans',
  'platform_settings',
  'platform_role_permissions',
  'platform_broadcasts',
  'announcements',
  'live_darshan_updates',
  'scheduled_darshan_updates',
];

describe('Wave 1 — Migration 0013: 15 Tier 1 FORCE RLS Tables, Session Lookup & Idempotency Pre-Reqs', () => {
  let pool;
  let server;
  let baseUrl;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `m0013_rls_${nonce}`;
  let templeA;
  let templeB;
  let devA;
  let devB;
  let ticketAId;
  let ticketAPubMsgId;
  let ticketAIntMsgId;
  let sessionJti;
  let devoteeAId;
  let idemKey;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdMsgIds = [];

  async function reqJson(method, urlPath, { token, body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-m0013] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    // Two isolated verified temp temples (never mutate live temple 1)
    const ta = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Shiva', 'Chennai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0013 Temp A ${nonce}`, `m0013-a-${nonce}`.toLowerCase()]
    );
    const tb = await pool.query(
      `INSERT INTO temples (name, slug, deity, city, state, trust_name, status, verification_status)
       VALUES ($1, $2, 'Vishnu', 'Madurai', 'Tamil Nadu', $1, 'verified', 'verified') RETURNING id`,
      [`M0013 Temp B ${nonce}`, `m0013-b-${nonce}`.toLowerCase()]
    );
    templeA = ta.rows[0].id;
    templeB = tb.rows[0].id;
    createdTempleIds.push(templeA, templeB);

    const mkUser = async (role, tid, label, phone) => {
      const r = await pool.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', $5, TRUE)
         RETURNING id, temple_id, full_name, email, phone, role`,
        [tid, `M0013 ${label} ${nonce}`, `m0013_${label}_${nonce}@example.test`, phone, role]
      );
      createdUserIds.push(r.rows[0].id);
      return r.rows[0];
    };
    devA = await mkUser('devotee', templeA, 'devA', '9222300001');
    devB = await mkUser('devotee', templeA, 'devB', '9222300002');

    const dRes = await pool.query(
      `INSERT INTO devotees (temple_id, full_name, phone) VALUES ($1, 'M0013 Devotee A', '9222300001') RETURNING id`,
      [templeA]
    );
    devoteeAId = dRes.rows[0].id;

    await pool.query(
      `INSERT INTO annadhanam_logs (temple_id, service_date, session_name, meal_count) VALUES ($1, CURRENT_DATE, 'Noon', 50)`,
      [templeA]
    );
    await pool.query(
      `INSERT INTO devotee_profiles (user_id, temple_id, gotra) VALUES ($1, $2, 'GotraA'), ($3, $2, 'GotraB')`,
      [devA.id, templeA, devB.id]
    );
    await pool.query(
      `INSERT INTO virtual_queue_tokens (temple_id, user_id, token_code, devotee_name, party_size, status, position_number, estimated_wait_mins)
       VALUES ($1, $2, 'VQ-A', 'Dev A', 1, 'waiting', 1, 10), ($1, $3, 'VQ-B', 'Dev B', 1, 'waiting', 2, 13)`,
      [templeA, devA.id, devB.id]
    );
    const tkt = await pool.query(
      `INSERT INTO support_tickets (ticket_code, temple_id, created_by_user_id, created_by_email, subject, category, priority, status, sla_due_at)
       VALUES ($1, $2, $3, $4, 'M0013 Ticket', 'General', 'medium', 'open', NOW() + INTERVAL '24 hours') RETURNING id`,
      [`TKT-M13-${nonce.slice(-4)}`, templeA, devA.id, devA.email]
    );
    ticketAId = tkt.rows[0].id;
    const mp = await pool.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_email, sender_role, is_internal_note, message)
       VALUES ($1, 'staff@example.test', 'support_executive', FALSE, 'Visible reply') RETURNING id`,
      [ticketAId]
    );
    const mi = await pool.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_email, sender_role, is_internal_note, message)
       VALUES ($1, 'staff@example.test', 'support_executive', TRUE, 'SECRET internal note') RETURNING id`,
      [ticketAId]
    );
    ticketAPubMsgId = mp.rows[0].id;
    ticketAIntMsgId = mi.rows[0].id;

    sessionJti = `m0013-jti-${nonce}`;
    await pool.query(
      `INSERT INTO user_sessions (jti, user_id, user_email, user_role, expires_at)
       VALUES ($1, $2, $3, 'devotee', NOW() + INTERVAL '1 hour')`,
      [sessionJti, devA.id, devA.email]
    );

    const smA = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, subject, message, status)
       VALUES ($1, 'Dev A', $2, $3, 'Own msg', 'Hello A', 'open') RETURNING id`,
      [templeA, devA.phone, devA.email]
    );
    const smB = await pool.query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, subject, message, status)
       VALUES ($1, 'Dev B', $2, $3, 'Other msg', 'Hello B', 'open') RETURNING id`,
      [templeA, devB.phone, devB.email]
    );
    createdMsgIds.push(smA.rows[0].id, smB.rows[0].id);

    await pool.query(`CREATE ROLE ${rlsRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await pool.query(`GRANT ${rlsRole} TO CURRENT_USER`);
    await pool.query(`REVOKE CREATE ON SCHEMA public FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${rlsRole}`);
    await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${rlsRole}`);
    await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM ${rlsRole}`);
    await pool.query(`REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM ${rlsRole}`);
    await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${rlsRole}`);
    for (const sig of [
      'auth_lookup_user_by_email(TEXT)',
      'auth_lookup_refresh_token(TEXT)',
      'auth_lookup_session_by_jti(TEXT)',
      'auth_lookup_temple_status(INT)',
      'public_lookup_temple_by_slug(TEXT)',
      'public_list_verified_temples()',
      'auth_log_failed_login(TEXT, TEXT, TEXT)',
      'touch_temple_activity(INT)',
      'public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)',
      'increment_festival_registered_count(INT, INT, INT)',
    ]) {
      await pool.query(`GRANT EXECUTE ON FUNCTION public.${sig} TO ${rlsRole}`);
    }

    origConnect = pool.connect.bind(pool);
    origQuery = pool.query.bind(pool);

    pool.connect = async (...args) => {
      if (typeof args[0] === 'function') return origConnect(...args);
      const client = await origConnect(...args);
      const rawQuery = client.query.bind(client);
      const rawRelease = client.release.bind(client);
      client.query = async (text, params) => {
        const res = await rawQuery(text, params);
        if (typeof text === 'string' && text.trim().toUpperCase() === 'BEGIN') {
          await rawQuery(`SET LOCAL ROLE ${rlsRole}`);
        }
        return res;
      };
      client.release = (err) => {
        client.query = rawQuery;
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

    idemKey = `m0013-idem-${nonce}`;
    const app = express();
    app.use(express.json());
    app.use(optionalAuth);
    app.use('/api/communications', communicationsRouter);
    let hitCount = 0;
    app.post('/api/test-idem', requireIdempotencyKey(), (req, res) => {
      hitCount += 1;
      res.status(201).json({ ok: true, hitCount });
    });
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

      if (idemKey) {
        await pool.query(`DELETE FROM idempotency_keys WHERE idempotency_key = $1`, [idemKey]).catch(() => {});
      }
      await pool.query(`DELETE FROM user_sessions WHERE jti = $1`, [sessionJti]).catch(() => {});
      await pool.query(`DELETE FROM seva_messages WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM support_ticket_messages WHERE ticket_id = $1`, [ticketAId]).catch(() => {});
      await pool.query(`DELETE FROM support_tickets WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM virtual_queue_tokens WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM devotee_profiles WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM finance_period_locks WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM annadhanam_logs WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM devotees WHERE temple_id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});
      await pool.query(`DELETE FROM temple_drafts WHERE temple_name LIKE $1`, [`%${nonce}%`]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM temples WHERE id = ANY($1::int[])`, [createdTempleIds]).catch(() => {});

      await pool.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE USAGE ON SCHEMA public FROM ${rlsRole}`).catch(() => {});
      await pool.query(`REVOKE ${rlsRole} FROM CURRENT_USER`).catch(() => {});
      await pool.query(`DROP ROLE IF EXISTS ${rlsRole}`).catch(() => {});
      console.log(`[wave1-m0013] cleanup complete`);
    }
    await closeDb();
  });

  it('enables FORCE RLS on all 15 Tier 1 tables and leaves 0014/Tier 2/catalog tables untouched', async () => {
    const res = await origQuery(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND c.relname = ANY($1::text[])`,
      [[...TIER1_RLS_TABLES, ...UNTOUCHED_NON_RLS_TABLES]]
    );
    const byName = new Map(res.rows.map((r) => [r.relname, r]));
    for (const t of TIER1_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, true, `${t} must have RLS enabled`);
      assert.equal(byName.get(t)?.relforcerowsecurity, true, `${t} must have FORCE RLS`);
    }
    for (const t of UNTOUCHED_NON_RLS_TABLES) {
      assert.equal(byName.get(t)?.relrowsecurity, false, `${t} must remain non-RLS in 0013`);
    }
  });

  it('auth_lookup_session_by_jti is SECURITY DEFINER, pinned, revoked from PUBLIC, and works under NOBYPASSRLS', async () => {
    const meta = await origQuery(
      `SELECT p.prosecdef, p.proconfig, r.rolbypassrls,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.oid = p.proowner
       WHERE n.nspname = 'public' AND p.proname = 'auth_lookup_session_by_jti'`
    );
    assert.equal(meta.rows.length, 1);
    assert.equal(meta.rows[0].prosecdef, true);
    assert.deepEqual(meta.rows[0].proconfig, ['search_path=public, pg_temp']);
    assert.equal(meta.rows[0].public_exec, false);
    assert.equal(meta.rows[0].rolbypassrls, true);

    const found = await pool.query(`SELECT revoked_at, expires_at FROM public.auth_lookup_session_by_jti($1)`, [sessionJti]);
    assert.equal(found.rows.length, 1);
    assert.equal(found.rows[0].revoked_at, null);
    assert.ok(found.rows[0].expires_at);

    const missing = await pool.query(`SELECT revoked_at, expires_at FROM public.auth_lookup_session_by_jti('no-such-jti')`);
    assert.equal(missing.rows.length, 0);
  });

  it('enforces cross-tenant, internal-note, support-grant, platform-write & cross-devotee RLS isolation', async () => {
    // Cross-tenant reads on devotees, annadhanam_logs, support_tickets -> 0 rows
    const crossRead = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeB }, async (client) => {
      const d = await client.query(`SELECT id FROM devotees WHERE id = $1`, [devoteeAId]);
      const a = await client.query(`SELECT id FROM annadhanam_logs WHERE temple_id = $1`, [templeA]);
      const t = await client.query(`SELECT id FROM support_tickets WHERE id = $1`, [ticketAId]);
      return { d: d.rows.length, a: a.rows.length, t: t.rows.length };
    });
    assert.deepEqual(crossRead, { d: 0, a: 0, t: 0 });

    // Tenant A sees public support_ticket_messages but NOT is_internal_note = TRUE
    const msgs = await withTenantContext(pool, { roleScope: 'tenant', templeId: templeA }, async (client) => {
      const r = await client.query(`SELECT id, is_internal_note FROM support_ticket_messages WHERE ticket_id = $1`, [ticketAId]);
      return r.rows;
    });
    assert.ok(msgs.some((m) => m.id === ticketAPubMsgId));
    assert.ok(!msgs.some((m) => m.id === ticketAIntMsgId), 'internal note must be hidden at DB layer');

    // Tenant cannot insert internal note, write temple_drafts, write temple_subscriptions, or write platform_invoices
    for (const [label, sqlText, params] of [
      ['support_ticket_messages internal note', `INSERT INTO support_ticket_messages (ticket_id, is_internal_note, message) VALUES ($1, TRUE, 'spoof')`, [ticketAId]],
      ['temple_drafts insert', `INSERT INTO temple_drafts (temple_name) VALUES ($1)`, [`bad-${nonce}`]],
      ['temple_subscriptions insert', `INSERT INTO temple_subscriptions (temple_id, billing_cycle, status, amount) VALUES ($1, 'monthly', 'active', 100)`, [templeA]],
      ['platform_invoices insert', `INSERT INTO platform_invoices (invoice_no, temple_id, amount, status) VALUES ($1, $2, 100, 'paid')`, [`BAD-${nonce}`, templeA]],
    ]) {
      await withTenantContext(pool, { roleScope: 'tenant', templeId: templeA }, async (client) => {
        await assert.rejects(
          () => client.query(sqlText, params),
          (err) => err.code === '42501',
          `${label} must fail closed with 42501`
        );
      });
    }

    // finance_period_locks write blocked under supportGrantMode: true
    await withTenantContext(pool, { roleScope: 'tenant', templeId: templeA, supportGrantMode: true }, async (client) => {
      await assert.rejects(
        () => client.query(`INSERT INTO finance_period_locks (temple_id, period_month, status) VALUES ($1, '2099-01', 'locked')`, [templeA]),
        (err) => err.code === '42501'
      );
    });

    // Cross-devotee isolation on devotee_profiles, virtual_queue_tokens, and seva_messages
    const devARows = await withTenantContext(
      pool,
      { roleScope: 'devotee', templeId: templeA, userId: devA.id },
      async (client) => {
        const p = await client.query(`SELECT user_id FROM devotee_profiles WHERE temple_id = $1`, [templeA]);
        const q = await client.query(`SELECT user_id FROM virtual_queue_tokens WHERE temple_id = $1`, [templeA]);
        const m = await client.query(`SELECT id FROM seva_messages WHERE temple_id = $1`, [templeA]);
        return { p: p.rows.map((x) => x.user_id), q: q.rows.map((x) => x.user_id), m: m.rows.map((x) => x.id) };
      }
    );
    assert.deepEqual(devARows.p, [devA.id]);
    assert.deepEqual(devARows.q, [devA.id]);
    assert.deepEqual(devARows.m, [createdMsgIds[0]]);
  });

  it('public POST /api/communications/messages and idempotency.js replay cleanly under NOBYPASSRLS', async () => {
    const pubMsg = await reqJson('POST', '/api/communications/messages', {
      body: {
        temple_id: templeA,
        devotee_name: 'Public Enquirer',
        devotee_phone: '9222300099',
        subject: 'Timings',
        message: 'Morning darshan time?',
      },
    });
    assert.equal(pubMsg.status, 201);
    assert.equal(pubMsg.json.status, 'open');

    const tok = signToken(devA, {}, '15m');
    const r1 = await reqJson('POST', '/api/test-idem', {
      token: tok,
      headers: { 'idempotency-key': idemKey },
      body: { step: 1 },
    });
    const r2 = await reqJson('POST', '/api/test-idem', {
      token: tok,
      headers: { 'idempotency-key': idemKey },
      body: { step: 1 },
    });
    assert.equal(r1.status, 201);
    assert.equal(r1.json.hitCount, 1);
    assert.equal(r2.status, 201);
    assert.equal(r2.json.hitCount, 1);
    assert.equal(r2.headers.get('x-idempotency-replayed'), 'true');
  });
});
