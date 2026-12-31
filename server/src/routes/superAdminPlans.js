import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requirePlatformPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import {
  DEFAULT_MODULES,
  generatePlanFeatureBullets,
  getPlanDefaultLimits,
  validateAndApplyCoupon,
} from '../utils/templeConfig.js';

const router = express.Router();

router.use(['/plans', '/plans/*', '/coupons', '/coupons/*'], (req, res, next) => {
  let action = 'can_edit';
  if (req.method === 'GET' || (req.method === 'POST' && req.path === '/coupons/validate')) {
    action = 'can_view';
  } else if (req.method === 'POST' && (req.path === '/plans' || req.path === '/coupons')) {
    action = 'can_create';
  } else if (req.method === 'DELETE') {
    action = 'can_delete';
  }
  return requirePlatformPermission('Plans', action)(req, res, next);
});

// GET /api/super/plans
router.get('/plans', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT sp.*,
                (SELECT COUNT(*)::int FROM temples t WHERE t.plan_id = sp.id) AS temples_count,
                (SELECT name FROM temples t WHERE t.id = sp.custom_temple_id) AS custom_temple_name
         FROM subscription_plans sp
         ORDER BY sp.sort_order ASC, sp.price_monthly ASC, sp.id ASC`
      );
      return r.rows;
    });

    const enriched = rows.map((p) => ({
      ...p,
      default_limits: getPlanDefaultLimits(p),
      default_modules: Array.isArray(p.default_modules) ? p.default_modules : DEFAULT_MODULES,
      computed_features: generatePlanFeatureBullets(p),
    }));

    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/plans
router.post('/plans', async (req, res, next) => {
  try {
    const {
      name,
      tagline = '',
      description = '',
      price_monthly = 0,
      price_yearly = 0,
      prices_by_currency,
      trial_days = 14,
      grace_days = 7,
      setup_fee = 0,
      status = 'active',
      sort_order = 0,
      is_popular = false,
      is_public = true,
      custom_temple_id = null,
      default_modules = DEFAULT_MODULES,
      default_limits = {},
      feature_bullets_override = null,
    } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ error: 'Plan name is required' });

    const lim = {
      max_devotees: Number(default_limits.max_devotees || 1000),
      max_staff: Number(default_limits.max_staff || 5),
      max_terminals: Number(default_limits.max_terminals || 2),
      max_services: Number(default_limits.max_services || 25),
      max_storage_mb: Number(default_limits.max_storage_mb || 500),
      max_sms_credits: Number(default_limits.max_sms_credits || 500),
      max_whatsapp_credits: Number(default_limits.max_whatsapp_credits || 500),
      max_monthly_bookings: Number(default_limits.max_monthly_bookings || 500),
    };

    const currencies = prices_by_currency || {
      INR: { monthly: Number(price_monthly), yearly: Number(price_yearly) },
      USD: { monthly: Math.round(Number(price_monthly) / 80), yearly: Math.round(Number(price_yearly) / 80) },
    };

    const generated = generatePlanFeatureBullets({
      default_limits: lim,
      default_modules,
      trial_days,
      grace_days,
      feature_bullets_override,
    });

    const pool = await getPgPool();
    const created = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO subscription_plans (
           name, tagline, description, price_monthly, price_yearly, prices_by_currency,
           trial_days, grace_days, setup_fee, status, sort_order, is_popular, is_public,
           custom_temple_id, features, default_modules, default_limits, feature_bullets_override,
           max_staff, max_monthly_bookings
         ) VALUES (
           $1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17::jsonb,$18::jsonb,$19,$20
         ) RETURNING *`,
        [
          name.trim(),
          tagline,
          description,
          Number(price_monthly),
          Number(price_yearly),
          JSON.stringify(currencies),
          Number(trial_days),
          Number(grace_days),
          Number(setup_fee),
          status,
          Number(sort_order),
          Boolean(is_popular),
          Boolean(is_public),
          custom_temple_id ? Number(custom_temple_id) : null,
          JSON.stringify(generated),
          JSON.stringify(default_modules),
          JSON.stringify(lim),
          feature_bullets_override ? JSON.stringify(feature_bullets_override) : null,
          lim.max_staff,
          lim.max_monthly_bookings,
        ]
      );

      const row = rows[0];
      await writeAuditLog(
        req,
        {
          action: custom_temple_id ? 'plan.custom_created' : 'plan.created',
          entityType: 'subscription_plan',
          entityId: row.id,
          templeId: custom_temple_id ? Number(custom_temple_id) : null,
          oldValue: null,
          newValue: { name: row.name, price_monthly: row.price_monthly, is_public: row.is_public },
        },
        { client, rethrow: true }
      );
      return row;
    });

    res.status(201).json({ ...created, computed_features: generated });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/plans/:id — Does NOT silently modify existing temples
router.patch('/plans/:id', async (req, res, next) => {
  try {
    const planId = Number(req.params.id);
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1`, [planId]);
      const oldPlan = oldRes.rows[0];
      if (!oldPlan) return null;

      const {
        name = oldPlan.name,
        tagline = oldPlan.tagline,
        description = oldPlan.description,
        price_monthly = oldPlan.price_monthly,
        price_yearly = oldPlan.price_yearly,
        prices_by_currency = oldPlan.prices_by_currency,
        trial_days = oldPlan.trial_days,
        grace_days = oldPlan.grace_days,
        setup_fee = oldPlan.setup_fee,
        status = oldPlan.status,
        sort_order = oldPlan.sort_order,
        is_popular = oldPlan.is_popular,
        is_public = oldPlan.is_public,
        default_modules = oldPlan.default_modules,
        default_limits = oldPlan.default_limits,
        feature_bullets_override = oldPlan.feature_bullets_override,
      } = req.body;

      const mergedLimits = { ...getPlanDefaultLimits(oldPlan), ...(default_limits || {}) };
      const generated = generatePlanFeatureBullets({
        default_limits: mergedLimits,
        default_modules,
        trial_days,
        grace_days,
        feature_bullets_override,
      });

      const { rows } = await client.query(
        `UPDATE subscription_plans
         SET name = $1, tagline = $2, description = $3, price_monthly = $4, price_yearly = $5,
             prices_by_currency = $6::jsonb, trial_days = $7, grace_days = $8, setup_fee = $9,
             status = $10, sort_order = $11, is_popular = $12, is_public = $13,
             features = $14::jsonb, default_modules = $15::jsonb, default_limits = $16::jsonb,
             feature_bullets_override = $17::jsonb, max_staff = $18, max_monthly_bookings = $19
         WHERE id = $20 RETURNING *`,
        [
          name,
          tagline,
          description,
          Number(price_monthly),
          Number(price_yearly),
          JSON.stringify(prices_by_currency),
          Number(trial_days),
          Number(grace_days),
          Number(setup_fee),
          status,
          Number(sort_order),
          Boolean(is_popular),
          Boolean(is_public),
          JSON.stringify(generated),
          JSON.stringify(default_modules),
          JSON.stringify(mergedLimits),
          feature_bullets_override ? JSON.stringify(feature_bullets_override) : null,
          Number(mergedLimits.max_staff || 5),
          Number(mergedLimits.max_monthly_bookings || 500),
          planId,
        ]
      );

      await writeAuditLog(
        req,
        {
          action: 'plan.updated',
          entityType: 'subscription_plan',
          entityId: planId,
          oldValue: { price_monthly: oldPlan.price_monthly, price_yearly: oldPlan.price_yearly, default_limits: oldPlan.default_limits },
          newValue: { price_monthly: rows[0].price_monthly, price_yearly: rows[0].price_yearly, default_limits: rows[0].default_limits },
        },
        { client, rethrow: true }
      );
      return { ...rows[0], computed_features: generated };
    });
    if (!result) return res.status(404).json({ error: 'Plan not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/super/plans/:id/preview-apply
router.get('/plans/:id/preview-apply', async (req, res, next) => {
  try {
    const planId = Number(req.params.id);
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT id, name, modules_overridden, limit_overrides FROM temples WHERE plan_id = $1 ORDER BY id ASC`,
        [planId]
      );
      return r.rows;
    });
    const preview = rows.map((t) => ({
      id: t.id,
      name: t.name,
      hasModuleOverride: Boolean(t.modules_overridden),
      hasLimitOverrides: Boolean(t.limit_overrides && Object.keys(t.limit_overrides).length > 0),
    }));
    res.json({ templesCount: preview.length, preview });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/plans/:id/apply-to-temples
router.post('/plans/:id/apply-to-temples', async (req, res, next) => {
  try {
    const planId = Number(req.params.id);
    const { respect_overrides = true } = req.body;
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1`, [planId]);
      const plan = planRes.rows[0];
      if (!plan) return null;

      const templesRes = await client.query(`SELECT id, name, modules_overridden, limit_overrides FROM temples WHERE plan_id = $1`, [planId]);
      const modsJson = JSON.stringify(Array.isArray(plan.default_modules) ? plan.default_modules : DEFAULT_MODULES);

      let updatedCount = 0;
      let skippedCount = 0;

      for (const t of templesRes.rows) {
        const hasLimOv = t.limit_overrides && Object.keys(t.limit_overrides).length > 0;
        const hasModOv = Boolean(t.modules_overridden);

        if (respect_overrides && (hasLimOv || hasModOv)) {
          skippedCount++;
          continue;
        }

        await client.query(
          `UPDATE temples SET enabled_modules = $1::jsonb, modules_overridden = FALSE, limit_overrides = '{}'::jsonb WHERE id = $2`,
          [modsJson, t.id]
        );
        updatedCount++;
      }

      await writeAuditLog(
        req,
        {
          action: 'plan.applied_to_temples',
          entityType: 'subscription_plan',
          entityId: planId,
          oldValue: { respect_overrides },
          newValue: { updatedCount, skippedCount },
        },
        { client, rethrow: true }
      );
      return { updatedCount, skippedCount };
    });
    if (!result) return res.status(404).json({ error: 'Plan not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Coupons & Discounts
router.get('/coupons', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`SELECT * FROM coupons ORDER BY id DESC`);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/coupons', async (req, res, next) => {
  try {
    const {
      code,
      discount_type = 'percent',
      discount_value,
      valid_from = null,
      valid_until = null,
      max_uses = 100,
      applicable_plan_ids = [],
      apply_scope = 'first_cycle',
    } = req.body;

    if (!code || discount_value === undefined) {
      return res.status(400).json({ error: 'Coupon code and discount value are required' });
    }

    const cleanCode = code.trim().toUpperCase();
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO coupons (code, discount_type, discount_value, valid_from, valid_until, max_uses, applicable_plan_ids, apply_scope)
         VALUES ($1, $2, $3, $4::date, $5::date, $6, $7::jsonb, $8) RETURNING *`,
        [
          cleanCode,
          discount_type,
          Number(discount_value),
          valid_from || null,
          valid_until || null,
          Number(max_uses),
          JSON.stringify(applicable_plan_ids.map(Number)),
          apply_scope,
        ]
      );

      await writeAuditLog(
        req,
        {
          action: 'coupon.created',
          entityType: 'coupon',
          entityId: rows[0].id,
          newValue: { code: cleanCode, discount_type, discount_value, max_uses },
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

router.patch('/coupons/:id', async (req, res, next) => {
  try {
    const { is_active, max_uses } = req.body;
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE coupons SET is_active = COALESCE($1, is_active), max_uses = COALESCE($2, max_uses) WHERE id = $3 RETURNING *`,
        [is_active, max_uses !== undefined ? Number(max_uses) : null, Number(req.params.id)]
      );
      if (!rows[0]) return null;

      await writeAuditLog(
        req,
        {
          action: 'coupon.updated',
          entityType: 'coupon',
          entityId: rows[0].id,
          newValue: { is_active: rows[0].is_active, max_uses: rows[0].max_uses },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Coupon not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/coupons/validate', async (req, res, next) => {
  try {
    const { code, plan_id, billing_cycle = 'monthly' } = req.body;
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1`, [Number(plan_id)]);
      const plan = planRes.rows[0];
      if (!plan) return null;

      const baseAmount = billing_cycle === 'yearly' ? Number(plan.price_yearly) : Number(plan.price_monthly);
      const { coupon, discountAmount } = await validateAndApplyCoupon({
        code,
        planId: Number(plan_id),
        baseAmount,
        incrementUse: false,
        client,
      });

      return {
        valid: true,
        coupon,
        subtotal: baseAmount,
        discountAmount,
        finalAmount: Math.max(baseAmount - discountAmount, 0),
      };
    });
    if (!result) return res.status(404).json({ error: 'Plan not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
