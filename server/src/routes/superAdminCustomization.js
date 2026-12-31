import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { writeAuditLog } from '../utils/audit.js';
import {
  ALL_MODULE_DEFS,
  DEFAULT_BRANDING,
  DEFAULT_COMMUNICATION,
  DEFAULT_MODULES,
  DEFAULT_PAYMENT,
  DEFAULT_RECEIPT_TAX,
  checkQuota,
  encryptSecret,
  getTempleUsageAndLimits,
  sanitizePaymentSettings,
  validateUploadUrlOrDataUrl,
} from '../utils/templeConfig.js';

import { escapeCsvCell } from '../utils/csv.js';

const router = express.Router({ mergeParams: true });

function sanitizeTempleRow(temple) {
  if (!temple) return temple;
  return { ...temple, payment_settings: sanitizePaymentSettings(temple.payment_settings) };
}

function toCsv(rows, columns) {
  const header = columns.map((c) => escapeCsvCell(c)).join(',');
  const lines = rows.map((r) => columns.map((c) => escapeCsvCell(r[c])).join(','));
  return [header, ...lines].join('\n');
}

// GET /api/super/temples/:id/customization
router.get('/', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const pool = await getPgPool();
    const info = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), (client) =>
      getTempleUsageAndLimits(templeId, { client })
    );
    if (!info) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });
    const t = info.temple;

    res.json({
      templeId: t.id,
      templeName: t.name,
      slug: t.slug,
      status: t.status,
      planName: t.plan_name || 'Standard',
      moduleDefs: ALL_MODULE_DEFS,
      enabled_modules: Array.isArray(t.enabled_modules) ? t.enabled_modules : DEFAULT_MODULES,
      limit_overrides: info.overrides,
      planDefaults: info.planDefaults,
      effectiveLimits: info.effectiveLimits,
      usage: info.usage,
      branding: { ...DEFAULT_BRANDING, ...(t.branding || {}) },
      receipt_tax_settings: { ...DEFAULT_RECEIPT_TAX, ...(t.receipt_tax_settings || {}) },
      payment_settings: sanitizePaymentSettings(t.payment_settings),
      communication_settings: {
        ...DEFAULT_COMMUNICATION,
        ...(t.communication_settings || {}),
        templates: {
          ...DEFAULT_COMMUNICATION.templates,
          ...(t.communication_settings?.templates || {}),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/super/temples/:id/customization
router.put('/', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const {
      slug,
      branding,
      enabled_modules,
      limit_overrides,
      receipt_tax_settings,
      payment_settings,
      communication_settings,
    } = req.body;

    if (branding !== undefined) {
      if (!validateUploadUrlOrDataUrl(branding.logo_url) || !validateUploadUrlOrDataUrl(branding.favicon_url)) {
        return res.status(400).json({ error: 'Invalid logo or favicon file type/size (only PNG/JPEG/WEBP/GIF images <= 2MB or HTTPS/HTTP URLs allowed; inline SVG is rejected).' });
      }
    }

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const oldRes = await client.query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
      const oldTemple = oldRes.rows[0];
      if (!oldTemple) return { status: 404, body: { error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' } };

      if (slug && slug !== oldTemple.slug) {
        const dup = await client.query(`SELECT id FROM temples WHERE slug = $1 AND id != $2`, [slug, templeId]);
        if (dup.rows.length > 0) return { status: 409, body: { error: `Slug "${slug}" is already taken.` } };
      }

      const updates = [];
      const params = [];

      if (slug !== undefined) {
        params.push(slug);
        updates.push(`slug = $${params.length}`);
      }
      if (branding !== undefined) {
        const mergedBranding = { ...DEFAULT_BRANDING, ...(oldTemple.branding || {}), ...branding };
        params.push(JSON.stringify(mergedBranding));
        updates.push(`branding = $${params.length}::jsonb`);
      }
      if (enabled_modules !== undefined) {
        params.push(JSON.stringify(enabled_modules));
        updates.push(`enabled_modules = $${params.length}::jsonb`);
        updates.push(`modules_overridden = TRUE`);
      }
      if (limit_overrides !== undefined) {
        params.push(JSON.stringify(limit_overrides));
        updates.push(`limit_overrides = $${params.length}::jsonb`);
      }
      if (receipt_tax_settings !== undefined) {
        const mergedTax = { ...DEFAULT_RECEIPT_TAX, ...(oldTemple.receipt_tax_settings || {}), ...receipt_tax_settings };
        params.push(JSON.stringify(mergedTax));
        updates.push(`receipt_tax_settings = $${params.length}::jsonb`);
      }
      if (payment_settings !== undefined) {
        const prevPay = oldTemple.payment_settings || DEFAULT_PAYMENT;
        const nextSecret = payment_settings.secret_key
          ? encryptSecret(payment_settings.secret_key)
          : prevPay.secret_encrypted || '';
        const mergedPay = {
          provider: payment_settings.provider ?? prevPay.provider ?? 'manual',
          mode: payment_settings.mode ?? prevPay.mode ?? 'test',
          key_id: payment_settings.key_id ?? prevPay.key_id ?? '',
          secret_encrypted: nextSecret,
          upi_id: payment_settings.upi_id ?? prevPay.upi_id ?? '',
          display_upi: payment_settings.display_upi ?? prevPay.display_upi ?? true,
        };
        params.push(JSON.stringify(mergedPay));
        updates.push(`payment_settings = $${params.length}::jsonb`);
      }
      if (communication_settings !== undefined) {
        const mergedComm = {
          ...DEFAULT_COMMUNICATION,
          ...(oldTemple.communication_settings || {}),
          ...communication_settings,
        };
        params.push(JSON.stringify(mergedComm));
        updates.push(`communication_settings = $${params.length}::jsonb`);
      }

      if (updates.length > 0) {
        params.push(templeId);
        await client.query(`UPDATE temples SET ${updates.join(', ')} WHERE id = $${params.length}`, params);
      }

      await writeAuditLog(
        req,
        {
          action: 'temple.customization_updated',
          entityType: 'temple_customization',
          entityId: templeId,
          templeId,
          oldValue: {
            slug: oldTemple.slug,
            enabled_modules: oldTemple.enabled_modules,
            limit_overrides: oldTemple.limit_overrides,
          },
          newValue: {
            slug: slug ?? oldTemple.slug,
            enabled_modules: enabled_modules ?? oldTemple.enabled_modules,
            limit_overrides: limit_overrides ?? oldTemple.limit_overrides,
            payment_provider: payment_settings?.provider,
          },
        },
        { client, rethrow: true }
      );

      const info = await getTempleUsageAndLimits(templeId, { client });
      return {
        status: 200,
        body: {
          ok: true,
          temple: sanitizeTempleRow(info.temple),
          effectiveLimits: info.effectiveLimits,
          usage: info.usage,
          payment_settings: sanitizePaymentSettings(info.temple.payment_settings),
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/customization/reset
router.post('/reset', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { section } = req.body;
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const oldRes = await client.query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
      const oldTemple = oldRes.rows[0];
      if (!oldTemple) return { status: 404, body: { error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' } };

      if (section === 'branding') {
        const cur = oldTemple.branding || {};
        const next = {
          ...cur,
          primary_color: DEFAULT_BRANDING.primary_color,
          secondary_color: DEFAULT_BRANDING.secondary_color,
          logo_url: DEFAULT_BRANDING.logo_url,
          favicon_url: DEFAULT_BRANDING.favicon_url,
          theme: DEFAULT_BRANDING.theme,
          custom_domain: '',
          custom_domain_status: 'not_configured',
        };
        await client.query(`UPDATE temples SET branding = $1::jsonb WHERE id = $2`, [JSON.stringify(next), templeId]);
      } else if (section === 'localization') {
        const cur = oldTemple.branding || {};
        const next = {
          ...cur,
          language: DEFAULT_BRANDING.language,
          supported_languages: DEFAULT_BRANDING.supported_languages,
          currency: DEFAULT_BRANDING.currency,
          timezone: DEFAULT_BRANDING.timezone,
          date_format: DEFAULT_BRANDING.date_format,
          time_format: DEFAULT_BRANDING.time_format,
          number_format: DEFAULT_BRANDING.number_format,
          fy_start_month: DEFAULT_BRANDING.fy_start_month,
        };
        await client.query(`UPDATE temples SET branding = $1::jsonb WHERE id = $2`, [JSON.stringify(next), templeId]);
      } else if (section === 'modules') {
        const planRes = await client.query(`SELECT default_modules FROM subscription_plans WHERE id = $1`, [oldTemple.plan_id]);
        const planMods = planRes.rows[0]?.default_modules || DEFAULT_MODULES;
        await client.query(`UPDATE temples SET enabled_modules = $1::jsonb, modules_overridden = FALSE WHERE id = $2`, [JSON.stringify(planMods), templeId]);
      } else if (section === 'limits') {
        await client.query(`UPDATE temples SET limit_overrides = '{}'::jsonb WHERE id = $1`, [templeId]);
      } else if (section === 'receipt_tax') {
        await client.query(`UPDATE temples SET receipt_tax_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(DEFAULT_RECEIPT_TAX), templeId]);
      } else if (section === 'payment') {
        await client.query(`UPDATE temples SET payment_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(DEFAULT_PAYMENT), templeId]);
      } else if (section === 'communication') {
        await client.query(`UPDATE temples SET communication_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(DEFAULT_COMMUNICATION), templeId]);
      } else {
        return { status: 400, body: { error: 'Unknown section to reset' } };
      }

      await writeAuditLog(
        req,
        {
          action: `temple.customization_reset_${section}`,
          entityType: 'temple_customization',
          entityId: templeId,
          templeId,
          oldValue: { section },
          newValue: { resetToDefault: true },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: { ok: true, section } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/customization/import-csv
router.post('/import-csv', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { entity, rows = [] } = req.body;
    if (!['devotees', 'services'].includes(entity) || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Entity must be devotees or services, with rows array' });
    }

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      let importedCount = 0;
      const errors = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (entity === 'devotees') {
          if (!r.full_name || !r.phone) {
            errors.push({ row: i + 1, message: 'Missing full_name or phone' });
            continue;
          }
          const quota = await checkQuota(templeId, 'max_devotees', { client });
          if (!quota.allowed) {
            errors.push({ row: i + 1, message: quota.message });
            break;
          }
          await client.query(
            `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, preferred_language)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [templeId, r.full_name, r.phone, r.email || null, r.gotra || null, r.nakshatra || null, r.preferred_language || 'en']
          );
          importedCount++;
        } else {
          if (!r.name || r.price === undefined) {
            errors.push({ row: i + 1, message: 'Missing name or price' });
            continue;
          }
          const quota = await checkQuota(templeId, 'max_services', { client });
          if (!quota.allowed) {
            errors.push({ row: i + 1, message: quota.message });
            break;
          }
          await client.query(
            `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [templeId, r.name, r.category || 'Daily Seva', r.deity || 'Main Sanctum', Number(r.duration_mins) || 30, Number(r.price) || 0]
          );
          importedCount++;
        }
      }

      await writeAuditLog(
        req,
        {
          action: `temple.csv_import_${entity}`,
          entityType: entity,
          entityId: templeId,
          templeId,
          oldValue: null,
          newValue: { importedCount, errorCount: errors.length },
        },
        { client, rethrow: true }
      );
      return { importedCount, errors };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/super/temples/:id/customization/export
router.get('/export', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const pool = await getPgPool();
    // Single verified target temple: pass templeId so donations/ledger_entries SELECT RLS matches.
    const data = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const dev = await client.query(`SELECT id, full_name, phone, email, gotra, nakshatra, preferred_language, created_at FROM devotees WHERE temple_id = $1`, [templeId]);
      const svc = await client.query(`SELECT id, name, category, deity, duration_mins, price, is_active FROM poojas_services WHERE temple_id = $1`, [templeId]);
      const bkg = await client.query(`SELECT booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, status FROM bookings WHERE temple_id = $1`, [templeId]);
      const don = await client.query(`SELECT receipt_no, donor_name, donor_phone, cause, amount, payment_method, is_80g, created_at FROM donations WHERE temple_id = $1`, [templeId]);
      const led = await client.query(`SELECT entry_date, entry_type, category, description, reference_code, amount, status FROM ledger_entries WHERE temple_id = $1`, [templeId]);

      await writeAuditLog(
        req,
        {
          action: 'temple.data_exported',
          entityType: 'temple',
          entityId: templeId,
          templeId,
          oldValue: null,
          newValue: { devotees: dev.rows.length, services: svc.rows.length, bookings: bkg.rows.length },
        },
        { client, rethrow: true }
      );
      return { dev: dev.rows, svc: svc.rows, bkg: bkg.rows, don: don.rows, led: led.rows };
    });

    res.json({
      files: {
        'devotees.csv': toCsv(data.dev, ['id', 'full_name', 'phone', 'email', 'gotra', 'nakshatra', 'preferred_language', 'created_at']),
        'services.csv': toCsv(data.svc, ['id', 'name', 'category', 'deity', 'duration_mins', 'price', 'is_active']),
        'bookings.csv': toCsv(data.bkg, ['booking_code', 'devotee_name', 'devotee_phone', 'service_name', 'booking_date', 'time_slot', 'amount', 'status']),
        'donations.csv': toCsv(data.don, ['receipt_no', 'donor_name', 'donor_phone', 'cause', 'amount', 'payment_method', 'is_80g', 'created_at']),
        'ledger.csv': toCsv(data.led, ['entry_date', 'entry_type', 'category', 'description', 'reference_code', 'amount', 'status']),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/customization/reset-demo
router.post('/reset-demo', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { confirm = false, confirm_slug = '' } = req.body || {};
    const pool = await getPgPool();

    const result = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const tRes = await client.query(`SELECT id, slug, status, temple_settings FROM temples WHERE id = $1`, [templeId]);
      const temple = tRes.rows[0];
      if (!temple) return { status: 404, body: { error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' } };

      const isExplicitlyConfirmed = confirm === true || (typeof confirm_slug === 'string' && confirm_slug.trim() === temple.slug);
      if (!isExplicitlyConfirmed) {
        return {
          status: 400,
          body: { error: 'Explicit confirmation required (pass confirm: true or matching confirm_slug).', code: 'CONFIRMATION_REQUIRED' },
        };
      }

      const isDemoTemple = Boolean(temple.temple_settings?.demo_mode_enabled || temple.temple_settings?.is_demo);
      if (!isDemoTemple) {
        return {
          status: 403,
          body: { error: 'Demo reset is only allowed on temples explicitly marked in demo mode.', code: 'DEMO_MODE_REQUIRED' },
        };
      }

      const bkgDel = await client.query(`DELETE FROM bookings WHERE temple_id = $1`, [templeId]);
      const donDel = await client.query(`DELETE FROM donations WHERE temple_id = $1`, [templeId]);
      const ledDel = await client.query(`DELETE FROM ledger_entries WHERE temple_id = $1`, [templeId]);
      const devDel = await client.query(`DELETE FROM devotees WHERE temple_id = $1`, [templeId]);

      const clearedCounts = {
        bookings: bkgDel.rowCount || 0,
        donations: donDel.rowCount || 0,
        ledger_entries: ledDel.rowCount || 0,
        devotees: devDel.rowCount || 0,
      };
      const skippedTables = [];
      if (clearedCounts.bookings === 0) skippedTables.push('bookings (RLS-protected or empty)');
      if (clearedCounts.donations === 0) skippedTables.push('donations (RLS-protected or empty)');
      if (clearedCounts.ledger_entries === 0) skippedTables.push('ledger_entries (RLS-protected or empty)');
      if (clearedCounts.devotees === 0) skippedTables.push('devotees (RLS-protected or empty)');

      await writeAuditLog(
        req,
        {
          action: 'temple.demo_data_reset',
          entityType: 'temple',
          entityId: templeId,
          templeId,
          oldValue: null,
          newValue: { clearedCounts, skippedTables },
        },
        { client, rethrow: true }
      );

      return { status: 200, body: { ok: true, clearedCounts, skippedTables } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/customization/archive
router.post('/archive', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { confirm_name = '', reason = '' } = req.body;
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const tRes = await client.query(`SELECT id, name, status FROM temples WHERE id = $1`, [templeId]);
      const temple = tRes.rows[0];
      if (!temple) return { status: 404, body: { error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' } };

      if (confirm_name.trim() !== temple.name.trim()) {
        return { status: 400, body: { error: 'Confirmation temple name does not match exactly.' } };
      }
      if (!reason.trim()) {
        return { status: 400, body: { error: 'Archive reason is required.' } };
      }

      const { rows } = await client.query(
        `UPDATE temples SET status = 'archived', archived_reason = $1, archived_at = NOW() WHERE id = $2 RETURNING *`,
        [reason.trim(), templeId]
      );

      await writeAuditLog(
        req,
        {
          action: 'temple.archived',
          entityType: 'temple',
          entityId: templeId,
          templeId,
          oldValue: { status: temple.status },
          newValue: { status: 'archived', archived_reason: reason.trim() },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: sanitizeTempleRow(rows[0]) };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/customization/restore
router.post('/restore', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req, { templeId }), async (client) => {
      const tRes = await client.query(`SELECT id, status, archived_reason FROM temples WHERE id = $1`, [templeId]);
      const temple = tRes.rows[0];
      if (!temple) return null;

      const { rows } = await client.query(
        `UPDATE temples SET status = 'verified', archived_reason = NULL, archived_at = NULL WHERE id = $1 RETURNING *`,
        [templeId]
      );

      await writeAuditLog(
        req,
        {
          action: 'temple.restored',
          entityType: 'temple',
          entityId: templeId,
          templeId,
          oldValue: { status: temple.status },
          newValue: { status: 'verified' },
        },
        { client, rethrow: true }
      );
      return sanitizeTempleRow(rows[0]);
    });
    if (!row) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
