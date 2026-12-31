import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth, enforceTenantScope, requireAdminPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { getTempleUsageAndLimits } from '../utils/templeConfig.js';

const router = express.Router();

export const DEFAULT_TEMPLE_SETTINGS = {
  profile: {
    map_pin: '',
    history_about: '',
    hrce_number: '',
    gallery_urls: [],
  },
  timings: {
    opening_time: '06:00 AM',
    closing_time: '09:00 PM',
    darshan_sessions: '06:00 AM - 12:30 PM, 04:00 PM - 09:00 PM',
    break_times: '12:30 PM - 04:00 PM',
    special_day_overrides: [],
    default_queue_wait_mins: 15,
    advisory_templates: [
      'Traditional dress code appreciated. Senior citizen queue open at East Gopuram.',
      'Festival crowd expected. Please arrive 30 minutes prior to your slot.',
    ],
  },
  booking_rules: {
    advance_window_days: 30,
    same_day_cutoff_hours: 2,
    default_slot_duration_mins: 30,
    capacity_enforcement: true,
    default_slot_capacity: 10,
    cancellation_window_hours: 24,
    refund_policy: 'partial', // full | partial | none
    reschedule_allowed: true,
    waitlist_enabled: false,
    online_enabled: true,
    counter_enabled: true,
    booking_code_format: 'BK-{YYYY}-{SEQ}',
  },
  payments: {
    accepted_modes: ['UPI', 'Cash', 'Card', 'Online'],
    upi_id: '',
    display_upi_qr: true,
    provider: 'manual',
    mode: 'test',
    key_id: '',
    has_secret: false,
    partial_payment_allowed: false,
    require_day_close: true,
  },
  receipts_tax: {
    receipt_prefix: 'TMP',
    next_receipt_number: 1001,
    receipt_template_lang: 'bilingual', // en | ta | bilingual
    show_logo_on_receipt: true,
    enable_80g: true,
    reg_80g_number: '',
    reg_80g_validity: '2028-03-31',
    enable_gst: false,
    gstin: '',
    default_tax_pct: 0,
    enable_fcra: false,
    donation_categories: ['Daily Annadhanam', 'Goshala & Cow Care', 'Gopuram Heritage Restoration'],
  },
  notifications: {
    sender_name: 'Sri Kapaleeshwarar Temple',
    sender_number: '+91 44 2464 1670',
    events: {
      booking_confirm: { whatsapp: true, sms: true, email: true, push: true },
      booking_reminder: { whatsapp: true, sms: false, email: true, push: true },
      receipt: { whatsapp: true, sms: false, email: true, push: false },
      cancellation: { whatsapp: true, sms: true, email: true, push: true },
      festival: { whatsapp: true, sms: false, email: true, push: true },
      donation_thanks: { whatsapp: true, sms: false, email: true, push: false },
    },
    templates: {
      booking_confirm: {
        en: 'Namaste {{devotee_name}}! Your {{service_name}} ({{booking_code}}) on {{date}} at {{time_slot}} is confirmed.',
        ta: 'வணக்கம் {{devotee_name}}! உங்கள் {{service_name}} ({{booking_code}}) {{date}} {{time_slot}} உறுதி செய்யப்பட்டது.',
        hi: 'नमस्ते {{devotee_name}}! आपकी {{service_name}} ({{booking_code}}) {{date}} {{time_slot}} को कन्फर्म हो गई है।',
      },
      booking_reminder: {
        en: 'Reminder: {{devotee_name}}, your {{service_name}} is scheduled on {{date}} at {{time_slot}}.',
        ta: 'நினைவூட்டல்: {{devotee_name}}, உங்கள் {{service_name}} {{date}} {{time_slot}} மணிக்கு நடைபெறும்.',
        hi: 'अनुस्मारक: {{devotee_name}}, आपकी {{service_name}} {{date}} को {{time_slot}} पर है।',
      },
      receipt: {
        en: 'Thank you {{devotee_name}} for your {{amount}} offering ({{receipt_no}}).',
        ta: 'நன்றி {{devotee_name}}! உங்கள் {{amount}} காணிக்கை ரசீது ({{receipt_no}}).',
        hi: '{{devotee_name}}, आपके {{amount}} दान ({{receipt_no}}) के लिए धन्यवाद।',
      },
    },
  },
  website_mobile: {
    published: true,
    theme_color: '#7A1F2B',
    show_hero: true,
    show_poojas: true,
    show_festivals: true,
    show_gallery: true,
    show_announcements: true,
    enquiry_form_enabled: true,
    online_booking_visible: true,
    online_donation_visible: true,
  },
  localization: {
    default_language: 'en',
    enabled_languages: ['en', 'ta'],
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    date_format: 'DD/MM/YYYY',
    fy_start_month: 4,
  },
  data_backup: {
    last_backup_at: null,
    last_backup_by: null,
  },
  last_changed: {},
};

export function buildMergedTempleSettings(temple) {
  const stored = temple?.temple_settings || {};
  const branding = temple?.branding || {};
  const rt = temple?.receipt_tax_settings || {};
  const pay = temple?.payment_settings || {};
  const comm = temple?.communication_settings || {};

  return {
    profile: {
      name: temple.name || '',
      name_local: temple.name_local || '',
      deity: temple.deity || '',
      category: temple.category || '',
      address: temple.address || '',
      city: temple.city || '',
      state: temple.state || '',
      pincode: temple.pincode || '',
      phone: temple.phone || '',
      email: temple.email || '',
      logo_url: branding.logo_url || '/images/asset_1.png',
      trust_name: temple.trust_name || '',
      reg_number: temple.reg_number || '',
      trustee_name: temple.trustee_name || '',
      trustee_phone: temple.trustee_phone || '',
      trustee_email: temple.trustee_email || '',
      ...DEFAULT_TEMPLE_SETTINGS.profile,
      ...(stored.profile || {}),
    },
    timings: {
      ...DEFAULT_TEMPLE_SETTINGS.timings,
      daily_timings: temple.timings || '',
      ...(stored.timings || {}),
    },
    booking_rules: {
      ...DEFAULT_TEMPLE_SETTINGS.booking_rules,
      ...(stored.booking_rules || {}),
    },
    payments: {
      ...DEFAULT_TEMPLE_SETTINGS.payments,
      provider: pay.provider || DEFAULT_TEMPLE_SETTINGS.payments.provider,
      mode: pay.mode || DEFAULT_TEMPLE_SETTINGS.payments.mode,
      key_id: pay.key_id || '',
      upi_id: pay.upi_id || '',
      display_upi_qr: pay.display_upi ?? true,
      has_secret: Boolean(pay.secret_encrypted),
      ...(stored.payments || {}),
      // Never leak raw secret
      secret_encrypted: undefined,
      secret_masked: pay.secret_encrypted ? '••••••••••••' : '',
    },
    receipts_tax: {
      ...DEFAULT_TEMPLE_SETTINGS.receipts_tax,
      ...rt,
      ...(stored.receipts_tax || {}),
    },
    notifications: {
      ...DEFAULT_TEMPLE_SETTINGS.notifications,
      sender_name: comm.sender_name || temple.name || DEFAULT_TEMPLE_SETTINGS.notifications.sender_name,
      sender_number: comm.whatsapp_number || temple.phone || DEFAULT_TEMPLE_SETTINGS.notifications.sender_number,
      ...(stored.notifications || {}),
      events: {
        ...DEFAULT_TEMPLE_SETTINGS.notifications.events,
        ...(stored.notifications?.events || {}),
      },
      templates: {
        ...DEFAULT_TEMPLE_SETTINGS.notifications.templates,
        ...(stored.notifications?.templates || {}),
      },
    },
    website_mobile: {
      ...DEFAULT_TEMPLE_SETTINGS.website_mobile,
      theme_color: branding.primary_color || DEFAULT_TEMPLE_SETTINGS.website_mobile.theme_color,
      ...(stored.website_mobile || {}),
    },
    localization: {
      ...DEFAULT_TEMPLE_SETTINGS.localization,
      default_language: branding.language || 'en',
      enabled_languages: branding.supported_languages || ['en', 'ta'],
      currency: branding.currency || 'INR',
      timezone: branding.timezone || 'Asia/Kolkata',
      date_format: branding.date_format || 'DD/MM/YYYY',
      fy_start_month: branding.fy_start_month || 4,
      ...(stored.localization || {}),
    },
    data_backup: {
      ...DEFAULT_TEMPLE_SETTINGS.data_backup,
      ...(stored.data_backup || {}),
    },
    last_changed: stored.last_changed || {},
  };
}

// Public read endpoint for Website & Devotee Mobile (no secrets; devotee RLS scope)
router.get('/public/temple-settings', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    if (!Number.isInteger(templeId) || templeId <= 0) {
      return res.status(404).json({ error: 'Temple not found' });
    }
    const pool = await getPgPool();
    const metaRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [templeId]);
    const meta = metaRes.rows[0];
    if (!meta || !['verified', 'suspended'].includes(meta.status)) {
      return res.status(404).json({ error: 'Temple not found' });
    }
    const row = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const { rows } = await client.query(
          `SELECT id, name, name_local, deity, address, city, state, phone, email,
                  branding, timings, receipt_tax_settings, temple_settings
           FROM temples WHERE id = $1 LIMIT 1`,
          [meta.id]
        );
        return rows[0] || null;
      }
    );
    if (!row) return res.status(404).json({ error: 'Temple not found' });
    const merged = buildMergedTempleSettings(row);
    res.json({
      temple_id: row.id,
      profile: {
        name: merged.profile.name,
        name_local: merged.profile.name_local,
        deity: merged.profile.deity,
        address: merged.profile.address,
        city: merged.profile.city,
        state: merged.profile.state,
        phone: merged.profile.phone,
        email: merged.profile.email,
        logo_url: merged.profile.logo_url,
        history_about: merged.profile.history_about,
      },
      timings: merged.timings,
      booking_rules: merged.booking_rules,
      website_mobile: merged.website_mobile,
      localization: merged.localization,
      receipts_tax: {
        receipt_prefix: merged.receipts_tax.receipt_prefix,
        receipt_template_lang: merged.receipts_tax.receipt_template_lang,
        enable_80g: merged.receipts_tax.enable_80g,
        reg_80g_number: merged.receipts_tax.reg_80g_number,
        donation_categories: merged.receipts_tax.donation_categories,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET all 10 sections + audit logs + subscription usage
router.get(
  '/admin/settings',
  requireAuth,
  enforceTenantScope,
  requireAdminPermission('Settings & RBAC', 'view'),
  async (req, res, next) => {
    try {
      const templeId = req.templeId;
      const pool = await getPgPool();
      const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        const templeRes = await client.query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
        const temple = templeRes.rows[0];
        if (!temple) return null;
        const auditRes = await client.query(
          `SELECT id, actor_email, actor_role, action, entity_type, old_value, new_value, created_at
           FROM audit_logs WHERE temple_id = $1 ORDER BY id DESC LIMIT 20`,
          [templeId]
        );
        const usageInfo = await getTempleUsageAndLimits(templeId, { client });
        return { temple, auditLogs: auditRes.rows, usageInfo };
      });
      if (!result) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });

      res.json({
        settings: buildMergedTempleSettings(result.temple),
        auditLogs: result.auditLogs,
        subscription: result.usageInfo,
      });
    } catch (err) {
      next(err);
    }
  }
);

// PUT a single settings section (audited + synced to temples columns)
router.put(
  '/admin/settings/:section',
  requireAuth,
  enforceTenantScope,
  requireAdminPermission('Settings & RBAC', 'edit'),
  async (req, res, next) => {
    try {
      const templeId = req.templeId;
      const section = req.params.section;
      const allowed = [
        'profile',
        'timings',
        'booking_rules',
        'payments',
        'receipts_tax',
        'notifications',
        'website_mobile',
        'localization',
      ];
      if (!allowed.includes(section)) {
        return res.status(400).json({ error: `Invalid settings section: ${section}` });
      }

      const pool = await getPgPool();
      const updatedTemple = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        const existingRes = await client.query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
        const temple = existingRes.rows[0];
        if (!temple) return null;

        const currentMerged = buildMergedTempleSettings(temple);
        const oldSectionValue = currentMerged[section];
        const payload = req.body || {};

        const stored = { ...(temple.temple_settings || {}) };
        stored[section] = { ...(stored[section] || {}), ...payload };
        stored.last_changed = {
          ...(stored.last_changed || {}),
          [section]: {
            by: req.user.email,
            name: req.user.full_name,
            at: new Date().toISOString(),
          },
        };

        // Sync top-level temple columns / JSONB columns for real cross-portal effect
        let branding = { ...(temple.branding || {}) };
        let rt = { ...(temple.receipt_tax_settings || {}) };
        let pay = { ...(temple.payment_settings || {}) };
        let comm = { ...(temple.communication_settings || {}) };

        if (section === 'profile') {
          await client.query(
            `UPDATE temples SET
              name = COALESCE($1, name),
              name_local = COALESCE($2, name_local),
              deity = COALESCE($3, deity),
              category = COALESCE($4, category),
              address = COALESCE($5, address),
              city = COALESCE($6, city),
              state = COALESCE($7, state),
              pincode = COALESCE($8, pincode),
              phone = COALESCE($9, phone),
              email = COALESCE($10, email),
              trust_name = COALESCE($11, trust_name),
              reg_number = COALESCE($12, reg_number),
              trustee_name = COALESCE($13, trustee_name),
              trustee_phone = COALESCE($14, trustee_phone),
              trustee_email = COALESCE($15, trustee_email)
             WHERE id = $16`,
            [
              payload.name ?? null,
              payload.name_local ?? null,
              payload.deity ?? null,
              payload.category ?? null,
              payload.address ?? null,
              payload.city ?? null,
              payload.state ?? null,
              payload.pincode ?? null,
              payload.phone ?? null,
              payload.email ?? null,
              payload.trust_name ?? null,
              payload.reg_number ?? null,
              payload.trustee_name ?? null,
              payload.trustee_phone ?? null,
              payload.trustee_email ?? null,
              templeId,
            ]
          );
          if (payload.logo_url) branding.logo_url = payload.logo_url;
        } else if (section === 'timings' && payload.darshan_sessions) {
          await client.query(`UPDATE temples SET timings = $1 WHERE id = $2`, [payload.darshan_sessions, templeId]);
        } else if (section === 'payments') {
          pay = {
            ...pay,
            provider: payload.provider ?? pay.provider,
            mode: payload.mode ?? pay.mode,
            key_id: payload.key_id ?? pay.key_id,
            upi_id: payload.upi_id ?? pay.upi_id,
            display_upi: payload.display_upi_qr ?? pay.display_upi,
          };
          if (payload.new_secret && String(payload.new_secret).trim()) {
            pay.secret_encrypted = `enc:${Buffer.from(String(payload.new_secret).trim()).toString('base64')}`;
          }
          delete stored.payments.new_secret;
        } else if (section === 'receipts_tax') {
          rt = { ...rt, ...payload };
        } else if (section === 'notifications') {
          comm = {
            ...comm,
            sender_name: payload.sender_name ?? comm.sender_name,
            whatsapp_number: payload.sender_number ?? comm.whatsapp_number,
          };
        } else if (section === 'website_mobile' && payload.theme_color) {
          branding.primary_color = payload.theme_color;
        } else if (section === 'localization') {
          branding = {
            ...branding,
            language: payload.default_language ?? branding.language,
            supported_languages: payload.enabled_languages ?? branding.supported_languages,
            currency: payload.currency ?? branding.currency,
            timezone: payload.timezone ?? branding.timezone,
            date_format: payload.date_format ?? branding.date_format,
            fy_start_month: payload.fy_start_month ?? branding.fy_start_month,
          };
        }

        const updatedRes = await client.query(
          `UPDATE temples
           SET temple_settings = $1::jsonb,
               branding = $2::jsonb,
               receipt_tax_settings = $3::jsonb,
               payment_settings = $4::jsonb,
               communication_settings = $5::jsonb
           WHERE id = $6
           RETURNING *`,
          [
            JSON.stringify(stored),
            JSON.stringify(branding),
            JSON.stringify(rt),
            JSON.stringify(pay),
            JSON.stringify(comm),
            templeId,
          ]
        );

        await writeAuditLog(
          req,
          {
            action: `settings.${section}_updated`,
            entityType: 'temple_settings',
            entityId: String(templeId),
            templeId,
            oldValue: oldSectionValue,
            newValue: buildMergedTempleSettings(updatedRes.rows[0])[section],
          },
          { client, rethrow: true }
        );

        return updatedRes.rows[0];
      });
      if (!updatedTemple) return res.status(404).json({ error: 'Temple not found', code: 'RESOURCE_NOT_FOUND' });

      res.json({
        settings: buildMergedTempleSettings(updatedTemple),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Test-send notification template
router.post(
  '/admin/settings/notifications/test-send',
  requireAuth,
  enforceTenantScope,
  requireAdminPermission('Settings & RBAC', 'edit'),
  async (req, res, next) => {
    try {
      const { event = 'booking_confirm', channel = 'WhatsApp', lang = 'en', phone = '+91 98400 00000', templateText } = req.body || {};
      const rendered = String(templateText || 'Test notification from TempleOS')
        .replace(/\{\{devotee_name\}\}/g, 'Ananya Krishnan')
        .replace(/\{\{service_name\}\}/g, 'Rudra Abhishekam')
        .replace(/\{\{booking_code\}\}/g, 'BK-2026-1001')
        .replace(/\{\{receipt_no\}\}/g, 'TMP-1001')
        .replace(/\{\{amount\}\}/g, '₹751')
        .replace(/\{\{date\}\}/g, new Date().toISOString().slice(0, 10))
        .replace(/\{\{time_slot\}\}/g, '06:30 AM');

      const pool = await getPgPool();
      const log = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        const { rows } = await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, 'Test Recipient', $2, $3, $4, $5, 'delivered')
           RETURNING *`,
          [req.templeId, String(phone).slice(0, 30), channel, `${event}_${lang}_test`, rendered]
        );
        return rows[0];
      });

      res.json({ sent: true, log, rendered });
    } catch (err) {
      next(err);
    }
  }
);

// Manual backup trigger
router.post(
  '/admin/settings/backup',
  requireAuth,
  enforceTenantScope,
  requireAdminPermission('Settings & RBAC', 'edit'),
  async (req, res, next) => {
    try {
      const templeId = req.templeId;
      const pool = await getPgPool();
      const backup = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        const existing = await client.query(`SELECT temple_settings FROM temples WHERE id = $1`, [templeId]);
        const stored = { ...(existing.rows[0]?.temple_settings || {}) };
        stored.data_backup = {
          last_backup_at: new Date().toISOString(),
          last_backup_by: req.user.email,
        };
        stored.last_changed = {
          ...(stored.last_changed || {}),
          data_backup: { by: req.user.email, name: req.user.full_name, at: new Date().toISOString() },
        };
        await client.query(`UPDATE temples SET temple_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(stored), templeId]);
        await writeAuditLog(
          req,
          {
            action: 'settings.manual_backup_requested',
            entityType: 'temple_backup',
            entityId: String(templeId),
            templeId,
            newValue: stored.data_backup,
          },
          { client, rethrow: true }
        );
        return stored.data_backup;
      });
      res.json({ success: true, backup });
    } catch (err) {
      next(err);
    }
  }
);

const EXPORT_MODULE_MAP = {
  devotees: 'Devotees',
  bookings: 'Bookings',
  ledger: 'Finance Ledger',
  donations: 'Donations',
};

const CSV_FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const CSV_PLAIN_NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * RFC 4180 CSV cell serializer with OWASP spreadsheet formula-injection neutralization.
 * Prefixes a leading single quote (`'`) when a raw or leading-whitespace-trimmed string
 * starts with `=`, `+`, `-`, `@`, `\t`, or `\r`. Plain finite numeric values (including
 * PostgreSQL NUMERIC strings like `"-12.50"`) remain unprefixed so finance exports stay numeric.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `"${String(value)}"` : '""';
  }
  if (value instanceof Date) {
    return `"${value.toISOString()}"`;
  }
  const raw = String(value);
  const trimmed = raw.trimStart();
  const isPlainNumeric = CSV_PLAIN_NUMERIC_RE.test(raw);
  const needsPrefix =
    !isPlainNumeric && (CSV_FORMULA_TRIGGER_RE.test(raw) || CSV_FORMULA_TRIGGER_RE.test(trimmed));
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Export CSV (devotees, bookings, ledger, donations) — domain export permission + mandatory audit log
router.get(
  '/admin/settings/export/:entity',
  requireAuth,
  enforceTenantScope,
  (req, res, next) => {
    const moduleName = EXPORT_MODULE_MAP[req.params.entity];
    if (!moduleName) {
      return res.status(400).json({ error: 'Unsupported export entity' });
    }
    return requireAdminPermission(moduleName, 'export')(req, res, next);
  },
  async (req, res, next) => {
    try {
      const templeId = req.templeId;
      const entity = req.params.entity;
      const pool = await getPgPool();
      const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
        let exportRows = [];
        if (entity === 'devotees') {
          exportRows = (await client.query(`SELECT id, full_name, phone, email, gotra, nakshatra, preferred_language FROM devotees WHERE temple_id = $1 ORDER BY id ASC`, [templeId])).rows;
        } else if (entity === 'bookings') {
          exportRows = (await client.query(`SELECT booking_code, devotee_name, devotee_phone, service_name, booking_date, time_slot, amount, payment_mode, status FROM bookings WHERE temple_id = $1 ORDER BY id DESC`, [templeId])).rows;
        } else if (entity === 'ledger') {
          exportRows = (await client.query(`SELECT entry_date, entry_type, category, description, reference_code, amount, payment_mode, status FROM ledger_entries WHERE temple_id = $1 ORDER BY id DESC`, [templeId])).rows;
        } else if (entity === 'donations') {
          exportRows = (await client.query(`SELECT receipt_no, donor_name, donor_phone, cause, amount, payment_method, is_80g, created_at FROM donations WHERE temple_id = $1 ORDER BY id DESC`, [templeId])).rows;
        }

        await writeAuditLog(
          req,
          {
            action: 'data.exported',
            entityType: entity,
            entityId: String(templeId),
            templeId,
            newValue: { entity, row_count: exportRows.length, format: 'csv' },
          },
          { client, rethrow: true }
        );
        return exportRows;
      });

      const headers = rows.length ? Object.keys(rows[0]) : ['empty'];
      const csvLines = [
        headers.join(','),
        ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="templeos-${entity}.csv"`);
      res.send(csvLines.join('\n'));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
