import express from 'express';
import { getPgPool, query } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth, enforceTenantScope, requireModule, blockFinanceDuringImpersonation, requireAdminPermission } from '../middleware/auth.js';
import { checkQuota, getGlobalDisabledModules, getTempleUsageAndLimits } from '../utils/templeConfig.js';
import { computeSlaDue } from './superAdminTickets.js';
import { writeAuditLog } from '../utils/audit.js';
import { buildMergedTempleSettings } from './adminSettings.js';
import { getPublicLiveTruth, getTempleLiveTruth } from '../utils/liveTruth.js';
import { computePanchangam } from '../utils/panchangam.js';

const router = express.Router();

// Panchangam Engine (Public-safe by temple location/timezone)
router.get('/panchangam', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    let t = null;
    if (meta) {
      t = await withTenantContext(
        pool,
        { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
        async (client) => {
          const { rows } = await client.query(`SELECT city, branding FROM temples WHERE id = $1`, [meta.id]);
          return rows[0] || null;
        }
      );
    }
    const data = computePanchangam({
      dateStr: req.query.date || undefined,
      city: req.query.city || t?.city || 'Chennai',
      timezone: t?.branding?.timezone || 'Asia/Kolkata',
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Media Library (Public-safe read for Website/Mobile, Admin CRUD)
router.get('/media', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json({ error: 'Temple not found' });
    const { category } = req.query;
    const rows = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        let sql = `SELECT * FROM temple_media WHERE temple_id = $1`;
        const params = [meta.id];
        if (category && category !== 'all') {
          params.push(category);
          sql += ` AND category = $2`;
        }
        sql += ` ORDER BY is_hero DESC, id DESC`;
        const r = await client.query(sql, params);
        return r.rows;
      }
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/admin/media', requireAuth, enforceTenantScope, requireAdminPermission('Website & Mobile', 'edit'), async (req, res, next) => {
  try {
    const { category = 'temple', url, title_en, title_ta = '', alt_en = '', alt_ta = '', crop_focus = 'center', is_hero = false, is_gallery = true } = req.body || {};
    if (!url || !title_en) return res.status(400).json({ error: 'url and title_en are required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      if (is_hero) {
        await client.query(`UPDATE temple_media SET is_hero = FALSE WHERE temple_id = $1`, [req.templeId]);
      }
      const { rows } = await client.query(
        `INSERT INTO temple_media (temple_id, category, url, title_en, title_ta, alt_en, alt_ta, crop_focus, is_hero, is_gallery)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [req.templeId, category, url, title_en, title_ta, alt_en || title_en, alt_ta || title_ta, crop_focus, Boolean(is_hero), Boolean(is_gallery)]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.patch('/admin/media/:id', requireAuth, enforceTenantScope, requireAdminPermission('Website & Mobile', 'edit'), async (req, res, next) => {
  try {
    const { category, url, title_en, title_ta, alt_en, alt_ta, crop_focus, is_hero, is_gallery } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      if (is_hero) {
        await client.query(`UPDATE temple_media SET is_hero = FALSE WHERE temple_id = $1`, [req.templeId]);
      }
      const { rows } = await client.query(
        `UPDATE temple_media
         SET category = COALESCE($1, category),
             url = COALESCE($2, url),
             title_en = COALESCE($3, title_en),
             title_ta = COALESCE($4, title_ta),
             alt_en = COALESCE($5, alt_en),
             alt_ta = COALESCE($6, alt_ta),
             crop_focus = COALESCE($7, crop_focus),
             is_hero = COALESCE($8, is_hero),
             is_gallery = COALESCE($9, is_gallery)
         WHERE id = $10 AND temple_id = $11 RETURNING *`,
        [category, url, title_en, title_ta, alt_en, alt_ta, crop_focus, is_hero, is_gallery, req.params.id, req.templeId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Media item not found' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.delete('/admin/media/:id', requireAuth, enforceTenantScope, requireAdminPermission('Website & Mobile', 'edit'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    await withTenantContext(pool, tenantContextFromReq(req), (client) =>
      client.query(`DELETE FROM temple_media WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId])
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

async function resolvePublicTemple(pool, rawTempleId) {
  const tid = Number(rawTempleId || 1);
  if (!Number.isInteger(tid) || tid <= 0) return null;
  const { rows } = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [tid]);
  const t = rows[0];
  if (!t || !['verified', 'suspended'].includes(t.status)) return null;
  return t;
}

// Festival Theme Engine (Public read + Admin scheduled publish)
router.get('/public/festival-theme', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json({ error: 'Temple not found' });
    const row = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const { rows } = await client.query(`SELECT temple_settings FROM temples WHERE id = $1`, [meta.id]);
        return rows[0] || null;
      }
    );
    const ft = row?.temple_settings?.festival_theme || {
      preset: 'default',
      primary: '#7A1F2B',
      accent: '#E8751A',
      surface: '#FFF9F0',
      banner_en: '',
      banner_ta: '',
      scheduled_for: null,
      published: false,
    };
    res.json(ft);
  } catch (err) {
    next(err);
  }
});

router.put('/admin/festival-theme', requireAuth, enforceTenantScope, requireAdminPermission('Website & Mobile', 'edit'), async (req, res, next) => {
  try {
    const { preset = 'default', primary = '#7A1F2B', accent = '#E8751A', surface = '#FFF9F0', banner_en = '', banner_ta = '', scheduled_for = null, published = true } = req.body || {};
    const pool = await getPgPool();
    const nextTheme = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(`SELECT temple_settings FROM temples WHERE id = $1`, [req.templeId]);
      const theme = { preset, primary, accent, surface, banner_en, banner_ta, scheduled_for, published: Boolean(published), updated_at: new Date().toISOString() };
      const nextSettings = { ...(tRes.rows[0]?.temple_settings || {}), festival_theme: theme };
      await client.query(`UPDATE temples SET temple_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(nextSettings), req.templeId]);
      await writeAuditLog(
        req,
        {
          action: 'festival_theme.updated',
          entityType: 'temple_settings',
          entityId: String(req.templeId),
          templeId: req.templeId,
          newValue: theme,
        },
        { client, rethrow: true }
      );
      return theme;
    });
    res.json(nextTheme);
  } catch (err) {
    next(err);
  }
});

// Public-safe Temple Details (priest names/languages, timings, stream_url — NO personal phones/emails)
router.get('/public/temple-details', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json({ error: 'Temple not found' });
    const { priests, temple } = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const priestsRes = await client.query(
          `SELECT id, full_name, role, preferred_language
           FROM public.public_list_temple_priests($1)`,
          [meta.id]
        );
        const templeRes = await client.query(
          `SELECT id, name, address, city, state, pincode, timings, temple_settings
           FROM temples WHERE id = $1`,
          [meta.id]
        );
        return { priests: priestsRes.rows, temple: templeRes.rows[0] || null };
      }
    );
    const wm = temple?.temple_settings?.website_mobile || {};
    res.json({
      priests,
      live_stream_url: wm.live_stream_url || '',
      hero_video_url: wm.hero_video_url || '',
    });
  } catch (err) {
    next(err);
  }
});

// One Live Truth (Public-safe for Website & Mobile)
router.get('/live-truth', async (req, res, next) => {
  try {
    const truth = await getPublicLiveTruth(req.query.templeId || 1);
    res.json(truth);
  } catch (err) {
    next(err);
  }
});

const TENANT_STAFF_ROLES = new Set([
  'temple_admin',
  'accountant',
  'counter_staff',
  'priest_coordinator',
  'priest',
  'storekeeper',
  'event_lead',
  'gate_staff',
  'volunteer',
  'comms_coordinator',
]);
const PLATFORM_READ_ROLES = new Set([
  'super_admin',
  'platform_admin',
  'support_executive',
  'platform_finance',
  'read_only_auditor',
]);
const COUNTER_DAY_CLOSE_VIEW_ROLES = new Set(['temple_admin', 'accountant', 'counter_staff']);

function parsePositiveInt(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function requirePortalConfigAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  const role = req.user.role;
  const isDirectPlatform = PLATFORM_READ_ROLES.has(role) && !req.user.impersonated_by;
  if (!isDirectPlatform && !TENANT_STAFF_ROLES.has(role)) {
    return res.status(403).json({ error: 'Temple staff access required' });
  }
  return next();
}

function requireCounterDayCloseAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  const role = req.user.role;
  const isDirectPlatform = PLATFORM_READ_ROLES.has(role) && !req.user.impersonated_by;
  if (!isDirectPlatform && !COUNTER_DAY_CLOSE_VIEW_ROLES.has(role)) {
    return res.status(403).json({ error: `Permission denied: ${role} cannot view counter day-close` });
  }
  return next();
}

function requireCounterDayCloseWriteAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  const role = req.user.role;
  const isDirectPlatform = PLATFORM_READ_ROLES.has(role) && !req.user.impersonated_by;
  if (isDirectPlatform) {
    return res.status(403).json({
      error: 'Direct platform writes to tenant routes are forbidden. Use an approved support grant.',
      code: 'PLATFORM_DIRECT_WRITE_FORBIDDEN',
    });
  }
  if (!COUNTER_DAY_CLOSE_VIEW_ROLES.has(role)) {
    return res.status(403).json({ error: `Permission denied: ${role} cannot close counter day` });
  }
  return next();
}

const DAY_CLOSE_SERVER_DERIVED_FIELDS = [
  'expected_cash',
  'expectedCash',
  'expected_upi',
  'expectedUpi',
  'expected_card',
  'expectedCard',
  'expected_drawer_cash',
  'expectedDrawerCash',
  'variance',
  'system_total',
  'systemTotal',
  'total_expected',
  'totalExpected',
];

function amountToPaise(val) {
  if (val === null || val === undefined || val === '') return 0;
  const str = typeof val === 'number' ? String(val) : String(val).trim();
  const m = str.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) return NaN;
  const sign = m[1] === '-' ? -1 : 1;
  const whole = Number(m[2]);
  const frac = (m[3] || '').padEnd(2, '0').slice(0, 2);
  return sign * (whole * 100 + Number(frac));
}

function parseNonNegativePaise(raw, fieldName) {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, paise: 0 };
  }
  if (typeof raw === 'number' && !Number.isFinite(raw)) {
    return { ok: false, error: `${fieldName} must be a finite non-negative amount` };
  }
  const str = String(raw).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) {
    return { ok: false, error: `${fieldName} must be a non-negative amount with at most 2 decimal places` };
  }
  const paise = amountToPaise(str);
  if (!Number.isSafeInteger(paise) || paise < 0) {
    return { ok: false, error: `${fieldName} is out of valid range` };
  }
  return { ok: true, paise };
}

function paiseToDecimal(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Computes authoritative counter day-close expected totals in integer paise.
 * Strictly counts only collected/confirmed counter bookings (`confirmed`/`completed`),
 * excluding `pending`, `waitlist`, `cancelled`, and `failed`.
 */
async function computeCounterDayCloseExpected(execQuery, templeId, date) {
  const bRes = await execQuery(
    `SELECT amount, payment_mode, payment_split
     FROM bookings
     WHERE temple_id = $1 AND booking_date = $2 AND status IN ('confirmed', 'completed') AND channel = 'counter'`,
    [templeId, date]
  );
  const dRes = await execQuery(
    `SELECT amount, payment_method
     FROM donations
     WHERE temple_id = $1 AND created_at::date = $2 AND status = 'completed'`,
    [templeId, date]
  );

  let expectedCashPaise = 0;
  let expectedUpiPaise = 0;
  let expectedCardPaise = 0;

  for (const b of bRes.rows) {
    if (b.payment_split && typeof b.payment_split === 'object') {
      expectedCashPaise += amountToPaise(b.payment_split.Cash || 0);
      expectedUpiPaise += amountToPaise(b.payment_split.UPI || 0);
      expectedCardPaise += amountToPaise(b.payment_split.Card || 0);
    } else {
      const mode = String(b.payment_mode || '').toLowerCase();
      const amt = amountToPaise(b.amount || 0);
      if (mode === 'cash') expectedCashPaise += amt;
      else if (mode === 'card') expectedCardPaise += amt;
      else expectedUpiPaise += amt;
    }
  }

  for (const d of dRes.rows) {
    const mode = String(d.payment_method || '').toLowerCase();
    const amt = amountToPaise(d.amount || 0);
    if (mode === 'cash') expectedCashPaise += amt;
    else if (mode === 'card') expectedCardPaise += amt;
    else expectedUpiPaise += amt;
  }

  return {
    bookingsCount: bRes.rows.length,
    donationsCount: dRes.rows.length,
    expectedCashPaise,
    expectedUpiPaise,
    expectedCardPaise,
  };
}

// One Live Truth (Authenticated Temple Staff)
router.get('/admin/live-truth', requireAuth, enforceTenantScope, requireAdminPermission('Overview', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const truth = await withTenantContext(pool, tenantContextFromReq(req), (client) =>
      getTempleLiveTruth(req.templeId, { client })
    );
    res.json(truth);
  } catch (err) {
    next(err);
  }
});

// Tenant Configuration for Temple Admin Sidebar, Branding & Localization
router.get('/admin/config', requireAuth, enforceTenantScope, requirePortalConfigAccess, async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const info = await getTempleUsageAndLimits(req.templeId, { client });
      if (!info) return null;
      const t = info.temple;
      const globalDisabled = await getGlobalDisabledModules({ client });
      const effectiveModules = Array.isArray(t.enabled_modules)
        ? t.enabled_modules.filter((m) => !globalDisabled.includes(m))
        : [];
      const permRes = await client.query(
        `SELECT DISTINCT ON (rp.module)
                rp.module, rp.can_view, rp.can_create, rp.can_edit, rp.can_delete, rp.can_approve
         FROM role_permissions rp
         LEFT JOIN temples tp ON tp.id = $2
         WHERE rp.role_name = $1
           AND (
             rp.temple_id = $2
             OR (rp.organization_id = tp.organization_id AND rp.temple_id IS NULL AND tp.organization_id IS NOT NULL)
             OR (rp.organization_id IS NULL AND rp.temple_id IS NULL)
           )
         ORDER BY rp.module,
           CASE
             WHEN rp.temple_id = $2 THEN 0
             WHEN rp.organization_id = tp.organization_id AND rp.temple_id IS NULL THEN 1
             ELSE 2
           END ASC`,
        [req.user.role, req.templeId]
      );
      const rolePermissions = {};
      for (const r of permRes.rows) {
        rolePermissions[r.module] = r;
      }
      const mergedSettings = buildMergedTempleSettings(t);
      return {
        temple: {
          id: t.id,
          name: t.name,
          name_local: t.name_local,
          slug: t.slug,
          city: t.city,
          state: t.state,
          enabled_modules: effectiveModules,
          branding: t.branding,
          receipt_tax_settings: t.receipt_tax_settings,
          booking_rules: mergedSettings.booking_rules,
        },
        rolePermissions,
        usage: info.usage,
        effectiveLimits: info.effectiveLimits,
      };
    });
    if (!data) return res.status(404).json({ error: 'Temple not found' });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Admin Command Extras (Hourly Bookings, Devotee Growth, Annadhanam Today, Virtual Queue, Morning Briefing)
router.get('/admin/command-extras', requireAuth, enforceTenantScope, requireAdminPermission('Overview', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const hourlyRes = await client.query(
        `SELECT COALESCE(NULLIF(TRIM(time_slot), ''), '08:00 AM') AS slot,
                COUNT(*)::int AS bookings,
                COALESCE(SUM(quantity), 0)::int AS devotees
         FROM bookings
         WHERE temple_id = $1 AND booking_date = CURRENT_DATE AND status != 'cancelled'
         GROUP BY COALESCE(NULLIF(TRIM(time_slot), ''), '08:00 AM')
         ORDER BY slot ASC`,
        [templeId]
      );
      const growthRes = await client.query(
        `SELECT TO_CHAR(created_at::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM devotees
         WHERE temple_id = $1 AND created_at >= CURRENT_DATE - INTERVAL '14 days'
         GROUP BY created_at::date
         ORDER BY day ASC`,
        [templeId]
      );
      // Guard optional annadhanam_logs table so missing table never aborts transaction (25P02).
      const hasAnnLogs = (await client.query(`SELECT to_regclass('public.annadhanam_logs') IS NOT NULL AS exists`)).rows[0]?.exists;
      const annRes = hasAnnLogs
        ? await client.query(
            `SELECT COALESCE(SUM(meal_count), 0)::int AS served,
                    0::int AS planned
             FROM annadhanam_logs
             WHERE temple_id = $1 AND service_date = CURRENT_DATE`,
            [templeId]
          )
        : { rows: [{ served: 0, planned: 0 }] };
      const hasVq = (await client.query(`SELECT to_regclass('public.virtual_queue_tokens') IS NOT NULL AS exists`)).rows[0]?.exists;
      const vqRes = hasVq
        ? await client.query(
            `SELECT COUNT(*)::int AS waiting
             FROM virtual_queue_tokens
             WHERE temple_id = $1 AND status = 'waiting'`,
            [templeId]
          )
        : { rows: [{ waiting: 0 }] };

      return {
        bookingsByHour: hourlyRes.rows,
        devoteeGrowth: growthRes.rows,
        annadhanamToday: annRes.rows[0] || { served: 0, planned: 0 },
        virtualQueueWaiting: vqRes.rows[0]?.waiting || 0,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Temple Admin Overview Dashboard (Morning Command Centre)
router.get('/admin/overview', requireAuth, enforceTenantScope, requireAdminPermission('Overview', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const liveTruth = await getTempleLiveTruth(templeId, { client });
      const totalDevotees = await client.query(`SELECT COUNT(*)::int AS count FROM devotees WHERE temple_id = $1`, [templeId]);
      const recentDevotees = await client.query(`SELECT COUNT(*)::int AS count FROM devotees WHERE temple_id = $1 AND created_at >= CURRENT_DATE - INTERVAL '7 days'`, [templeId]);
      const openMsgs = await client.query(`SELECT COUNT(*)::int AS count FROM seva_messages WHERE temple_id = $1 AND status = 'open'`, [templeId]);
      const overdueMsgsRes = await client.query(`SELECT COUNT(*)::int AS count FROM seva_messages WHERE temple_id = $1 AND status = 'open' AND created_at < NOW() - INTERVAL '4 hours'`, [templeId]);
      const pendingBookingsRes = await client.query(`SELECT COUNT(*)::int AS count FROM bookings WHERE temple_id = $1 AND status = 'pending'`, [templeId]);
      const unassignedPoojasRes = await client.query(`SELECT COUNT(*)::int AS count FROM bookings WHERE temple_id = $1 AND booking_date = CURRENT_DATE AND (priest_name IS NULL OR TRIM(priest_name) = '') AND status != 'cancelled'`, [templeId]);
      const expiringFestivalsRes = await client.query(`SELECT COUNT(*)::int AS count FROM festivals WHERE temple_id = $1 AND festival_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'`, [templeId]);
      const failedNotifsRes = await client.query(`SELECT COUNT(*)::int AS count FROM notification_logs WHERE temple_id = $1 AND status = 'failed'`, [templeId]);
      const upcomingPoojas = await client.query(`SELECT * FROM bookings WHERE temple_id = $1 AND status != 'cancelled' ORDER BY booking_date ASC, time_slot ASC LIMIT 8`, [templeId]);
      const scheduleTimelineRes = await client.query(
        `SELECT service_name, priest_name, booking_date, time_slot, COUNT(*)::int AS booked_count, COALESCE(SUM(amount),0)::numeric AS total_amount
         FROM bookings
         WHERE temple_id = $1 AND status != 'cancelled' AND booking_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '1 day'
         GROUP BY service_name, priest_name, booking_date, time_slot
         ORDER BY booking_date ASC, time_slot ASC`,
        [templeId]
      );
      const upcomingFestivals = await client.query(
        `SELECT f.*,
                COALESCE((
                  SELECT SUM(d.amount) FROM donations d
                  WHERE d.temple_id = f.temple_id AND d.status = 'completed' AND LOWER(d.cause) LIKE '%' || LOWER(SPLIT_PART(f.title, ' ', 1)) || '%'
                ), 0)::numeric AS collected
         FROM festivals f
         WHERE f.temple_id = $1
         ORDER BY f.festival_date ASC LIMIT 4`,
        [templeId]
      );
      const recentLedger = await client.query(`SELECT * FROM ledger_entries WHERE temple_id = $1 ORDER BY entry_date DESC, id DESC LIMIT 6`, [templeId]);
      const staffRes = await client.query(`SELECT id, full_name, role, phone, preferred_language FROM users WHERE temple_id = $1 AND role != 'devotee'`, [templeId]);
      const lowInvRes = await client.query(`SELECT COUNT(*)::int AS count FROM inventory_items WHERE temple_id = $1 AND item_type = 'consumable' AND quantity <= min_threshold`, [templeId]);

      return {
        computed_at: liveTruth.computed_at,
        demo_mode_enabled: liveTruth.demo_mode_enabled,
        definitions: liveTruth.definitions,
        kpis: {
          todayBookings: liveTruth.counts.todayBookings,
          todaySevaDevotees: liveTruth.counts.todaySevaDevotees,
          bookingsDelta: liveTruth.counts.bookingsDelta,
          todayIncome: liveTruth.money.todayIncome,
          donationsToday: liveTruth.money.donationsToday,
          totalDevotees: totalDevotees.rows[0].count,
          recentDevotees7d: recentDevotees.rows[0].count,
          totalIncome: liveTruth.money.totalIncome,
          yesterdayIncome: liveTruth.money.yesterdayIncome,
          totalExpense: liveTruth.money.totalExpense,
          netBalance: liveTruth.money.netBalance,
          openMessages: openMsgs.rows[0].count,
          pendingBookings: pendingBookingsRes.rows[0].count,
        },
        actionQueue: [
          { key: 'pendingPayments', count: pendingBookingsRes.rows[0].count, to: '/admin/bookings?status=pending' },
          { key: 'unassignedPoojas', count: unassignedPoojasRes.rows[0].count, to: '/admin/bookings?date=today' },
          { key: 'lowInventory', count: lowInvRes.rows[0]?.count || 0, to: '/admin/inventory' },
          { key: 'expiringFestivals', count: expiringFestivalsRes.rows[0].count, to: '/admin/festivals' },
          { key: 'overdueQueries', count: overdueMsgsRes.rows[0].count, to: '/admin/communications?tab=queries&status=open' },
          { key: 'failedNotifications', count: failedNotifsRes.rows[0].count, to: '/admin/communications?tab=logs' },
        ],
        scheduleTimeline: scheduleTimelineRes.rows,
        upcomingPoojas: upcomingPoojas.rows,
        upcomingFestivals: upcomingFestivals.rows,
        recentLedger: recentLedger.rows,
        staff: staffRes.rows,
        darshan: liveTruth.darshan,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Global Search (permission-filtered across devotees, bookings, receipts, poojas, festivals, staff)
router.get('/admin/search', requireAuth, enforceTenantScope, requireAdminPermission('Overview', 'view'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.json({ devotees: [], bookings: [], receipts: [], poojas: [], festivals: [], staff: [] });
    }
    const templeId = req.templeId;
    const like = `%${q}%`;
    const pool = await getPgPool();

    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      // Determine viewable modules for the user's role using tenant precedence
      let allowedModules = new Set(['Devotees', 'Bookings', 'Donations', 'Poojas & Services', 'Festivals', 'Settings & RBAC']);
      if (!['super_admin', 'platform_admin', 'temple_admin'].includes(req.user.role)) {
        const permRes = await client.query(
          `SELECT module, can_view FROM (
             SELECT DISTINCT ON (rp.module) rp.module, rp.can_view
             FROM role_permissions rp
             LEFT JOIN temples tp ON tp.id = $2
             WHERE rp.role_name = $1
               AND (
                 rp.temple_id = $2
                 OR (rp.organization_id = tp.organization_id AND rp.temple_id IS NULL AND tp.organization_id IS NOT NULL)
                 OR (rp.organization_id IS NULL AND rp.temple_id IS NULL)
               )
             ORDER BY rp.module,
               CASE
                 WHEN rp.temple_id = $2 THEN 0
                 WHEN rp.organization_id = tp.organization_id AND rp.temple_id IS NULL THEN 1
                 ELSE 2
               END ASC
           ) resolved
           WHERE can_view = TRUE`,
          [req.user.role, templeId]
        );
        allowedModules = new Set(permRes.rows.map((r) => r.module));
      }

      const devotees = allowedModules.has('Devotees')
        ? (await client.query(
            `SELECT id, full_name, phone, gotra FROM devotees
             WHERE temple_id = $1 AND (full_name ILIKE $2 OR phone ILIKE $2 OR COALESCE(gotra,'') ILIKE $2)
             ORDER BY id DESC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];
      const bookings = allowedModules.has('Bookings')
        ? (await client.query(
            `SELECT id, booking_code, devotee_name, service_name, booking_date, status FROM bookings
             WHERE temple_id = $1 AND (booking_code ILIKE $2 OR devotee_name ILIKE $2 OR devotee_phone ILIKE $2)
             ORDER BY id DESC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];
      const receipts = allowedModules.has('Donations')
        ? (await client.query(
            `SELECT id, receipt_no, donor_name, amount, cause FROM donations
             WHERE temple_id = $1 AND (receipt_no ILIKE $2 OR donor_name ILIKE $2 OR cause ILIKE $2)
             ORDER BY id DESC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];
      const poojas = allowedModules.has('Poojas & Services')
        ? (await client.query(
            `SELECT id, name, category, price FROM poojas_services
             WHERE temple_id = $1 AND (name ILIKE $2 OR category ILIKE $2)
             ORDER BY id ASC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];
      const festivals = allowedModules.has('Festivals')
        ? (await client.query(
            `SELECT id, title, festival_date, status FROM festivals
             WHERE temple_id = $1 AND title ILIKE $2
             ORDER BY festival_date ASC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];
      const staff = allowedModules.has('Settings & RBAC')
        ? (await client.query(
            `SELECT id, full_name, role, email FROM users
             WHERE temple_id = $1 AND role != 'devotee' AND (full_name ILIKE $2 OR email ILIKE $2 OR role ILIKE $2)
             ORDER BY id ASC LIMIT 5`,
            [templeId, like]
          )).rows
        : [];

      return { devotees, bookings, receipts, poojas, festivals, staff };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };

// Notification Centre & Per-User Preferences (backed by migration 0008 Communications rows)
router.get('/admin/notifications', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const userId = req.user.id;
    const pool = await getPgPool();

    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      // Seed initial real notifications from latest events if table is empty for this temple
      const existingCount = await client.query(
        `SELECT COUNT(*)::int AS count FROM admin_notifications WHERE temple_id = $1`,
        [templeId]
      );
      if (existingCount.rows[0].count === 0) {
        const latestBooking = await client.query(`SELECT booking_code, devotee_name, service_name FROM bookings WHERE temple_id = $1 ORDER BY id DESC LIMIT 1`, [templeId]);
        const latestMsg = await client.query(`SELECT devotee_name, subject FROM seva_messages WHERE temple_id = $1 AND status = 'open' ORDER BY id DESC LIMIT 1`, [templeId]);
        const latestDonation = await client.query(`SELECT receipt_no, donor_name, amount FROM donations WHERE temple_id = $1 AND status = 'completed' ORDER BY id DESC LIMIT 1`, [templeId]);
        if (latestBooking.rows[0]) {
          const b = latestBooking.rows[0];
          await client.query(
            `INSERT INTO admin_notifications (temple_id, type, title, body, link) VALUES ($1, 'new_booking', $2, $3, '/admin/bookings')`,
            [templeId, `Booking ${b.booking_code}`, `${b.devotee_name} • ${b.service_name}`]
          );
        }
        if (latestMsg.rows[0]) {
          const m = latestMsg.rows[0];
          await client.query(
            `INSERT INTO admin_notifications (temple_id, type, title, body, link) VALUES ($1, 'query', $2, $3, '/admin/communications')`,
            [templeId, `Devotee Query: ${m.subject}`, `From ${m.devotee_name}`]
          );
        }
        if (latestDonation.rows[0]) {
          const d = latestDonation.rows[0];
          await client.query(
            `INSERT INTO admin_notifications (temple_id, type, title, body, link) VALUES ($1, 'payment', $2, $3, '/admin/finance')`,
            [templeId, `Donation ${d.receipt_no}`, `${d.donor_name} • ₹${d.amount}`]
          );
        }
      }

      const notifsRes = await client.query(
        `SELECT * FROM admin_notifications WHERE temple_id = $1 ORDER BY is_read ASC, created_at DESC LIMIT 20`,
        [templeId]
      );
      const prefsRes = userId
        ? await client.query(`SELECT * FROM user_notification_prefs WHERE user_id = $1`, [userId])
        : { rows: [] };

      const prefs = prefsRes.rows[0] || {
        user_id: userId,
        new_booking: true,
        payment: true,
        query: true,
        low_stock: true,
        approval: true,
      };

      const filtered = notifsRes.rows.filter((n) => prefs[n.type] !== false);
      const unreadCount = filtered.filter((n) => !n.is_read).length;

      return { notifications: filtered, unreadCount, prefs };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.patch('/admin/notifications/:id/read', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(404).json(NOT_FOUND_BODY);
    }
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE admin_notifications SET is_read = TRUE WHERE id = $1 AND temple_id = $2 RETURNING *`,
        [notifId, req.templeId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json(NOT_FOUND_BODY);
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/admin/notifications/read-all', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    await withTenantContext(pool, tenantContextFromReq(req), (client) =>
      client.query(`UPDATE admin_notifications SET is_read = TRUE WHERE temple_id = $1`, [req.templeId])
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.put('/admin/notifications/preferences', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    if (!req.user.id) {
      return res.status(400).json({ error: 'Valid user ID required' });
    }
    const { new_booking = true, payment = true, query: qPref = true, low_stock = true, approval = true } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO user_notification_prefs (user_id, new_booking, payment, query, low_stock, approval, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           new_booking = EXCLUDED.new_booking,
           payment = EXCLUDED.payment,
           query = EXCLUDED.query,
           low_stock = EXCLUDED.low_stock,
           approval = EXCLUDED.approval,
           updated_at = NOW()
         RETURNING *`,
        [req.user.id, Boolean(new_booking), Boolean(payment), Boolean(qPref), Boolean(low_stock), Boolean(approval)]
      );
      return rows[0];
    });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Poojas & Services (Public read; devotee RLS scope)
router.get('/services', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json({ error: 'Temple not found' });
    const { category } = req.query;
    const rows = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        let sql = `SELECT * FROM poojas_services WHERE temple_id = $1`;
        const params = [meta.id];
        if (category && category !== 'All') {
          sql += ` AND category = $2`;
          params.push(category);
        }
        sql += ` ORDER BY id ASC`;
        const r = await client.query(sql, params);
        return r.rows;
      }
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

function isValidIsoDateString(raw) {
  const str = String(raw || '').trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function addDaysIso(dateStr, offset) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

// Public/devotee live slot availability (zero PII; reads poojas_services + temples + seva_slots only)
router.get('/services/slot-availability', async (req, res, next) => {
  try {
    const rawServiceId = req.query.serviceId;
    const serviceId = parsePositiveInt(rawServiceId);
    if (!serviceId) {
      return res.status(400).json({ error: 'Valid positive integer serviceId is required', code: 'INVALID_SERVICE_ID' });
    }

    const startDate = String(req.query.date || '').trim();
    if (!isValidIsoDateString(startDate)) {
      return res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required', code: 'INVALID_DATE' });
    }

    let days = 1;
    if (req.query.days !== undefined && req.query.days !== null && req.query.days !== '') {
      const parsedDays = Number(req.query.days);
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 7) {
        return res.status(400).json({ error: 'days must be an integer between 1 and 7', code: 'INVALID_DAYS' });
      }
      days = parsedDays;
    }

    const pool = await getPgPool();
    const rawTempleId = req.query.templeId;
    const rawSlug = typeof req.query.slug === 'string' ? req.query.slug.trim() : '';

    let meta = null;
    if (rawSlug) {
      const slugRes = await pool.query(`SELECT * FROM public.public_lookup_temple_by_slug($1)`, [rawSlug]);
      const slugRow = slugRes.rows[0];
      if (!slugRow) return res.status(404).json(NOT_FOUND_BODY);
      if (rawTempleId !== undefined && rawTempleId !== null && rawTempleId !== '') {
        if (parsePositiveInt(rawTempleId) !== slugRow.id) {
          return res.status(404).json(NOT_FOUND_BODY);
        }
      }
      meta = await resolvePublicTemple(pool, slugRow.id);
    } else {
      meta = await resolvePublicTemple(pool, rawTempleId);
    }
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const endDate = addDaysIso(startDate, days - 1);

    const payload = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const svcRes = await client.query(
          `SELECT id, name, schedule_slots
           FROM poojas_services
           WHERE id = $1 AND temple_id = $2 AND is_active = TRUE
           LIMIT 1`,
          [serviceId, meta.id]
        );
        const svc = svcRes.rows[0];
        if (!svc) return null;

        const templeRes = await client.query(
          `SELECT temple_settings FROM temples WHERE id = $1 LIMIT 1`,
          [meta.id]
        );
        const rawCap = templeRes.rows[0]?.temple_settings?.booking_rules?.default_slot_capacity;
        const defaultCap =
          typeof rawCap === 'string' || typeof rawCap === 'number'
            ? /^[0-9]+$/.test(String(rawCap).trim())
              ? Math.max(1, Number(String(rawCap).trim()))
              : 10
            : 10;

        const slotsRes = await client.query(
          `SELECT slot_date, slot_label, capacity, booked_count
           FROM seva_slots
           WHERE temple_id = $1 AND pooja_id = $2
             AND slot_date BETWEEN $3::date AND $4::date
           ORDER BY slot_date ASC, slot_label ASC`,
          [meta.id, serviceId, startDate, endDate]
        );

        const baseLabels = Array.isArray(svc.schedule_slots)
          ? [...new Set(svc.schedule_slots.map((s) => String(s || '').trim()).filter(Boolean))]
          : [];
        const normalizedBase = baseLabels.length > 0 ? baseLabels : ['default'];

        const byDate = new Map();
        for (const r of slotsRes.rows) {
          const dStr = toIsoDateOnly(r.slot_date);
          if (!byDate.has(dStr)) byDate.set(dStr, new Map());
          byDate.get(dStr).set(String(r.slot_label || '').trim() || 'default', r);
        }

        const buildDateSlots = (dStr) => {
          const rowMap = byDate.get(dStr) || new Map();
          const orderedLabels = [...normalizedBase];
          for (const extraLabel of rowMap.keys()) {
            if (!orderedLabels.includes(extraLabel)) orderedLabels.push(extraLabel);
          }
          return orderedLabels.map((label) => {
            const row = rowMap.get(label);
            const bookedCount = Number(row?.booked_count || 0);
            const capacity = row ? Math.max(bookedCount, defaultCap) : defaultCap;
            const remaining = Math.max(0, capacity - bookedCount);
            return {
              slot_label: label,
              capacity,
              booked_count: bookedCount,
              remaining,
              sold_out: remaining === 0,
            };
          });
        };

        if (days === 1) {
          return {
            temple_id: meta.id,
            service_id: serviceId,
            date: startDate,
            default_slot_capacity: defaultCap,
            slots: buildDateSlots(startDate),
          };
        }

        const dates = [];
        for (let i = 0; i < days; i++) {
          const dStr = addDaysIso(startDate, i);
          dates.push({ date: dStr, slots: buildDateSlots(dStr) });
        }
        return {
          temple_id: meta.id,
          service_id: serviceId,
          date: startDate,
          days,
          default_slot_capacity: defaultCap,
          dates,
          slots: dates[0]?.slots || [],
        };
      }
    );

    if (!payload) return res.status(404).json(NOT_FOUND_BODY);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.post('/services', requireAuth, enforceTenantScope, requireAdminPermission('Poojas & Services', 'create'), async (req, res, next) => {
  try {
    const { name, category = 'Daily Seva', deity, duration_mins = 30, price, description, schedule_slots } = req.body;
    const temple_id = req.templeId;
    if (!name || price === undefined) return res.status(400).json({ error: 'Service name and price are required' });
    const slots = Array.isArray(schedule_slots) ? JSON.stringify(schedule_slots) : JSON.stringify(['07:00 AM', '06:00 PM']);
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const quota = await checkQuota(temple_id, 'max_services', { client });
      if (!quota.allowed) return { status: 403, body: { error: quota.message } };
      const { rows } = await client.query(
        `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, description, schedule_slots)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING *`,
        [temple_id, name, category, deity || 'Main Sanctum', duration_mins, price, description || '', slots]
      );
      return { status: 201, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.patch('/services/:id', requireAuth, enforceTenantScope, requireAdminPermission('Poojas & Services', 'edit'), async (req, res, next) => {
  try {
    const { is_active, price, name, category, duration_mins } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE poojas_services
         SET is_active = COALESCE($1, is_active),
             price = COALESCE($2, price),
             name = COALESCE($3, name),
             category = COALESCE($4, category),
             duration_mins = COALESCE($5, duration_mins)
         WHERE id = $6 AND temple_id = $7 RETURNING *`,
        [is_active, price, name, category, duration_mins, req.params.id, req.templeId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Service not found' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Devotees
router.get('/devotees', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { q } = req.query;
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT * FROM devotees WHERE temple_id = $1`;
      const params = [templeId];
      if (q) {
        sql += ` AND (full_name ILIKE $2 OR phone ILIKE $2 OR gotra ILIKE $2)`;
        params.push(`%${q}%`);
      }
      sql += ` ORDER BY id DESC`;
      const r = await client.query(sql, params);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/devotees', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'create'), async (req, res, next) => {
  try {
    const { full_name, phone, email, gotra, nakshatra, rashi, preferred_language = 'en', notes } = req.body;
    const temple_id = req.templeId;
    if (!full_name || !phone) return res.status(400).json({ error: 'Full name and phone are required' });
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const quota = await checkQuota(temple_id, 'max_devotees', { client });
      if (!quota.allowed) return { status: 403, body: { error: quota.message } };
      const { rows } = await client.query(
        `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, rashi, preferred_language, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [temple_id, full_name, phone, email || null, gotra || null, nakshatra || null, rashi || null, preferred_language, notes || null]
      );
      return { status: 201, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Bookings Slot Availability (live capacity)
router.get('/bookings/slot-availability', requireAuth, enforceTenantScope, requireAdminPermission('Bookings', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const serviceId = req.query.serviceId ? Number(req.query.serviceId) : null;
    const pool = await getPgPool();

    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(`SELECT * FROM temples WHERE id = $1 LIMIT 1`, [templeId]);
      const bRes = serviceId
        ? await client.query(
            `SELECT time_slot, COALESCE(SUM(quantity), 0)::int AS booked
             FROM bookings
             WHERE temple_id = $1 AND booking_date = $2 AND service_id = $3 AND status NOT IN ('cancelled', 'waitlist', 'no_show')
             GROUP BY time_slot`,
            [templeId, date, serviceId]
          )
        : await client.query(
            `SELECT time_slot, COALESCE(SUM(quantity), 0)::int AS booked
             FROM bookings
             WHERE temple_id = $1 AND booking_date = $2 AND status NOT IN ('cancelled', 'waitlist', 'no_show')
             GROUP BY time_slot`,
            [templeId, date]
          );

      const merged = tRes.rows[0] ? buildMergedTempleSettings(tRes.rows[0]) : null;
      const capacity = Number(merged?.booking_rules?.default_slot_capacity || 10);
      const slots = {};
      for (const r of bRes.rows) {
        slots[r.time_slot] = r.booked;
      }
      return { date, capacity, slots };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Barcode / QR booking lookup
router.get('/bookings/lookup', requireAuth, enforceTenantScope, requireAdminPermission('Bookings', 'view'), async (req, res, next) => {
  try {
    const code = String(req.query.code || '').trim();
    if (!code) return res.status(400).json({ error: 'Booking code is required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `SELECT * FROM bookings WHERE temple_id = $1 AND UPPER(booking_code) = UPPER($2) LIMIT 1`,
        [req.templeId, code]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: `Booking ${code} not found` });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Bookings
router.get('/bookings', requireAuth, enforceTenantScope, requireModule('bookings'), requireAdminPermission('Bookings', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { status, date } = req.query;
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT * FROM bookings WHERE temple_id = $1`;
      const params = [templeId];
      if (status && status !== 'all') {
        params.push(status);
        sql += ` AND status = $${params.length}`;
      }
      if (date) {
        params.push(date);
        sql += ` AND booking_date = $${params.length}`;
      }
      sql += ` ORDER BY booking_date DESC, id DESC`;
      const r = await client.query(sql, params);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

const SERVER_DERIVED_FINANCIAL_FIELDS = [
  'amount',
  'total_amount',
  'totalAmount',
  'unit_price',
  'unitPrice',
  'price',
  'tax_amount',
  'taxAmount',
  'discount_amount',
  'discountAmount',
  'paid_amount',
  'paidAmount',
];

const BOOKING_STAFF_ROLES = new Set([
  'temple_admin',
  'accountant',
  'counter_staff',
  'event_lead',
  'priest_coordinator',
]);

function findForbiddenPriceFields(body) {
  if (!body || typeof body !== 'object') return [];
  return SERVER_DERIVED_FINANCIAL_FIELDS.filter(
    (field) => Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined && body[field] !== null
  );
}

router.post('/bookings', requireAuth, blockFinanceDuringImpersonation, async (req, res, next) => {
  const forbiddenFields = findForbiddenPriceFields(req.body);
  if (forbiddenFields.length > 0) {
    return res.status(422).json({
      error: `Pricing and financial totals are computed server-side: ${forbiddenFields.join(', ')}`,
      code: 'SERVER_DERIVED_FIELD',
    });
  }

  const role = req.user.role;
  const isDirectPlatform = ['super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor'].includes(role) && !req.user.impersonated_by;
  if (isDirectPlatform) {
    return res.status(403).json({
      error: 'Direct platform writes to tenant routes are forbidden. Use an approved support grant.',
      code: 'PLATFORM_DIRECT_WRITE_FORBIDDEN',
    });
  }
  const isDevotee = role === 'devotee';
  if (!isDevotee && !BOOKING_STAFF_ROLES.has(role)) {
    return res.status(403).json({ error: 'Insufficient permissions to create booking' });
  }

  const bodyTempleId = req.body?.temple_id !== undefined ? Number(req.body.temple_id) : null;
  const temple_id = isDevotee
    ? Number(bodyTempleId || req.user.temple_id || 1)
    : Number(req.user.temple_id);

  if (!isDevotee && bodyTempleId !== null && bodyTempleId !== temple_id) {
    return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
  }
  if (!Number.isInteger(temple_id) || temple_id <= 0) {
    return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
  }

  const {
    devotee_id,
    devotee_name,
    devotee_phone,
    gotra,
    nakshatra,
    service_id,
    service_name,
    booking_date,
    time_slot,
    priest_name = 'Pt. Subramanian Shastri',
    payment_mode = 'UPI',
    payment_split = null,
    quantity = 1,
    family_members = [],
    channel = isDevotee ? 'online' : 'counter',
    allow_waitlist = false,
    sankalpa_notes,
  } = req.body || {};

  if (!devotee_name || !devotee_phone || (!service_id && !service_name) || !booking_date || !time_slot) {
    return res.status(400).json({ error: 'Missing required booking fields' });
  }

  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
    return res.status(422).json({ error: 'quantity must be an integer between 1 and 100' });
  }

  const pgPool = await getPgPool();
  try {
    let orgId = req.organizationId ?? req.user.organization_id ?? null;
    if (isDevotee) {
      const meta = await resolvePublicTemple(pgPool, temple_id);
      if (!meta) {
        return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
      }
      orgId = meta.organization_id;
    }

    const result = await withTenantContext(
      pgPool,
      tenantContextFromReq(req, { templeId: temple_id, orgId }),
      async (client) => {
        const quota = await checkQuota(temple_id, 'max_monthly_bookings', { client });
        if (!quota.allowed) return { status: 403, body: { error: quota.message } };

        const templeRes = await client.query(`SELECT * FROM temples WHERE id = $1 LIMIT 1`, [temple_id]);
        const templeRow = templeRes.rows[0];
        if (!templeRow) {
          return { status: 404, body: { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' } };
        }

        // Derive authoritative price strictly from poojas_services in DB (scoped to temple_id).
        const svcRes = service_id
          ? await client.query(
              `SELECT id, name, price FROM poojas_services WHERE id = $1 AND temple_id = $2 AND is_active = TRUE LIMIT 1`,
              [Number(service_id), temple_id]
            )
          : await client.query(
              `SELECT id, name, price FROM poojas_services WHERE name = $1 AND temple_id = $2 AND is_active = TRUE LIMIT 1`,
              [service_name, temple_id]
            );
        const serviceRow = svcRes.rows[0];
        if (!serviceRow) {
          return { status: 404, body: { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' } };
        }

        const mergedSettings = buildMergedTempleSettings(templeRow);
        const rules = mergedSettings?.booking_rules || {
          advance_window_days: 30,
          booking_code_format: 'BK-{YYYY}-{SEQ}',
          default_slot_capacity: 10,
          capacity_enforcement: true,
        };

        // Enforce advance booking window
        const advDays = Number(rules.advance_window_days || 30);
        const todayUtc = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
        const targetUtc = new Date(String(booking_date).slice(0, 10) + 'T00:00:00Z');
        const diffDays = Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
        if (diffDays < 0) {
          return { status: 400, body: { error: 'Booking date cannot be in the past.' } };
        }
        if (diffDays > advDays) {
          return {
            status: 400,
            body: { error: `Bookings can only be made up to ${advDays} days in advance.` },
          };
        }

        // Pre-payment safety: always start in 'pending' until payment verification completes.
        let finalStatus = 'pending';

        const cap = Number(rules.default_slot_capacity || 10);
        if (rules.capacity_enforcement) {
          const slotRes = await client.query(
            `SELECT public.reserve_seva_slot($1, $2, $3::date, $4, $5) AS new_booked`,
            [temple_id, serviceRow.id, booking_date, time_slot, qty]
          );
          if (slotRes.rows[0]?.new_booked === null || slotRes.rows[0]?.new_booked === undefined) {
            if (rules.waitlist_enabled && allow_waitlist) {
              finalStatus = 'waitlist';
            } else {
              return {
                status: 409,
                body: { error: `Slot capacity reached (max ${cap}) for ${serviceRow.name} at ${time_slot}.` },
              };
            }
          }
        }

        // Exact integer-paise calculation to avoid floating-point drift.
        const unitPaise = Math.round(Number(serviceRow.price) * 100);
        const totalPaise = unitPaise * qty;
        const netAmount = (totalPaise / 100).toFixed(2);

        const seq = Math.floor(1000 + Math.random() * 9000);
        const codeFormat = rules.booking_code_format || 'BK-{YYYY}-{SEQ}';
        const code = codeFormat
          .replace('{YYYY}', String(new Date().getFullYear()))
          .replace('{SEQ}', String(seq));

        const safeDevoteeId = isDevotee ? null : devotee_id || null;
        let safeDevoteeUserId = null;
        if (isDevotee) {
          // Never trust client-supplied devotee_user_id for devotee callers.
          safeDevoteeUserId = req.user.id;
        } else if (
          req.body?.devotee_user_id !== undefined &&
          req.body?.devotee_user_id !== null &&
          req.body?.devotee_user_id !== ''
        ) {
          const parsedDevUserId = Number(req.body.devotee_user_id);
          if (!Number.isInteger(parsedDevUserId) || parsedDevUserId <= 0) {
            return { status: 400, body: { error: 'devotee_user_id must be a positive integer' } };
          }
          const duRes = await client.query(
            `SELECT id FROM users WHERE id = $1 AND temple_id = $2 AND role = 'devotee' LIMIT 1`,
            [parsedDevUserId, temple_id]
          );
          if (!duRes.rows[0]) {
            return { status: 404, body: { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' } };
          }
          safeDevoteeUserId = duRes.rows[0].id;
        }

        const { rows } = await client.query(
          `INSERT INTO bookings (
            temple_id, booking_code, devotee_id, devotee_user_id, devotee_name, devotee_phone, gotra, nakshatra,
            service_id, service_name, booking_date, time_slot, priest_name, payment_mode, payment_split,
            amount, quantity, family_members, discount_amount, discount_reason, channel, created_by_user_id,
            payment_expires_at, status, sankalpa_notes
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18::jsonb,0,NULL,$19,$20,NOW() + INTERVAL '10 minutes',$21,$22) RETURNING *`,
          [
            temple_id,
            code,
            safeDevoteeId,
            safeDevoteeUserId,
            devotee_name,
            devotee_phone,
            gotra || null,
            nakshatra || null,
            serviceRow.id,
            serviceRow.name,
            booking_date,
            time_slot,
            priest_name,
            payment_split ? 'Split' : payment_mode,
            payment_split ? JSON.stringify(payment_split) : null,
            netAmount,
            qty,
            JSON.stringify(Array.isArray(family_members) ? family_members : []),
            channel,
            req.user.id,
            finalStatus,
            sankalpa_notes || null,
          ]
        );

        const booking = rows[0];

        // Do NOT post ledger_entries or issue a confirmed receipt on creation (stays pending).
        const confirmWaEnabled = mergedSettings?.notifications?.events?.booking_confirm?.whatsapp ?? true;
        const preview = `Namaste ${devotee_name}! Your ${serviceRow.name} (${code}) on ${booking_date} at ${time_slot} is ${finalStatus}.${gotra ? ` Gotra: ${gotra}.` : ''}`;
        if (confirmWaEnabled) {
          await client.query(
            `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
             VALUES ($1, $2, $3, 'WhatsApp', 'pooja_booking_pending', $4, 'queued')`,
            [temple_id, devotee_name, String(devotee_phone).slice(0, 30), preview]
          );
        }

        return {
          status: 201,
          body: {
            booking,
            notificationPreview: preview,
            notificationSent: false,
            receiptMeta: {
              templeName: templeRow?.name || 'Sri Kapaleeshwarar Temple',
              templeNameLocal: templeRow?.name_local || '',
              address: templeRow?.address || '',
              phone: templeRow?.phone || '',
              templateLang: mergedSettings?.receipts_tax?.receipt_template_lang || 'bilingual',
            },
          },
        };
      }
    );

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

const SLOT_RELEASING_STATUSES = new Set(['cancelled', 'no_show', 'waitlist']);
const isSlotHoldingStatus = (st) => Boolean(st) && !SLOT_RELEASING_STATUSES.has(st);

router.patch('/bookings/:id/status', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireModule('bookings'), requireAdminPermission('Bookings', 'edit'), async (req, res, next) => {
  try {
    const { status, refund_amount = 0, refund_reason = '' } = req.body || {};
    const refundCheck = parseNonNegativePaise(refund_amount, 'refund_amount');
    if (!refundCheck.ok) {
      return res.status(422).json({ error: refundCheck.error, code: 'INVALID_AMOUNT' });
    }
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(
        `SELECT * FROM bookings WHERE id = $1 AND temple_id = $2 FOR UPDATE`,
        [req.params.id, req.templeId]
      );
      const oldBooking = oldRes.rows[0];
      if (!oldBooking) return { status: 404, body: { error: 'Booking not found' } };

      const maxRefundPaise = amountToPaise(oldBooking.amount || 0);
      if (refundCheck.paise > maxRefundPaise) {
        return {
          status: 422,
          body: {
            error: `refund_amount cannot exceed booking amount (${paiseToDecimal(maxRefundPaise)})`,
            code: 'REFUND_EXCEEDS_AMOUNT',
          },
        };
      }

      const wasHolding = isSlotHoldingStatus(oldBooking.status);
      const willHold = isSlotHoldingStatus(status);
      const qty = Math.max(1, Math.min(100, Number(oldBooking.quantity || 1)));

      if (wasHolding && !willHold && oldBooking.service_id && oldBooking.booking_date) {
        await client.query(
          `SELECT public.release_seva_slot($1, $2, $3::date, $4, $5)`,
          [req.templeId, oldBooking.service_id, oldBooking.booking_date, oldBooking.time_slot, qty]
        );
      } else if (!wasHolding && willHold && oldBooking.service_id && oldBooking.booking_date) {
        const slotRes = await client.query(
          `SELECT public.reserve_seva_slot($1, $2, $3::date, $4, $5) AS new_booked`,
          [req.templeId, oldBooking.service_id, oldBooking.booking_date, oldBooking.time_slot, qty]
        );
        if (slotRes.rows[0]?.new_booked === null || slotRes.rows[0]?.new_booked === undefined) {
          return {
            status: 409,
            body: { error: `Slot capacity reached for ${oldBooking.service_name} at ${oldBooking.time_slot}.` },
          };
        }
      }

      const refundDec = paiseToDecimal(refundCheck.paise);
      const { rows } = await client.query(
        `UPDATE bookings
         SET status = $1,
             refund_amount = COALESCE($2, refund_amount),
             refund_reason = COALESCE(NULLIF($3, ''), refund_reason)
         WHERE id = $4 AND temple_id = $5 RETURNING *`,
        [status, refundDec, String(refund_reason || ''), req.params.id, req.templeId]
      );
      const updated = rows[0];

      await writeAuditLog(
        req,
        {
          action: 'booking.status_updated',
          entityType: 'booking',
          entityId: String(updated.id),
          templeId: req.templeId,
          oldValue: { status: oldBooking.status },
          newValue: { status: updated.status, refund_amount: updated.refund_amount, refund_reason: updated.refund_reason },
        },
        { client, rethrow: true }
      );

      // Waitlist auto-notify on cancellation
      let waitlistNotified = null;
      if (status === 'cancelled') {
        const wlRes = await client.query(
          `SELECT * FROM bookings
           WHERE temple_id = $1 AND booking_date = $2 AND time_slot = $3 AND service_name = $4 AND status = 'waitlist'
           ORDER BY id ASC LIMIT 1`,
          [req.templeId, updated.booking_date, updated.time_slot, updated.service_name]
        );
        if (wlRes.rows[0]) {
          const wl = wlRes.rows[0];
          const msg = `Slot opened! ${wl.devotee_name}, your waitlisted ${wl.service_name} (${wl.booking_code}) at ${wl.time_slot} is now available.`;
          await client.query(
            `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
             VALUES ($1, $2, $3, 'WhatsApp', 'waitlist_slot_opened', $4, 'delivered')`,
            [req.templeId, wl.devotee_name, String(wl.devotee_phone || '').slice(0, 30), msg]
          );
          waitlistNotified = wl.booking_code;
        }
      }
      return { status: 200, body: { ...updated, waitlistNotified } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

function toIsoDateOnly(val) {
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val || '').slice(0, 10);
}

function compareSlotOps(a, b) {
  if (a.serviceId !== b.serviceId) return a.serviceId - b.serviceId;
  if (a.slotDate !== b.slotDate) return a.slotDate.localeCompare(b.slotDate);
  return a.slotLabel.localeCompare(b.slotLabel);
}

router.patch('/bookings/:id/reschedule', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireModule('bookings'), requireAdminPermission('Bookings', 'edit'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(404).json(NOT_FOUND_BODY);
    }
    const { booking_date, time_slot } = req.body || {};
    if (!booking_date || !time_slot) return res.status(400).json({ error: 'New date and time slot required' });
    const newDate = String(booking_date).slice(0, 10);
    const newSlot = String(time_slot).trim() || 'default';

    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(
        `SELECT * FROM bookings WHERE id = $1 AND temple_id = $2 FOR UPDATE`,
        [bookingId, req.templeId]
      );
      const oldBooking = oldRes.rows[0];
      if (!oldBooking) return null;

      const oldDate = toIsoDateOnly(oldBooking.booking_date);
      const oldSlot = String(oldBooking.time_slot || '').trim() || 'default';
      const slotChanged = oldDate !== newDate || oldSlot !== newSlot;

      if (slotChanged && isSlotHoldingStatus(oldBooking.status) && oldBooking.service_id) {
        const qty = Math.max(1, Math.min(100, Number(oldBooking.quantity || 1)));
        // Canonical lock order prevents 40P01 deadlocks when two reschedules swap slots.
        const ops = [
          { kind: 'release', serviceId: oldBooking.service_id, slotDate: oldDate, slotLabel: oldSlot, qty },
          { kind: 'reserve', serviceId: oldBooking.service_id, slotDate: newDate, slotLabel: newSlot, qty },
        ].sort(compareSlotOps);

        for (const op of ops) {
          if (op.kind === 'release') {
            await client.query(
              `SELECT public.release_seva_slot($1, $2, $3::date, $4, $5)`,
              [req.templeId, op.serviceId, op.slotDate, op.slotLabel, op.qty]
            );
          } else {
            const slotRes = await client.query(
              `SELECT public.reserve_seva_slot($1, $2, $3::date, $4, $5) AS new_booked`,
              [req.templeId, op.serviceId, op.slotDate, op.slotLabel, op.qty]
            );
            if (slotRes.rows[0]?.new_booked === null || slotRes.rows[0]?.new_booked === undefined) {
              const conflictErr = new Error(`Slot capacity reached for ${oldBooking.service_name} at ${newSlot}.`);
              conflictErr.status = 409;
              throw conflictErr;
            }
          }
        }
      }

      const prev = { booking_date: oldBooking.booking_date, time_slot: oldBooking.time_slot };
      const { rows } = await client.query(
        `UPDATE bookings SET booking_date = $1, time_slot = $2, rescheduled_from = $3::jsonb WHERE id = $4 AND temple_id = $5 RETURNING *`,
        [newDate, newSlot, JSON.stringify(prev), bookingId, req.templeId]
      );
      await writeAuditLog(
        req,
        {
          action: 'booking.rescheduled',
          entityType: 'booking',
          entityId: String(bookingId),
          templeId: req.templeId,
          oldValue: prev,
          newValue: { booking_date: newDate, time_slot: newSlot },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json(NOT_FOUND_BODY);
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.patch('/bookings/:id/assign-priest', requireAuth, enforceTenantScope, requireModule('bookings'), requireAdminPermission('Bookings', 'edit'), async (req, res, next) => {
  try {
    const { priest_name } = req.body;
    if (!priest_name) return res.status(400).json({ error: 'Priest name required' });
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const targetRes = await client.query(`SELECT * FROM bookings WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
      const target = targetRes.rows[0];
      if (!target) return null;

      const conflictRes = await client.query(
        `SELECT booking_code, service_name FROM bookings
         WHERE temple_id = $1 AND booking_date = $2 AND time_slot = $3 AND priest_name = $4 AND id != $5 AND status NOT IN ('cancelled', 'no_show')
         LIMIT 1`,
        [req.templeId, target.booking_date, target.time_slot, priest_name, target.id]
      );
      const conflictWarning = conflictRes.rows[0]
        ? `${priest_name} is already assigned to ${conflictRes.rows[0].service_name} (${conflictRes.rows[0].booking_code}) at ${target.time_slot}.`
        : null;

      const { rows } = await client.query(
        `UPDATE bookings SET priest_name = $1 WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [priest_name, req.params.id, req.templeId]
      );
      return { ...rows[0], conflictWarning };
    });
    if (!result) return res.status(404).json({ error: 'Booking not found' });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/bookings/bulk', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireModule('bookings'), requireAdminPermission('Bookings', 'edit'), async (req, res, next) => {
  try {
    const { ids = [], action } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'No booking IDs selected' });
    if (['confirmed', 'completed', 'cancelled', 'no_show'].includes(action)) {
      const pool = await getPgPool();
      const willHold = isSlotHoldingStatus(action);
      const outcome = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        const lockedRes = await client.query(
          `SELECT id, service_id, booking_date, time_slot, quantity, status, service_name
           FROM bookings
           WHERE temple_id = $1 AND id = ANY($2::int[])
           ORDER BY id ASC
           FOR UPDATE`,
          [req.templeId, ids]
        );
        // Execute slot mutations in canonical (service_id, slot_date, slot_label) order to prevent 40P01 deadlocks.
        const slotOps = [];
        for (const row of lockedRes.rows) {
          const wasHolding = isSlotHoldingStatus(row.status);
          const qty = Math.max(1, Math.min(100, Number(row.quantity || 1)));
          if (wasHolding && !willHold && row.service_id && row.booking_date) {
            slotOps.push({
              kind: 'release',
              serviceId: row.service_id,
              slotDate: toIsoDateOnly(row.booking_date),
              slotLabel: String(row.time_slot || '').trim() || 'default',
              qty,
              serviceName: row.service_name,
            });
          } else if (!wasHolding && willHold && row.service_id && row.booking_date) {
            slotOps.push({
              kind: 'reserve',
              serviceId: row.service_id,
              slotDate: toIsoDateOnly(row.booking_date),
              slotLabel: String(row.time_slot || '').trim() || 'default',
              qty,
              serviceName: row.service_name,
            });
          }
        }
        slotOps.sort(compareSlotOps);

        for (const op of slotOps) {
          if (op.kind === 'release') {
            await client.query(
              `SELECT public.release_seva_slot($1, $2, $3::date, $4, $5)`,
              [req.templeId, op.serviceId, op.slotDate, op.slotLabel, op.qty]
            );
          } else {
            const slotRes = await client.query(
              `SELECT public.reserve_seva_slot($1, $2, $3::date, $4, $5) AS new_booked`,
              [req.templeId, op.serviceId, op.slotDate, op.slotLabel, op.qty]
            );
            if (slotRes.rows[0]?.new_booked === null || slotRes.rows[0]?.new_booked === undefined) {
              const conflictErr = new Error(`Slot capacity reached for ${op.serviceName} at ${op.slotLabel}.`);
              conflictErr.status = 409;
              throw conflictErr;
            }
          }
        }
        const updIds = lockedRes.rows.map((r) => r.id);
        if (updIds.length > 0) {
          await client.query(
            `UPDATE bookings SET status = $1 WHERE temple_id = $2 AND id = ANY($3::int[])`,
            [action, req.templeId, updIds]
          );
        }
        return { status: 200, body: { updated: updIds.length, status: action } };
      });
      return res.status(outcome.status).json(outcome.body);
    }
    res.status(400).json({ error: 'Unsupported bulk action' });
  } catch (err) {
    next(err);
  }
});

// Counter Day-Close Summary, Lock & Finance Reopen
router.get('/counter/day-close', requireAuth, enforceTenantScope, requireCounterDayCloseAccess, async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const pool = await getPgPool();

    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const execQuery = (text, params) => client.query(text, params);
      const expected = await computeCounterDayCloseExpected(execQuery, templeId, date);
      const closeRes = await client.query(
        `SELECT * FROM counter_day_closes WHERE temple_id = $1 AND close_date = $2 ORDER BY id DESC LIMIT 1`,
        [templeId, date]
      );
      const pendingRes = await client.query(
        `SELECT c.*, u.full_name AS user_name
         FROM counter_day_closes c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.temple_id = $1 AND c.status = 'pending_approval'
         ORDER BY c.close_date DESC, c.id DESC LIMIT 25`,
        [templeId]
      );

      const dayClose = closeRes.rows[0] || null;
      const openingFloatPaise = amountToPaise(dayClose?.opening_float || 0);
      const totalPaise =
        expected.expectedCashPaise + expected.expectedUpiPaise + expected.expectedCardPaise;

      return {
        date,
        bookingsCount: expected.bookingsCount,
        donationsCount: expected.donationsCount,
        openingFloat: openingFloatPaise / 100,
        expectedCash: expected.expectedCashPaise / 100,
        expectedUpi: expected.expectedUpiPaise / 100,
        expectedCard: expected.expectedCardPaise / 100,
        expectedDrawerCash: (expected.expectedCashPaise + openingFloatPaise) / 100,
        totalExpected: totalPaise / 100,
        dayClose,
        pendingApprovals: pendingRes.rows,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/counter/day-close', requireAuth, enforceTenantScope, requireCounterDayCloseWriteAccess, blockFinanceDuringImpersonation, async (req, res, next) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const forbiddenFields = DAY_CLOSE_SERVER_DERIVED_FIELDS.filter(
    (field) => Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined && body[field] !== null
  );
  if (forbiddenFields.length > 0) {
    return res.status(422).json({
      error: `Expected totals and variance are computed server-side: ${forbiddenFields.join(', ')}`,
      code: 'SERVER_DERIVED_FIELD',
    });
  }

  const date = body.date ? String(body.date).trim() : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(422).json({ error: 'date must be in YYYY-MM-DD format', code: 'INVALID_DATE' });
  }

  const openingCheck = parseNonNegativePaise(body.opening_float, 'opening_float');
  if (!openingCheck.ok) {
    return res.status(422).json({ error: openingCheck.error, code: 'INVALID_AMOUNT' });
  }
  const countedRaw = body.counted_cash !== undefined ? body.counted_cash : body.actual_cash;
  const countedCheck = parseNonNegativePaise(countedRaw, 'counted_cash');
  if (!countedCheck.ok) {
    return res.status(422).json({ error: countedCheck.error, code: 'INVALID_AMOUNT' });
  }

  const varianceNote = typeof body.variance_note === 'string' ? body.variance_note : '';
  const templeId = req.templeId;

  const pgPool = await getPgPool();
  try {
    const row = await withTenantContext(pgPool, tenantContextFromReq(req), async (client) => {
      const expected = await computeCounterDayCloseExpected(
        (text, params) => client.query(text, params),
        templeId,
        date
      );

      // Exact integer-paise reconciliation: drawer variance = counted - (expected_cash + opening_float)
      const variancePaise = countedCheck.paise - (expected.expectedCashPaise + openingCheck.paise);
      const hasVariance = variancePaise !== 0;
      const status = hasVariance ? 'pending_approval' : 'locked';

      const openingFloatDec = paiseToDecimal(openingCheck.paise);
      const expCashDec = paiseToDecimal(expected.expectedCashPaise);
      const expUpiDec = paiseToDecimal(expected.expectedUpiPaise);
      const expCardDec = paiseToDecimal(expected.expectedCardPaise);
      const countedDec = paiseToDecimal(countedCheck.paise);
      const varianceDec = paiseToDecimal(variancePaise);

      const { rows } = await client.query(
        `INSERT INTO counter_day_closes (temple_id, close_date, user_id, user_email, opening_float, expected_cash, expected_upi, expected_card, counted_cash, variance, variance_note, status, approved_by, approved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, NULL)
         ON CONFLICT (temple_id, close_date, user_id) DO UPDATE SET
           opening_float = EXCLUDED.opening_float,
           expected_cash = EXCLUDED.expected_cash,
           expected_upi = EXCLUDED.expected_upi,
           expected_card = EXCLUDED.expected_card,
           counted_cash = EXCLUDED.counted_cash,
           variance = EXCLUDED.variance,
           variance_note = EXCLUDED.variance_note,
           status = EXCLUDED.status,
           approved_by = NULL,
           approved_at = NULL
         RETURNING *`,
        [templeId, date, req.user.id, req.user.email, openingFloatDec, expCashDec, expUpiDec, expCardDec, countedDec, varianceDec, varianceNote, status]
      );

      await writeAuditLog(
        req,
        {
          action: hasVariance ? 'counter.day_close_pending_approval' : 'counter.day_closed',
          entityType: 'counter_day_close',
          entityId: String(rows[0].id),
          templeId,
          newValue: {
            close_date: date,
            opening_float: openingFloatDec,
            expected_cash: expCashDec,
            expected_upi: expUpiDec,
            expected_card: expCardDec,
            counted_cash: countedDec,
            variance: varianceDec,
            status,
          },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });

    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/counter/day-close/:id/approve', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'approve'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const existing = await client.query(
        `SELECT * FROM counter_day_closes WHERE id = $1 AND temple_id = $2`,
        [req.params.id, req.templeId]
      );
      const dayClose = existing.rows[0];
      if (!dayClose) return { status: 404, body: { error: 'Day-close record not found' } };
      if (dayClose.status !== 'pending_approval') {
        return { status: 400, body: { error: 'No pending variance exception for this shift close' } };
      }
      if (String(dayClose.user_email || '').toLowerCase() === String(req.user.email || '').toLowerCase()) {
        return {
          status: 403,
          body: { error: 'Maker-checker violation: the user who closed the shift cannot approve its variance exception' },
        };
      }
      const { rows } = await client.query(
        `UPDATE counter_day_closes
         SET status = 'locked', approved_by = $1, approved_at = NOW()
         WHERE id = $2 AND temple_id = $3 AND status = 'pending_approval'
         RETURNING *`,
        [req.user.email, req.params.id, req.templeId]
      );
      if (!rows[0]) return { status: 409, body: { error: 'Day-close exception was already processed' } };
      await writeAuditLog(
        req,
        {
          action: 'counter.day_close_approved',
          entityType: 'counter_day_close',
          entityId: String(rows[0].id),
          templeId: req.templeId,
          oldValue: dayClose,
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return { status: 200, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.post('/counter/day-close/:id/reopen', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'approve'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE counter_day_closes SET status = 'reopened', reopened_by = $1, reopened_at = NOW() WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [req.user.email, req.params.id, req.templeId]
      );
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        {
          action: 'counter.day_reopened',
          entityType: 'counter_day_close',
          entityId: String(rows[0].id),
          templeId: req.templeId,
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Day-close record not found' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Send booking reminder (respects notifications.events.booking_reminder.whatsapp)
router.post('/bookings/:id/remind', requireAuth, enforceTenantScope, requireModule('bookings'), requireAdminPermission('Bookings', 'edit'), async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) return res.status(404).json(NOT_FOUND_BODY);

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const bRes = await client.query(`SELECT * FROM bookings WHERE id = $1 AND temple_id = $2`, [bookingId, req.templeId]);
      const tRes = await client.query(`SELECT * FROM temples WHERE id = $1`, [req.templeId]);
      const booking = bRes.rows[0];
      if (!booking) return null;

      const merged = tRes.rows[0] ? buildMergedTempleSettings(tRes.rows[0]) : null;
      const waEnabled = merged?.notifications?.events?.booking_reminder?.whatsapp ?? true;
      if (!waEnabled) {
        return {
          sent: false,
          skipped: true,
          reason: 'WhatsApp channel is disabled for booking reminders in Settings.',
        };
      }

      const preview = `Reminder: ${booking.devotee_name}, your ${booking.service_name} (${booking.booking_code}) is on ${new Date(booking.booking_date).toISOString().slice(0, 10)} at ${booking.time_slot}.`;
      await client.query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'WhatsApp', 'booking_reminder', $4, 'delivered')`,
        [req.templeId, booking.devotee_name, String(booking.devotee_phone || '').slice(0, 30), preview]
      );
      return { sent: true, preview };
    });
    if (!result) return res.status(404).json(NOT_FOUND_BODY);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Donations
router.get('/donations', requireAuth, enforceTenantScope, requireAdminPermission('Donations', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`SELECT * FROM donations WHERE temple_id = $1 ORDER BY created_at DESC`, [templeId]);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/**
 * Serializes per-temple sequential donation receipt allocation inside the
 * active transaction so concurrent counter POST /donations and online
 * PATCH /donations/:id/status confirmations cannot collide on receipt_no (23505).
 */
async function allocateDonationReceiptNumber(client, templeId) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('donation_receipt:' || $1::text))`, [templeId]);
  const templeRes = await client.query(`SELECT * FROM temples WHERE id = $1 FOR UPDATE`, [templeId]);
  const templeRow = templeRes.rows[0];
  if (!templeRow) return null;

  const mergedSettings = buildMergedTempleSettings(templeRow);
  const rt = mergedSettings?.receipts_tax || {
    receipt_prefix: 'TMP',
    next_receipt_number: 1001,
    receipt_template_lang: 'bilingual',
  };
  const prefix = String(rt.receipt_prefix || 'TMP').trim().toUpperCase();
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const maxRes = await client.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(receipt_no FROM '[0-9]+$') AS INTEGER)), 0) AS max_seq
     FROM donations
     WHERE receipt_no LIKE $1 AND receipt_no ~ ('^' || $2 || '-[0-9]+$')`,
    [`${prefix}-%`, escapedPrefix]
  );
  const maxExisting = Number(maxRes.rows[0]?.max_seq || 0);
  const cfgNum = Number(rt.next_receipt_number || 1001);
  const seqNum = Math.max(cfgNum, maxExisting + 1);
  const receiptNo = `${prefix}-${seqNum}`;

  const nextStored = { ...(templeRow.temple_settings || {}) };
  nextStored.receipts_tax = { ...(nextStored.receipts_tax || {}), receipt_prefix: prefix, next_receipt_number: seqNum + 1 };
  const nextRt = { ...(templeRow.receipt_tax_settings || {}), receipt_prefix: prefix, next_receipt_number: seqNum + 1 };
  await client.query(
    `UPDATE temples SET temple_settings = $1::jsonb, receipt_tax_settings = $2::jsonb WHERE id = $3`,
    [JSON.stringify(nextStored), JSON.stringify(nextRt), templeId]
  );

  return { receiptNo, templeRow, rt, prefix };
}

router.post('/donations', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Donations', 'create'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const {
      devotee_id = null,
      festival_id = null,
      donor_name,
      donor_phone,
      donor_email,
      cause = 'Daily Annadhanam',
      amount,
      payment_method = 'UPI',
      is_80g = true,
      is_anonymous = false,
      show_on_donor_wall = false,
      sponsor_date = null,
      message,
    } = req.body || {};

    if (!donor_name && !is_anonymous) {
      return res.status(400).json({ error: 'Donor name and valid amount are required' });
    }
    const amtCheck = parseNonNegativePaise(amount, 'amount');
    if (!amtCheck.ok || amtCheck.paise <= 0) {
      return res.status(400).json({ error: 'Donor name and valid positive amount are required' });
    }
    const amountDec = paiseToDecimal(amtCheck.paise);
    const finalDonorName = is_anonymous ? 'Anonymous Devotee' : String(donor_name).trim();

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const alloc = await allocateDonationReceiptNumber(client, templeId);
      if (!alloc) return { status: 404, body: NOT_FOUND_BODY };
      const { receiptNo, templeRow, rt } = alloc;

      let safeDevoteeUserId = null;
      if (
        req.body?.devotee_user_id !== undefined &&
        req.body?.devotee_user_id !== null &&
        req.body?.devotee_user_id !== ''
      ) {
        const parsedDevUserId = Number(req.body.devotee_user_id);
        if (!Number.isInteger(parsedDevUserId) || parsedDevUserId <= 0) {
          return { status: 400, body: { error: 'devotee_user_id must be a positive integer' } };
        }
        const duRes = await client.query(
          `SELECT id FROM users WHERE id = $1 AND temple_id = $2 AND role = 'devotee' LIMIT 1`,
          [parsedDevUserId, templeId]
        );
        if (!duRes.rows[0]) {
          return { status: 404, body: NOT_FOUND_BODY };
        }
        safeDevoteeUserId = duRes.rows[0].id;
      }

      const { rows } = await client.query(
        `INSERT INTO donations (temple_id, receipt_no, devotee_id, devotee_user_id, festival_id, donor_name, donor_phone, donor_email, cause, amount, payment_method, status, paid_at, is_80g, is_anonymous, show_on_donor_wall, sponsor_date, message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'completed',NOW(),$12,$13,$14,$15,$16) RETURNING *`,
        [templeId, receiptNo, devotee_id || null, safeDevoteeUserId, festival_id || null, finalDonorName, donor_phone || null, donor_email || null, cause, amountDec, payment_method, Boolean(is_80g), Boolean(is_anonymous), Boolean(show_on_donor_wall), sponsor_date || null, message || null]
      );
      const donation = rows[0];

      await client.query(
        `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, created_by_user_id, created_by_email, status)
         VALUES ($1, CURRENT_DATE, 'income', 'Donations (80G)', $2, $3, $4, $5, $6, $7, 'reconciled')`,
        [templeId, `${cause} — ${finalDonorName}`, receiptNo, amountDec, payment_method, req.user.id ?? null, req.user.email ?? null]
      );

      await writeAuditLog(
        req,
        {
          action: 'donation.created',
          entityType: 'donation',
          entityId: String(donation.id),
          templeId,
          newValue: { receipt_no: receiptNo, amount: amountDec, cause, payment_method, is_80g: Boolean(is_80g) },
        },
        { client, rethrow: true }
      );

      const tplLang = rt.receipt_template_lang || 'bilingual';
      const preview =
        tplLang === 'ta'
          ? `நன்றி ${finalDonorName}! உங்கள் ₹${amountDec} காணிக்கை (${cause}). ரசீது: ${receiptNo}.`
          : tplLang === 'bilingual'
          ? `Namaste ${finalDonorName}! Thank you for your ₹${amountDec} offering toward ${cause}. Receipt: ${receiptNo}. / நன்றி ${finalDonorName}! உங்கள் ₹${amountDec} காணிக்கை ரசீது: ${receiptNo}.`
          : `Namaste ${finalDonorName}! Thank you for your ₹${amountDec} offering toward ${cause}. Receipt: ${receiptNo}.`;
      await client.query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'WhatsApp', 'donation_80g_receipt', $4, 'delivered')`,
        [templeId, finalDonorName, String(donor_phone || 'N/A').slice(0, 30), preview]
      );

      return {
        status: 201,
        body: {
          donation,
          notificationPreview: preview,
          receiptMeta: {
            templeName: templeRow.name || 'Sri Kapaleeshwarar Temple',
            templeNameLocal: templeRow.name_local || '',
            address: templeRow.address || '',
            enable_80g: Boolean(rt.enable_80g),
            reg_80g_number: rt.reg_80g_number || '',
            reg_80g_validity: rt.reg_80g_validity || '',
            templateLang: tplLang,
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

const DONATION_TARGET_STATUSES = new Set(['completed', 'failed', 'cancelled']);
const PAYMENT_REF_RE = /^[A-Za-z0-9._:/-]{1,128}$/;

/**
 * Shared atomic transition helper for pending online donations.
 * A future HMAC-verified payment-gateway webhook (e.g., Razorpay webhook)
 * should call this same helper inside a tenant-scoped transaction so double
 * confirmations and premature ledger entries remain impossible.
 */
async function transitionPendingDonationStatus(client, req, { templeId, donationId, targetStatus, paymentReference = null }) {
  const lockedRes = await client.query(
    `SELECT * FROM donations WHERE id = $1 AND temple_id = $2 FOR UPDATE`,
    [donationId, templeId]
  );
  const existing = lockedRes.rows[0];
  if (!existing) {
    return { status: 404, body: NOT_FOUND_BODY };
  }
  if (existing.status !== 'pending') {
    return {
      status: 409,
      body: {
        error: `Cannot transition donation from '${existing.status}' to '${targetStatus}'`,
        code: 'INVALID_STATUS_TRANSITION',
      },
    };
  }

  let cleanRef = null;
  if (paymentReference !== undefined && paymentReference !== null && String(paymentReference).trim() !== '') {
    const trimmed = String(paymentReference).trim();
    if (!PAYMENT_REF_RE.test(trimmed)) {
      return {
        status: 422,
        body: {
          error: 'payment_reference must be 1-128 characters using letters, digits, or ._:/-',
          code: 'INVALID_PAYMENT_REFERENCE',
        },
      };
    }
    cleanRef = trimmed;
  }

  if (targetStatus === 'completed') {
    const postingMonth = new Date().toISOString().slice(0, 7);
    const lockRes = await client.query(
      `SELECT id FROM finance_period_locks WHERE temple_id = $1 AND period_month = $2 AND status = 'locked' LIMIT 1`,
      [templeId, postingMonth]
    );
    if (lockRes.rows[0]) {
      return {
        status: 403,
        body: { error: `Period ${postingMonth} is locked. Donations cannot be confirmed into a closed month.` },
      };
    }

    // Note on payment_expires_at: intentionally allow authorized staff to confirm a
    // 'pending' donation even after payment_expires_at < NOW() so delayed UPI/NEFT/bank
    // settlements can be reconciled cleanly with an optional payment_reference.
    let finalReceiptNo = existing.receipt_no;
    if (String(existing.receipt_no || '').startsWith('PEND-')) {
      const alloc = await allocateDonationReceiptNumber(client, templeId);
      if (!alloc) return { status: 404, body: NOT_FOUND_BODY };
      finalReceiptNo = alloc.receiptNo;
    }

    const amountPaise = amountToPaise(existing.amount);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      return { status: 422, body: { error: 'Stored donation amount is invalid', code: 'INVALID_AMOUNT' } };
    }
    const amountDec = paiseToDecimal(amountPaise);

    const { rows } = await client.query(
      `UPDATE donations
       SET status = 'completed',
           paid_at = NOW(),
           receipt_no = $1,
           payment_reference = COALESCE($2, payment_reference)
       WHERE id = $3 AND temple_id = $4
       RETURNING *`,
      [finalReceiptNo, cleanRef, donationId, templeId]
    );
    const updated = rows[0];

    await client.query(
      `INSERT INTO ledger_entries (
         temple_id, entry_date, entry_type, category, description, reference_code,
         amount, payment_mode, created_by_user_id, created_by_email, status
       )
       VALUES ($1, CURRENT_DATE, 'income', 'Donations (80G)', $2, $3, $4, $5, $6, $7, 'reconciled')`,
      [
        templeId,
        `${updated.cause} — ${updated.donor_name}`,
        finalReceiptNo,
        amountDec,
        updated.payment_method,
        req.user?.id ?? null,
        req.user?.email ?? null,
      ]
    );

    await writeAuditLog(
      req,
      {
        action: 'donation.confirmed',
        entityType: 'donation',
        entityId: String(updated.id),
        templeId,
        oldValue: { status: existing.status, receipt_no: existing.receipt_no },
        newValue: {
          status: updated.status,
          receipt_no: updated.receipt_no,
          paid_at: updated.paid_at,
          payment_reference: updated.payment_reference,
          amount: amountDec,
        },
      },
      { client, rethrow: true }
    );

    return { status: 200, body: { donation: updated } };
  }

  // 'failed' or 'cancelled': status update only, zero ledger_entries.
  const { rows } = await client.query(
    `UPDATE donations
     SET status = $1,
         payment_reference = COALESCE($2, payment_reference)
     WHERE id = $3 AND temple_id = $4
     RETURNING *`,
    [targetStatus, cleanRef, donationId, templeId]
  );
  const updated = rows[0];

  await writeAuditLog(
    req,
    {
      action: 'donation.status_updated',
      entityType: 'donation',
      entityId: String(updated.id),
      templeId,
      oldValue: { status: existing.status },
      newValue: { status: updated.status, payment_reference: updated.payment_reference },
    },
    { client, rethrow: true }
  );

  return { status: 200, body: { donation: updated } };
}

router.patch(
  '/donations/:id/status',
  requireAuth,
  enforceTenantScope,
  blockFinanceDuringImpersonation,
  requireAdminPermission('Donations', 'edit'),
  async (req, res, next) => {
    try {
      const donationId = Number(req.params.id);
      if (!Number.isInteger(donationId) || donationId <= 0) {
        return res.status(404).json(NOT_FOUND_BODY);
      }
      const targetStatus = String(req.body?.status || '').trim().toLowerCase();
      if (!DONATION_TARGET_STATUSES.has(targetStatus)) {
        return res.status(422).json({
          error: "status must be one of 'completed', 'failed', or 'cancelled'",
          code: 'INVALID_STATUS',
        });
      }
      const pool = await getPgPool();
      const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        return transitionPendingDonationStatus(client, req, {
          templeId: req.templeId,
          donationId,
          targetStatus,
          paymentReference: req.body?.payment_reference ?? null,
        });
      });
      res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  }
);

// Finance & Trust Ledger
router.get('/ledger', requireAuth, enforceTenantScope, requireModule('finance'), requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { type } = req.query;
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT * FROM ledger_entries WHERE temple_id = $1`;
      const params = [templeId];
      if (type && type !== 'all') {
        params.push(type);
        sql += ` AND entry_type = $2`;
      }
      sql += ` ORDER BY entry_date DESC, id DESC`;
      const r = await client.query(sql, params);
      return r.rows;
    });

    const summary = rows.reduce(
      (acc, r) => {
        const amt = Number(r.amount);
        if (r.status === 'pending_approval' || r.status === 'pending') {
          acc.pendingCount += 1;
        }
        if (r.status !== 'pending_approval' && r.status !== 'rejected' && r.status !== 'reversed') {
          if (r.entry_type === 'income') acc.income += amt;
          else acc.expense += amt;
        }
        return acc;
      },
      { income: 0, expense: 0, pendingCount: 0 }
    );

    res.json({
      entries: rows,
      summary: {
        ...summary,
        netBalance: summary.income - summary.expense,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/ledger', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireModule('finance'), requireAdminPermission('Finance Ledger', 'create'), async (req, res, next) => {
  try {
    const {
      entry_date,
      entry_type,
      category,
      description,
      reference_code,
      amount,
      payment_mode = 'Bank Transfer',
      vendor_name = null,
      attachment_url = null,
      bank_account_id = null,
      status = 'reconciled',
    } = req.body;
    const temple_id = req.templeId;
    if (!entry_type || !category || !description || !amount) {
      return res.status(400).json({ error: 'Type, category, description, and amount are required' });
    }

    const effectiveDate = String(entry_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const periodMonth = effectiveDate.slice(0, 7);
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const lockRes = await client.query(
        `SELECT id FROM finance_period_locks WHERE temple_id = $1 AND period_month = $2 AND status = 'locked' LIMIT 1`,
        [temple_id, periodMonth]
      );
      if (lockRes.rows[0]) {
        return {
          status: 403,
          body: { error: `Period ${periodMonth} is locked. New entries cannot be posted to a closed month.` },
        };
      }

      const tRes = await client.query(`SELECT temple_settings FROM temples WHERE id = $1 LIMIT 1`, [temple_id]);
      const threshold = Number(tRes.rows[0]?.temple_settings?.payments?.approval_threshold || 5000);
      const finalStatus =
        entry_type === 'expense' && Number(amount) >= threshold ? 'pending_approval' : status;

      const { rows } = await client.query(
        `INSERT INTO ledger_entries (
          temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode,
          vendor_name, attachment_url, bank_account_id, source_type, created_by_user_id, created_by_email, status
        )
         VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'manual', $12, $13, $14) RETURNING *`,
        [
          temple_id,
          effectiveDate,
          entry_type,
          category,
          description,
          reference_code || `LED-${Date.now().toString().slice(-4)}`,
          amount,
          payment_mode,
          vendor_name,
          attachment_url,
          bank_account_id || null,
          req.user.id,
          req.user.email,
          finalStatus,
        ]
      );
      await writeAuditLog(
        req,
        {
          action: 'ledger.entry_created',
          entityType: 'ledger_entry',
          entityId: String(rows[0].id),
          templeId: temple_id,
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return { status: 201, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Festivals (Public read; devotee RLS scope)
router.get('/festivals', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json({ error: 'Temple not found' });
    const rows = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const r = await client.query(
          `SELECT * FROM festivals WHERE temple_id = $1 ORDER BY festival_date ASC`,
          [meta.id]
        );
        return r.rows;
      }
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/festivals', requireAuth, enforceTenantScope, requireModule('festivals'), requireAdminPermission('Festivals', 'edit'), async (req, res, next) => {
  try {
    const { title, festival_date, description, expected_devotees = 500, budget = 25000 } = req.body;
    const temple_id = req.templeId;
    if (!title || !festival_date) return res.status(400).json({ error: 'Title and date are required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO festivals (temple_id, title, festival_date, description, expected_devotees, budget, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'upcoming') RETURNING *`,
        [temple_id, title, festival_date, description || '', expected_devotees, budget]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// Temple Admin Support Tickets (tenant-scoped, hides internal notes)
router.get('/admin/tickets', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT *, (sla_due_at < NOW() AND status NOT IN ('resolved', 'closed')) AS is_sla_breached
         FROM support_tickets WHERE temple_id = $1 ORDER BY created_at DESC, id DESC`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/tickets/:id', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const ticketId = parsePositiveInt(req.params.id);
    if (!ticketId) return res.status(404).json(NOT_FOUND_BODY);

    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(
        `SELECT *, (sla_due_at < NOW() AND status NOT IN ('resolved', 'closed')) AS is_sla_breached
         FROM support_tickets WHERE id = $1 AND temple_id = $2`,
        [ticketId, req.templeId]
      );
      if (!tRes.rows[0]) return null;

      const msgRes = await client.query(
        `SELECT * FROM support_ticket_messages
         WHERE ticket_id = $1 AND is_internal_note = FALSE
         ORDER BY created_at ASC, id ASC`,
        [ticketId]
      );
      return { ticket: tRes.rows[0], messages: msgRes.rows };
    });
    if (!data) return res.status(404).json(NOT_FOUND_BODY);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/admin/tickets', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'create'), async (req, res, next) => {
  try {
    const { subject, category = 'General', priority = 'medium', message, attachments = [] } = req.body;
    if (!subject || !message) return res.status(400).json({ error: 'Subject and message are required' });

    const code = `TKT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const slaDue = computeSlaDue(priority);
    const pool = await getPgPool();

    const ticket = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO support_tickets (
           ticket_code, temple_id, created_by_user_id, created_by_email, subject, category, priority, status, sla_due_at, attachments
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8::timestamptz, $9::jsonb) RETURNING *`,
        [code, req.templeId, req.user.id, req.user.email, subject, category, priority, slaDue, JSON.stringify(attachments)]
      );

      const created = rows[0];
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message, attachments)
         VALUES ($1, $2, $3, $4, FALSE, $5, $6::jsonb)`,
        [created.id, req.user.id, req.user.email, req.user.role, message, JSON.stringify(attachments)]
      );

      await writeAuditLog(
        req,
        {
          action: 'ticket.created_by_temple',
          entityType: 'support_ticket',
          entityId: created.id,
          templeId: req.templeId,
          newValue: { ticket_code: code, subject, priority },
        },
        { client, rethrow: true }
      );
      return created;
    });

    res.status(201).json(ticket);
  } catch (err) {
    next(err);
  }
});

router.post('/admin/tickets/:id/reply', requireAuth, enforceTenantScope, requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const ticketId = parsePositiveInt(req.params.id);
    if (!ticketId) return res.status(404).json(NOT_FOUND_BODY);

    const { message, attachments = [] } = req.body;
    if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required' });

    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(`SELECT * FROM support_tickets WHERE id = $1 AND temple_id = $2`, [ticketId, req.templeId]);
      if (!tRes.rows[0]) return null;

      const { rows } = await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message, attachments)
         VALUES ($1, $2, $3, $4, FALSE, $5, $6::jsonb) RETURNING *`,
        [ticketId, req.user.id, req.user.email, req.user.role, message.trim(), JSON.stringify(attachments)]
      );

      await client.query(`UPDATE support_tickets SET status = 'open', updated_at = NOW() WHERE id = $1 AND status = 'waiting'`, [ticketId]);
      return rows[0];
    });
    if (!row) return res.status(404).json(NOT_FOUND_BODY);

    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
