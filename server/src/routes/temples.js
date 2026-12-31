import express from 'express';
import { getPgPool, query } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth, requireSuperAdmin, requirePlatformRole, PLATFORM_ROLES } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { sanitizePaymentSettings } from '../utils/templeConfig.js';
import { getBillingSettings } from '../utils/lifecycle.js';
import { DEFAULT_FEATURE_FLAGS, DEFAULT_PLATFORM_GENERAL, getSetting } from '../utils/platformSettings.js';
import { getPlatformLiveTruth } from '../utils/liveTruth.js';

const router = express.Router();

// Super Admin Platform Overview (protected)
router.get('/super-admin/overview', requireAuth, requirePlatformRole, async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const { templesRows, plansCount, pendingRows, platformTruth } = await withTenantContext(
      pool,
      tenantContextFromReq(req),
      async (client) => {
        const templesRes = await client.query(`SELECT status, COUNT(*)::int AS count FROM temples GROUP BY status`);
        const plansRes = await client.query(`SELECT COUNT(*)::int AS count FROM subscription_plans`);
        const pendingRes = await client.query(
          `SELECT t.*, sp.name AS plan_name FROM temples t LEFT JOIN subscription_plans sp ON sp.id = t.plan_id WHERE t.status = 'pending' ORDER BY t.created_at DESC`
        );
        const truth = await getPlatformLiveTruth({ client });
        return {
          templesRows: templesRes.rows,
          plansCount: plansRes.rows[0].count,
          pendingRows: pendingRes.rows,
          platformTruth: truth,
        };
      }
    );

    const statusMap = {};
    for (const r of templesRows) statusMap[r.status] = r.count;

    res.json({
      kpis: {
        totalTemples: Object.values(statusMap).reduce((a, b) => a + b, 0),
        verifiedTemples: statusMap.verified || 0,
        pendingVerification: statusMap.pending || 0,
        totalBookings: platformTruth.totalBookings,
        bookingVolume: platformTruth.bookingVolume,
        donationVolume: platformTruth.donationVolume,
        mrr: platformTruth.mrr,
        collectionsThisMonth: platformTruth.collectionsThisMonth,
        activePlans: plansCount,
      },
      definitions: platformTruth.definitions,
      computed_at: platformTruth.computed_at,
      pendingTemples: pendingRows,
    });
  } catch (err) {
    next(err);
  }
});

// List temples (public-safe verified directory when logged out; full list for Platform Staff)
router.get('/temples', async (req, res, next) => {
  try {
    const isPlatformUser = req.user && PLATFORM_ROLES.includes(req.user.role);
    if (!isPlatformUser) {
      const { rows } = await query(`SELECT * FROM public.public_list_verified_temples()`);
      return res.json(rows);
    }
    const { status } = req.query;
    const pool = await getPgPool();
    const rows = await withTenantContext(
      pool,
      { roleScope: 'platform', userId: req.user.id },
      async (client) => {
        let sql = `SELECT t.*, sp.name AS plan_name, sp.price_monthly
                   FROM temples t LEFT JOIN subscription_plans sp ON sp.id = t.plan_id`;
        const params = [];
        if (status) {
          sql += ` WHERE t.status = $1`;
          params.push(status);
        }
        sql += ` ORDER BY t.id ASC`;
        const r = await client.query(sql, params);
        return r.rows;
      }
    );
    res.json(rows.map((r) => ({ ...r, payment_settings: sanitizePaymentSettings(r.payment_settings) })));
  } catch (err) {
    next(err);
  }
});

// Public lookup by slug for Public Temple Website (uses 0009 narrow SECURITY DEFINER helper)
router.get('/temples/by-slug/:slug', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM public.public_lookup_temple_by_slug($1)`,
      [req.params.slug]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Temple not found' });
    const t = rows[0];
    let maintenance_note = null;
    if (t.status === 'suspended' && t.suspension_type === 'payment') {
      const bCfg = await getBillingSettings();
      if (bCfg.show_maintenance_on_suspended_site) {
        maintenance_note = bCfg.maintenance_message || 'Temple portal is temporarily paused for billing renewal.';
      }
    }
    res.json({ ...t, maintenance_note });
  } catch (err) {
    next(err);
  }
});

// Verify or Reject temple (Super Admin only + Audit Logged)
router.patch('/temples/:id/verify', requireAuth, requireSuperAdmin, async (req, res, next) => {
  try {
    const { status, verification_notes } = req.body;
    if (!['verified', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const pool = await getPgPool();
    const updated = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const existingRes = await client.query('SELECT * FROM temples WHERE id = $1', [req.params.id]);
      const oldTemple = existingRes.rows[0];
      if (!oldTemple) return null;

      const { rows } = await client.query(
        `UPDATE temples
         SET status = $1,
             verification_notes = COALESCE($2, verification_notes),
             verified_at = CASE WHEN $4::boolean THEN NOW() ELSE verified_at END
         WHERE id = $3 RETURNING *`,
        [status, verification_notes || null, Number(req.params.id), status === 'verified']
      );

      await writeAuditLog(
        req,
        {
          action: `temple.${status}`,
          entityType: 'temple',
          entityId: rows[0].id,
          templeId: rows[0].id,
          oldValue: { status: oldTemple.status, verification_notes: oldTemple.verification_notes },
          newValue: { status: rows[0].status, verification_notes: rows[0].verification_notes },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!updated) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Assign subscription plan to temple (Super Admin only + Audit Logged)
router.patch('/temples/:id/plan', requireAuth, requireSuperAdmin, async (req, res, next) => {
  try {
    const { plan_id } = req.body;
    const pool = await getPgPool();
    const updated = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const existingRes = await client.query('SELECT * FROM temples WHERE id = $1', [req.params.id]);
      const oldTemple = existingRes.rows[0];
      if (!oldTemple) return null;

      const { rows } = await client.query(
        `UPDATE temples SET plan_id = $1 WHERE id = $2 RETURNING *`,
        [plan_id, req.params.id]
      );

      await writeAuditLog(
        req,
        {
          action: 'temple.plan_changed',
          entityType: 'temple',
          entityId: rows[0].id,
          templeId: rows[0].id,
          oldValue: { plan_id: oldTemple.plan_id },
          newValue: { plan_id: rows[0].plan_id },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!updated) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Public Platform Config (maintenance banner, announcement banner, registration & pricing flags)
router.get('/public/platform-config', async (_req, res, next) => {
  try {
    const [pg, ff] = await Promise.all([
      getSetting('platform_general', DEFAULT_PLATFORM_GENERAL),
      getSetting('feature_flags', DEFAULT_FEATURE_FLAGS),
    ]);
    res.json({
      platform_name: pg.platform_name,
      support_email: pg.support_email,
      support_phone: pg.support_phone,
      maintenance_mode: Boolean(pg.maintenance_mode),
      maintenance_banner: pg.maintenance_banner,
      maintenance_block_temple_logins: Boolean(pg.maintenance_block_temple_logins),
      announcement_banner: pg.announcement_banner || { enabled: false },
      new_registrations_open: ff.new_registrations_open !== false,
      public_pricing_page: ff.public_pricing_page !== false,
      demo_mode_enabled: ff.demo_mode_enabled !== false,
      disabled_modules_global: ff.disabled_modules_global || [],
    });
  } catch (err) {
    next(err);
  }
});

// Public Temple Self-Registration (gated by feature_flags.new_registrations_open; uses 0012 SECURITY DEFINER helper)
router.post('/public/temple-registration', async (req, res, next) => {
  try {
    const ff = await getSetting('feature_flags', DEFAULT_FEATURE_FLAGS);
    if (ff.new_registrations_open === false) {
      return res.status(403).json({ error: 'Public temple registrations are currently closed.' });
    }
    const { name, deity = 'Main Deity', city, state, phone, email, trust_name, reg_number } = req.body;
    if (!name || !city || !state) return res.status(400).json({ error: 'Temple name, city, and state are required.' });
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}-${Math.floor(100 + Math.random() * 899)}`;
    const { rows } = await query(
      `SELECT * FROM public.public_register_temple($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [name, slug, deity, city, state, phone || null, email || null, trust_name || name, reg_number || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A temple with this slug already exists. Please retry.' });
    }
    if (err.code === '22023') {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
});

// Subscription Plans (publicly visible active plans)
router.get('/plans', async (req, res, next) => {
  try {
    const ff = await getSetting('feature_flags', DEFAULT_FEATURE_FLAGS);
    if (ff.public_pricing_page === false && (!req.user || req.user.role === 'devotee')) {
      return res.status(403).json({ error: 'Public pricing page is currently disabled.' });
    }
    const { rows } = await query(
      `SELECT * FROM subscription_plans WHERE is_public = TRUE AND status = 'active' ORDER BY sort_order ASC, price_monthly ASC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/plans/:id', requireAuth, requireSuperAdmin, async (req, res, next) => {
  try {
    const { price_monthly, price_yearly, tagline, is_popular } = req.body;
    const pool = await getPgPool();
    const updated = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const existingRes = await client.query('SELECT * FROM subscription_plans WHERE id = $1', [req.params.id]);
      const oldPlan = existingRes.rows[0];
      if (!oldPlan) return null;

      const { rows } = await client.query(
        `UPDATE subscription_plans
         SET price_monthly = COALESCE($1, price_monthly),
             price_yearly = COALESCE($2, price_yearly),
             tagline = COALESCE($3, tagline),
             is_popular = COALESCE($4, is_popular)
         WHERE id = $5 RETURNING *`,
        [price_monthly, price_yearly, tagline, is_popular, req.params.id]
      );

      await writeAuditLog(
        req,
        {
          action: 'plan.updated',
          entityType: 'subscription_plan',
          entityId: rows[0].id,
          oldValue: { price_monthly: oldPlan.price_monthly, price_yearly: oldPlan.price_yearly, tagline: oldPlan.tagline },
          newValue: { price_monthly: rows[0].price_monthly, price_yearly: rows[0].price_yearly, tagline: rows[0].tagline },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!updated) return res.status(404).json({ error: 'Plan not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
