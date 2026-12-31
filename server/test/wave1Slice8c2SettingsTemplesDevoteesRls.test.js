import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { getDb, getPgPool, closeDb } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTenantContext } from '../src/db/tenantContext.js';
import { optionalAuth, signToken } from '../src/middleware/auth.js';
import adminSettingsRouter from '../src/routes/adminSettings.js';
import templesRouter from '../src/routes/temples.js';
import devoteesDonationsRouter from '../src/routes/devoteesDonations.js';

describe('Wave 1 — Slice 8c-2: adminSettings, temples & devoteesDonations under NOBYPASSRLS', () => {
  let server;
  let baseUrl;
  let pool;
  let origConnect;
  let origQuery;

  const nonce = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const rlsRole = `s8c2_rls_${nonce}`;
  const createdUserIds = [];
  const createdTempleIds = [];
  const createdDevoteeIds = [];
  const createdRecurringIds = [];
  const createdNotifIds = [];
  let temple1;
  let temple2;
  let temple1Slug;
  let temple1Snapshot;
  let temple2DevId;
  let admin1;
  let tokens = {};

  async function reqRaw(method, urlPath, { token, body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, contentType, data };
  }

  before(async () => {
    const mig = await runMigrations();
    assert.equal(mig.applied.length, 0, 'migrations must be idempotent');

    const db = await getDb({ requirePostgres: true });
    assert.equal(db.mode, 'postgres', 'must run against real Neon PostgreSQL');
    pool = await getPgPool({ requirePostgres: true });
    console.log(`[wave1-slice8c2] mode=${db.mode} skipped=${JSON.stringify(mig.skipped)}`);

    const tRes = await pool.query(
      `SELECT id, slug, temple_settings, branding, receipt_tax_settings, payment_settings, communication_settings, timings
       FROM temples WHERE status = 'verified' ORDER BY id ASC LIMIT 2`
    );
    assert.ok(tRes.rows.length >= 2, 'need at least 2 verified temples');
    temple1 = tRes.rows[0].id;
    temple1Slug = tRes.rows[0].slug;
    temple1Snapshot = tRes.rows[0];
    temple2 = tRes.rows[1].id;

    const uRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES ($1, 'S8c2 Admin', $2, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'temple_admin', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [temple1, `s8c2_admin_${nonce}@example.test`]
    );
    admin1 = uRes.rows[0];
    createdUserIds.push(admin1.id);

    const saRes = await pool.query(
      `INSERT INTO users (temple_id, full_name, email, password_hash, role, is_active)
       VALUES (NULL, 'S8c2 Super', $1, '$2a$10$testplaceholderhashdonotlogin000000000000000000000000', 'super_admin', TRUE)
       RETURNING id, temple_id, full_name, email, role`,
      [`s8c2_sa_${nonce}@example.test`]
    );
    const superAdmin = saRes.rows[0];
    createdUserIds.push(superAdmin.id);

    const dev1Res = await pool.query(
      `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, preferred_language)
       VALUES ($1, $2, '9000000001', 'f@example.test', 'Bharadwaja', 'Rohini', 'en')
       RETURNING id`,
      [temple1, `=CMD|' /C calc'!A0`]
    );
    createdDevoteeIds.push(dev1Res.rows[0].id);

    const dev2Res = await pool.query(
      `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, preferred_language)
       VALUES ($1, 'Foreign Devotee', '9000000002', 'foreign@example.test', 'Kashyapa', 'Ashwini', 'ta')
       RETURNING id`,
      [temple2]
    );
    temple2DevId = dev2Res.rows[0].id;
    createdDevoteeIds.push(temple2DevId);

    tokens.admin1 = signToken(admin1, {}, '30m');
    tokens.accountant1 = signToken(
      { id: null, email: `s8c2_acc_${nonce}@example.test`, role: 'accountant', temple_id: temple1, full_name: 'S8c2 Acc' },
      {},
      '30m'
    );
    tokens.impersonated1 = signToken(
      admin1,
      {
        impersonated_by: { id: superAdmin.id, email: superAdmin.email, role: 'super_admin' },
        impersonation_reason: 'RLS check',
      },
      '30m'
    );
    tokens.super_admin = signToken(superAdmin, {}, '30m');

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
    await pool.query(`GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO ${rlsRole}`);
    await pool.query(`GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO ${rlsRole}`);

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
    app.use('/api', adminSettingsRouter);
    app.use('/api', templesRouter);
    app.use('/api', devoteesDonationsRouter);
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

      if (temple1Snapshot) {
        await pool.query(
          `UPDATE temples
           SET temple_settings = $1::jsonb,
               branding = $2::jsonb,
               receipt_tax_settings = $3::jsonb,
               payment_settings = $4::jsonb,
               communication_settings = $5::jsonb,
               timings = $6
           WHERE id = $7`,
          [
            JSON.stringify(temple1Snapshot.temple_settings || {}),
            JSON.stringify(temple1Snapshot.branding || {}),
            JSON.stringify(temple1Snapshot.receipt_tax_settings || {}),
            JSON.stringify(temple1Snapshot.payment_settings || {}),
            JSON.stringify(temple1Snapshot.communication_settings || {}),
            temple1Snapshot.timings,
            temple1,
          ]
        ).catch(() => {});
      }
      if (createdNotifIds.length > 0) {
        await pool.query(`DELETE FROM notification_logs WHERE id = ANY($1::int[])`, [createdNotifIds]).catch(() => {});
      }
      if (createdRecurringIds.length > 0) {
        await pool.query(`DELETE FROM recurring_donations WHERE id = ANY($1::int[])`, [createdRecurringIds]).catch(() => {});
      }
      await pool.query(`DELETE FROM devotees WHERE temple_id = $1 AND phone = $2`, [temple1, `9888${nonce.slice(-6)}`]).catch(() => {});
      if (createdDevoteeIds.length > 0) {
        await pool.query(`DELETE FROM devotees WHERE id = ANY($1::int[])`, [createdDevoteeIds]).catch(() => {});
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
        console.log(`[wave1-slice8c2] cleanup users deleted=${delRes.rowCount} retained_deactivated=${retRes.rowCount} (audit_logs immutable)`);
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

  it('adminSettings: reads, updates, test-sends, exports escaped CSV, and keeps ACCOUNTANT_RBAC_CUT under NOBYPASSRLS', async () => {
    const getRes = await reqRaw('GET', '/api/admin/settings', { token: tokens.admin1 });
    assert.equal(getRes.status, 200);
    assert.ok(getRes.data.settings);
    assert.ok(Array.isArray(getRes.data.auditLogs));
    assert.ok(getRes.data.subscription?.usage);

    const putRes = await reqRaw('PUT', '/api/admin/settings/timings', {
      token: tokens.admin1,
      body: { default_queue_wait_mins: 20 },
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.data.settings.timings.default_queue_wait_mins, 20);

    const notifRes = await reqRaw('POST', '/api/admin/settings/notifications/test-send', {
      token: tokens.admin1,
      body: { event: 'booking_confirm', channel: 'WhatsApp', lang: 'en', phone: '+91 98400 00001' },
    });
    assert.equal(notifRes.status, 200);
    assert.equal(notifRes.data.sent, true);
    if (notifRes.data.log?.id) createdNotifIds.push(notifRes.data.log.id);

    const expRes = await reqRaw('GET', '/api/admin/settings/export/devotees', { token: tokens.admin1 });
    assert.equal(expRes.status, 200);
    assert.match(expRes.contentType, /text\/csv/i);
    assert.ok(expRes.data.includes(`"'=CMD|' /C calc'!A0"`), 'formula trigger must be escaped');

    const accExport = await reqRaw('GET', '/api/admin/settings/export/ledger', { token: tokens.accountant1 });
    assert.equal(accExport.status, 200);

    const accSettings = await reqRaw('GET', '/api/admin/settings', { token: tokens.accountant1 });
    assert.equal(accSettings.status, 403);
    assert.equal(accSettings.data.code, 'ACCOUNTANT_RBAC_CUT');

    const ownerAudit = await origQuery(
      `SELECT action, entity_type FROM audit_logs WHERE temple_id = $1 AND actor_user_id = $2 ORDER BY id DESC LIMIT 10`,
      [temple1, admin1.id]
    );
    const actions = ownerAudit.rows.map((r) => r.action);
    assert.ok(actions.includes('data.exported'), 'data.exported audit row must persist');
    assert.ok(actions.includes('settings.timings_updated'), 'settings.timings_updated audit row must persist');
  });

  it('temples: public & platform reads pass under NOBYPASSRLS; flags 42501 on temples.p_temples_rls writes', async () => {
    const pubList = await reqRaw('GET', '/api/temples');
    assert.equal(pubList.status, 200);
    assert.ok(Array.isArray(pubList.data) && pubList.data.length >= 1);
    assert.equal(pubList.data[0].payment_settings, undefined);

    const pubSlug = await reqRaw('GET', `/api/temples/by-slug/${encodeURIComponent(temple1Slug)}`);
    assert.equal(pubSlug.status, 200);
    assert.equal(pubSlug.data.slug, temple1Slug);

    const platList = await reqRaw('GET', '/api/temples', { token: tokens.super_admin });
    assert.equal(platList.status, 200);
    assert.ok(Array.isArray(platList.data) && platList.data.length >= 2);

    const overview = await reqRaw('GET', '/api/super-admin/overview', { token: tokens.super_admin });
    assert.equal(overview.status, 200);
    assert.ok(overview.data.kpis.totalTemples >= 2);
    assert.ok(Number(overview.data.kpis.donationVolume) > 0, '0012 enables platform SELECT on donations');

    // Post-0012: public registration creates pending temple via SECURITY DEFINER helper; platform writes succeed on TEMP temple!
    const regRes = await reqRaw('POST', '/api/public/temple-registration', {
      body: { name: `S8c2 Probe ${nonce}`, city: 'Chennai', state: 'TN' },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.data.status, 'pending');
    createdTempleIds.push(regRes.data.id);

    const verifyRes = await reqRaw('PATCH', `/api/temples/${regRes.data.id}/verify`, {
      token: tokens.super_admin,
      body: { status: 'verified', verification_notes: 'slice8c2 post-0012' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.status, 'verified');

    const planRes = await reqRaw('PATCH', `/api/temples/${regRes.data.id}/plan`, {
      token: tokens.super_admin,
      body: { plan_id: 1 },
    });
    assert.equal(planRes.status, 200);
  });

  it('devoteesDonations: tenant CRUD, cross-tenant 404 masking, and support-grant finance lock under NOBYPASSRLS', async () => {
    const dev1Id = createdDevoteeIds[0];

    const d360 = await reqRaw('GET', `/api/devotees/${dev1Id}/360`, { token: tokens.admin1 });
    assert.equal(d360.status, 200);
    assert.equal(d360.data.devotee.id, dev1Id);

    const cross360 = await reqRaw('GET', `/api/devotees/${temple2DevId}/360`, { token: tokens.admin1 });
    assert.equal(cross360.status, 404);
    assert.equal(cross360.data.code, 'RESOURCE_NOT_FOUND');

    const patchOk = await reqRaw('PATCH', `/api/devotees/${dev1Id}`, {
      token: tokens.admin1,
      body: { notes: `s8c2-${nonce}` },
    });
    assert.equal(patchOk.status, 200);
    assert.equal(patchOk.data.notes, `s8c2-${nonce}`);

    const patchCross = await reqRaw('PATCH', `/api/devotees/${temple2DevId}`, {
      token: tokens.admin1,
      body: { notes: 'should-fail' },
    });
    assert.equal(patchCross.status, 404);
    assert.equal(patchCross.data.code, 'RESOURCE_NOT_FOUND');

    const impRes = await reqRaw('POST', '/api/devotees/import', {
      token: tokens.admin1,
      body: { rows: [{ full_name: `S8c2 Import ${nonce}`, phone: `9888${nonce.slice(-6)}` }] },
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.imported, 1);

    const occRes = await reqRaw('GET', '/api/devotees/occasions/upcoming', { token: tokens.admin1 });
    assert.equal(occRes.status, 200);
    assert.ok(Array.isArray(occRes.data));

    const sumRes = await reqRaw('GET', '/api/donations/summary', { token: tokens.admin1 });
    assert.equal(sumRes.status, 200);
    assert.ok(Array.isArray(sumRes.data.byCategory));
    assert.ok(Array.isArray(sumRes.data.recurringPlans));
    assert.ok(Array.isArray(sumRes.data.topDonors));

    const recOk = await reqRaw('POST', '/api/donations/recurring', {
      token: tokens.admin1,
      body: {
        donor_name: `S8c2 Donor ${nonce}`,
        donor_phone: '9000000099',
        cause: 'Daily Annadhanam',
        amount: 501,
        frequency: 'monthly',
        next_due_date: '2027-02-01',
      },
    });
    assert.equal(recOk.status, 201);
    createdRecurringIds.push(recOk.data.id);

    const recBlocked = await reqRaw('POST', '/api/donations/recurring', {
      token: tokens.impersonated1,
      body: {
        donor_name: 'Blocked Support',
        amount: 501,
        next_due_date: '2027-02-01',
      },
    });
    assert.equal(recBlocked.status, 403);
    assert.equal(recBlocked.data.code, 'SUPPORT_FINANCE_LOCKED');

    // Direct DB-layer FORCE RLS block under supportGrantMode: true
    await assert.rejects(
      () =>
        withTenantContext(
          pool,
          { roleScope: 'tenant', templeId: temple1, userId: admin1.id, supportGrantMode: true },
          (client) =>
            client.query(
              `INSERT INTO donations (temple_id, receipt_no, donor_name, cause, amount, payment_method)
               VALUES ($1, $2, 'Blocked Direct', 'General', 100, 'Cash')`,
              [temple1, `S8C2-BLK-${nonce}`]
            )
        ),
      (err) => err.code === '42501'
    );
    await assert.rejects(
      () =>
        withTenantContext(
          pool,
          { roleScope: 'tenant', templeId: temple1, userId: admin1.id, supportGrantMode: true },
          (client) =>
            client.query(
              `INSERT INTO recurring_donations (temple_id, donor_name, cause, amount, frequency, next_due_date)
               VALUES ($1, 'Blocked Direct Rec', 'General', 100, 'monthly', '2027-02-01')`,
              [temple1]
            )
        ),
      (err) => err.code === '42501'
    );
  });
});
