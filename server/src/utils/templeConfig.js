import crypto from 'crypto';
import { query } from '../db/pool.js';

const ENC_KEY = crypto
  .createHash('sha256')
  .update(process.env.JWT_SECRET || 'templeos_dev_secret_change_in_production')
  .digest();

export const ALL_MODULE_DEFS = [
  { key: 'bookings', label: 'Bookings & Calendar' },
  { key: 'donations', label: 'Donations' },
  { key: 'finance', label: 'Finance & Accounting' },
  { key: 'festivals', label: 'Festivals & Events' },
  { key: 'priest_staff', label: 'Priest / Staff & RBAC' },
  { key: 'annadhanam', label: 'Annadhanam' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'website', label: 'Public Website' },
  { key: 'communications', label: 'Communication Hub' },
  { key: 'reports_basic', label: 'Reports (Basic)' },
  { key: 'reports_advanced', label: 'Reports (Advanced)' },
  { key: 'counter', label: 'Counter POS' },
  { key: 'online_payments', label: 'Online Payments' },
  { key: 'whatsapp', label: 'WhatsApp Alerts' },
  { key: 'sms', label: 'SMS Alerts' },
];

export const DEFAULT_MODULES = [
  'overview',
  'devotees',
  'services',
  'roles',
  ...ALL_MODULE_DEFS.map((m) => m.key),
];

export const DEFAULT_BRANDING = {
  primary_color: '#E8751A',
  secondary_color: '#7A1F2B',
  logo_url: '/images/asset_1.png',
  favicon_url: '/images/asset_1.png',
  theme: 'sacred-ivory',
  custom_domain: '',
  custom_domain_status: 'not_configured',
  language: 'en',
  supported_languages: ['en', 'ta'],
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  date_format: 'DD/MM/YYYY',
  time_format: '12h',
  number_format: 'en-IN',
  fy_start_month: 4,
};

export const DEFAULT_RECEIPT_TAX = {
  receipt_prefix: 'TMP',
  next_receipt_number: 1001,
  enable_80g: true,
  reg_80g_number: '',
  enable_gst: false,
  gstin: '',
  default_tax_pct: 0,
  enable_fcra: false,
  donation_categories: ['Daily Annadhanam', 'Goshala & Cow Care', 'Gopuram Heritage Restoration'],
};

export const DEFAULT_PAYMENT = {
  provider: 'manual',
  mode: 'test',
  key_id: '',
  secret_encrypted: '',
  upi_id: '',
  display_upi: true,
};

export const DEFAULT_COMMUNICATION = {
  sender_name: '',
  sender_email: '',
  whatsapp_number: '',
  templates: {
    booking_confirm: 'Namaste {{devotee_name}}! Your {{service_name}} ({{booking_code}}) on {{date}} at {{time_slot}} is confirmed.',
    receipt: 'Thank you {{devotee_name}} for your {{amount}} offering ({{receipt_no}}).',
    reminder: 'Reminder: {{service_name}} tomorrow at {{time_slot}}.',
  },
};

export function encryptSecret(plainText) {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function sanitizePaymentSettings(paymentSettings = {}) {
  const merged = { ...DEFAULT_PAYMENT, ...(paymentSettings || {}) };
  return {
    provider: merged.provider,
    mode: merged.mode,
    key_id: merged.key_id || '',
    has_secret: Boolean(merged.secret_encrypted),
    upi_id: merged.upi_id || '',
    display_upi: Boolean(merged.display_upi),
  };
}

export function validateUploadUrlOrDataUrl(val, { allowPdf = false, maxBytes = 2 * 1024 * 1024 } = {}) {
  if (!val) return true;
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/images/') && !trimmed.includes('..')) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  // Reject inline SVG (data:image/svg+xml) and unsafe schemes (javascript:, vbscript:, etc.) to prevent stored XSS.
  const pattern = allowPdf
    ? /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf);base64,/i
    : /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
  if (!pattern.test(trimmed)) return false;
  const b64 = trimmed.split(',')[1] || '';
  const approxBytes = Math.ceil((b64.length * 3) / 4);
  return approxBytes <= maxBytes;
}

export function getPlanDefaultLimits(plan) {
  const staff = Number(plan?.max_staff || 5);
  const monthlyBookings = Number(plan?.max_monthly_bookings || 500);
  const fallback = {
    max_devotees: Math.max(monthlyBookings * 2, 500),
    max_staff: staff,
    max_terminals: Math.max(Math.ceil(staff / 3), 1),
    max_services: Math.max(staff * 5, 25),
    max_storage_mb: monthlyBookings >= 10000 ? 5000 : 500,
    max_sms_credits: monthlyBookings >= 10000 ? 5000 : 500,
    max_whatsapp_credits: monthlyBookings >= 10000 ? 5000 : 500,
    max_monthly_bookings: monthlyBookings,
  };
  const dl = plan?.default_limits && typeof plan.default_limits === 'object' ? plan.default_limits : {};
  const merged = { ...fallback };
  for (const k of Object.keys(fallback)) {
    if (dl[k] !== undefined && dl[k] !== null && dl[k] !== '') {
      merged[k] = Number(dl[k]);
    }
  }
  return merged;
}

export function generatePlanFeatureBullets(plan) {
  if (Array.isArray(plan?.feature_bullets_override) && plan.feature_bullets_override.length > 0) {
    return plan.feature_bullets_override;
  }
  const lim = getPlanDefaultLimits(plan);
  const mods = Array.isArray(plan?.default_modules) ? plan.default_modules : DEFAULT_MODULES;
  const bullets = [
    `Up to ${lim.max_staff} Staff Users & ${lim.max_terminals} Counter Terminals`,
    `Up to ${lim.max_devotees.toLocaleString()} Devotees & ${lim.max_monthly_bookings.toLocaleString()} Monthly Bookings`,
    `${lim.max_storage_mb} MB Storage • ${lim.max_whatsapp_credits} WhatsApp / ${lim.max_sms_credits} SMS Credits`,
  ];
  const modLabels = ALL_MODULE_DEFS.filter((m) => mods.includes(m.key)).map((m) => m.label);
  if (modLabels.length > 0) {
    bullets.push(`Modules (${modLabels.length}): ${modLabels.slice(0, 4).join(', ')}${modLabels.length > 4 ? ` +${modLabels.length - 4} more` : ''}`);
  }
  if (Number(plan?.trial_days || 0) > 0) {
    bullets.push(`${plan.trial_days}-day free trial (${plan.grace_days ?? 7}-day grace period)`);
  }
  return bullets;
}

export async function validateAndApplyCoupon({ code, planId, baseAmount, incrementUse = false, client = null }) {
  if (!code || !code.trim()) return { coupon: null, discountAmount: 0 };
  const exec = client ? client.query.bind(client) : query;
  const cleanCode = code.trim().toUpperCase();
  const { rows } = await exec(`SELECT * FROM coupons WHERE UPPER(code) = $1`, [cleanCode]);
  const coupon = rows[0];
  if (!coupon) throw Object.assign(new Error(`Coupon "${cleanCode}" not found.`), { status: 404 });
  if (!coupon.is_active) throw Object.assign(new Error(`Coupon "${cleanCode}" is inactive.`), { status: 400 });

  const today = new Date().toISOString().slice(0, 10);
  if (coupon.valid_from && today < String(coupon.valid_from).slice(0, 10)) {
    throw Object.assign(new Error(`Coupon "${cleanCode}" is not yet valid.`), { status: 400 });
  }
  if (coupon.valid_until && today > String(coupon.valid_until).slice(0, 10)) {
    throw Object.assign(new Error(`Coupon "${cleanCode}" has expired.`), { status: 400 });
  }
  if (Number(coupon.used_count) >= Number(coupon.max_uses)) {
    throw Object.assign(new Error(`Coupon "${cleanCode}" has reached its maximum usage limit (${coupon.max_uses}).`), { status: 400 });
  }
  const applicable = Array.isArray(coupon.applicable_plan_ids) ? coupon.applicable_plan_ids.map(Number) : [];
  if (applicable.length > 0 && !applicable.includes(Number(planId))) {
    throw Object.assign(new Error(`Coupon "${cleanCode}" is not valid for the selected plan.`), { status: 400 });
  }

  const base = Number(baseAmount || 0);
  const rawDiscount =
    coupon.discount_type === 'percent'
      ? Math.round((base * Number(coupon.discount_value)) / 100)
      : Number(coupon.discount_value);
  const discountAmount = Math.min(Math.max(rawDiscount, 0), base);

  if (incrementUse) {
    const upd = await exec(
      `UPDATE coupons SET used_count = used_count + 1 WHERE id = $1 AND used_count < max_uses RETURNING *`,
      [coupon.id]
    );
    if (upd.rows.length === 0) {
      throw Object.assign(new Error(`Coupon "${cleanCode}" has reached its maximum usage limit.`), { status: 400 });
    }
  }

  return { coupon, discountAmount };
}

export async function getTempleUsageAndLimits(templeId, { client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const tRes = await exec(
    `SELECT t.*, sp.name AS plan_name, sp.max_staff, sp.max_monthly_bookings, sp.default_limits, sp.default_modules
     FROM temples t
     LEFT JOIN subscription_plans sp ON sp.id = t.plan_id
     WHERE t.id = $1`,
    [Number(templeId)]
  );
  const temple = tRes.rows[0];
  if (!temple) return null;

  const planDefaults = getPlanDefaultLimits(temple);
  const overrides = temple.limit_overrides || {};

  const devRes = await exec(`SELECT COUNT(*)::int AS cnt FROM devotees WHERE temple_id = $1`, [Number(templeId)]);
  const staffRes = await exec(`SELECT COUNT(*)::int AS cnt FROM users WHERE temple_id = $1 AND role != 'devotee'`, [Number(templeId)]);
  const svcRes = await exec(`SELECT COUNT(*)::int AS cnt FROM poojas_services WHERE temple_id = $1`, [Number(templeId)]);
  const bookRes = await exec(`SELECT COUNT(*)::int AS cnt FROM bookings WHERE temple_id = $1 AND date_trunc('month', created_at) = date_trunc('month', NOW())`, [Number(templeId)]);
  const smsRes = await exec(`SELECT COUNT(*)::int AS cnt FROM notification_logs WHERE temple_id = $1 AND channel ILIKE '%sms%'`, [Number(templeId)]);
  const waRes = await exec(`SELECT COUNT(*)::int AS cnt FROM notification_logs WHERE temple_id = $1 AND channel ILIKE '%whatsapp%'`, [Number(templeId)]);

  const usage = {
    max_devotees: devRes.rows[0].cnt,
    max_staff: staffRes.rows[0].cnt,
    max_terminals: 1,
    max_services: svcRes.rows[0].cnt,
    max_storage_mb: 0,
    max_sms_credits: smsRes.rows[0].cnt,
    max_whatsapp_credits: waRes.rows[0].cnt,
    max_monthly_bookings: bookRes.rows[0].cnt,
  };

  const effectiveLimits = {};
  for (const key of Object.keys(planDefaults)) {
    const ov = overrides[key];
    effectiveLimits[key] = ov !== undefined && ov !== null && ov !== '' ? Number(ov) : planDefaults[key];
  }

  return { temple, planDefaults, overrides, effectiveLimits, usage };
}

export async function checkQuota(templeId, quotaKey, { client = null } = {}) {
  const info = await getTempleUsageAndLimits(templeId, { client });
  if (!info) return { allowed: false, message: 'Temple not found' };
  const limit = info.effectiveLimits[quotaKey];
  const current = info.usage[quotaKey] || 0;
  if (limit !== undefined && limit > 0 && current >= limit) {
    return {
      allowed: false,
      current,
      limit,
      message: `Quota reached for ${quotaKey.replace('max_', '').replace('_', ' ')} (${current}/${limit}). Increase override in Temple 360 or upgrade plan.`,
    };
  }
  return { allowed: true, current, limit };
}

export async function getGlobalDisabledModules({ client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const { rows } = await exec(`SELECT value FROM platform_settings WHERE key = 'feature_flags'`);
  const list = rows[0]?.value?.disabled_modules_global;
  return Array.isArray(list) ? list : [];
}

export async function isModuleEnabled(templeId, moduleKey, { client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const globalDisabledRes = await exec(`SELECT value FROM platform_settings WHERE key = 'feature_flags'`);
  const list = globalDisabledRes.rows[0]?.value?.disabled_modules_global;
  const globalDisabled = Array.isArray(list) ? list : [];
  if (globalDisabled.includes(moduleKey)) return false;

  const { rows } = await exec(`SELECT enabled_modules FROM temples WHERE id = $1`, [Number(templeId)]);
  if (!rows[0]) return false;
  const mods = rows[0].enabled_modules;
  if (!Array.isArray(mods)) return true;
  if (moduleKey === 'priest_staff' && !mods.includes('priest_staff') && mods.includes('roles') && !mods.includes('inventory')) {
    return true;
  }
  return mods.includes(moduleKey);
}
