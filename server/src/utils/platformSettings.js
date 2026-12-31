import net from 'net';
import { query } from '../db/pool.js';
import { encryptSecret } from './templeConfig.js';

export const DEFAULT_PLATFORM_GENERAL = {
  platform_name: 'TempleOS',
  support_email: 'support@templeos.in',
  support_phone: '+91 44 4000 1000',
  default_trial_days: 14,
  default_grace_days: 7,
  invoice_prefix: 'INV',
  maintenance_mode: false,
  maintenance_banner: 'Scheduled platform maintenance is in progress. Some actions may be slower.',
  maintenance_block_temple_logins: false,
  announcement_banner: {
    enabled: false,
    text: '',
    start_date: '',
    end_date: '',
    dismissible: true,
  },
};

export const DEFAULT_LOCALIZATION = {
  enabled_countries: ['India', 'USA', 'Singapore', 'UK'],
  enabled_currencies: ['INR', 'USD', 'SGD', 'GBP'],
  enabled_languages: ['en', 'ta', 'hi', 'te', 'kn'],
  enabled_timezones: ['Asia/Kolkata', 'America/New_York', 'Asia/Singapore', 'Europe/London'],
  country_defaults: {
    India: { currency: 'INR', payment_providers: ['razorpay', 'manual'], tax_label: 'GST' },
    USA: { currency: 'USD', payment_providers: ['stripe', 'manual'], tax_label: 'Sales Tax' },
    Singapore: { currency: 'SGD', payment_providers: ['stripe', 'manual'], tax_label: 'GST' },
    UK: { currency: 'GBP', payment_providers: ['stripe', 'manual'], tax_label: 'VAT' },
  },
};

export const DEFAULT_INTEGRATIONS = {
  email: { provider: 'smtp', host: '', port: 587, user: '', from_email: 'noreply@templeos.in', password_encrypted: '' },
  sms: { provider: 'twilio', account_sid: '', from_number: '', auth_token_encrypted: '' },
  whatsapp: { provider: 'meta_cloud', phone_number_id: '', access_token_encrypted: '' },
  platform_billing: {
    provider: 'razorpay',
    mode: 'test',
    key_id: '',
    secret_encrypted: '',
    webhook_url: '/api/webhooks/billing',
    last_webhook_status: 'Not received yet',
  },
  storage: { provider: 'local_disk', status: 'connected' },
};

export const DEFAULT_FEATURE_FLAGS = {
  disabled_modules_global: [],
  new_registrations_open: true,
  public_pricing_page: true,
  demo_mode_enabled: true,
};

export const DEFAULT_TEMPLATES = {
  temple_approved: {
    subject: 'Welcome to {{platform_name}} — {{temple_name}} is Approved!',
    body: 'Namaste {{admin_name}}, your temple {{temple_name}} has been verified and activated. Login at {{login_url}}.',
    variables: ['platform_name', 'temple_name', 'admin_name', 'login_url'],
  },
  temple_rejected: {
    subject: '{{platform_name}} Verification Update for {{temple_name}}',
    body: 'Namaste, your verification for {{temple_name}} was not approved. Reason: {{reason}}.',
    variables: ['platform_name', 'temple_name', 'reason'],
  },
  trial_ending: {
    subject: 'Your {{platform_name}} trial ends in {{days_left}} days',
    body: 'Namaste {{temple_name}}, your trial ends on {{end_date}}. Please select a plan to continue uninterrupted.',
    variables: ['platform_name', 'temple_name', 'days_left', 'end_date'],
  },
  payment_failed: {
    subject: 'Action Required: Payment failed for {{temple_name}}',
    body: 'Namaste, subscription payment of {{amount}} for {{temple_name}} failed. Please update payment before {{grace_end_date}}.',
    variables: ['temple_name', 'amount', 'grace_end_date'],
  },
  invoice: {
    subject: 'Invoice {{invoice_no}} from {{platform_name}}',
    body: 'Thank you {{temple_name}}. Invoice {{invoice_no}} for {{amount}} is attached.',
    variables: ['platform_name', 'temple_name', 'invoice_no', 'amount'],
  },
  password_reset: {
    subject: '{{platform_name}} Temporary Password',
    body: 'Namaste {{user_name}}, your temporary password is {{temp_password}}. Please change it upon login.',
    variables: ['platform_name', 'user_name', 'temp_password'],
  },
};

export async function getSetting(key, fallback, { client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const { rows } = await exec(`SELECT value FROM platform_settings WHERE key = $1`, [key]);
  if (!rows[0]) return fallback;
  return { ...fallback, ...(rows[0].value || {}) };
}

export async function saveSetting(key, value, updatedBy = 'super_admin', { client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  await exec(
    `INSERT INTO platform_settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, JSON.stringify(value), updatedBy]
  );
}

export function sanitizeIntegrations(raw = {}) {
  const cur = {
    email: { ...DEFAULT_INTEGRATIONS.email, ...(raw.email || {}) },
    sms: { ...DEFAULT_INTEGRATIONS.sms, ...(raw.sms || {}) },
    whatsapp: { ...DEFAULT_INTEGRATIONS.whatsapp, ...(raw.whatsapp || {}) },
    platform_billing: { ...DEFAULT_INTEGRATIONS.platform_billing, ...(raw.platform_billing || {}) },
    storage: { ...DEFAULT_INTEGRATIONS.storage, ...(raw.storage || {}) },
  };
  return {
    email: {
      provider: cur.email.provider,
      host: cur.email.host,
      port: cur.email.port,
      user: cur.email.user,
      from_email: cur.email.from_email,
      has_secret: Boolean(cur.email.password_encrypted),
      masked_secret: cur.email.password_encrypted ? '••••••••' : '',
    },
    sms: {
      provider: cur.sms.provider,
      account_sid: cur.sms.account_sid,
      from_number: cur.sms.from_number,
      has_secret: Boolean(cur.sms.auth_token_encrypted),
      masked_secret: cur.sms.auth_token_encrypted ? '••••••••' : '',
    },
    whatsapp: {
      provider: cur.whatsapp.provider,
      phone_number_id: cur.whatsapp.phone_number_id,
      has_secret: Boolean(cur.whatsapp.access_token_encrypted),
      masked_secret: cur.whatsapp.access_token_encrypted ? '••••••••' : '',
    },
    platform_billing: {
      provider: cur.platform_billing.provider,
      mode: cur.platform_billing.mode,
      key_id: cur.platform_billing.key_id,
      webhook_url: cur.platform_billing.webhook_url,
      last_webhook_status: cur.platform_billing.last_webhook_status,
      has_secret: Boolean(cur.platform_billing.secret_encrypted),
      masked_secret: cur.platform_billing.secret_encrypted ? '••••••••' : '',
    },
    storage: cur.storage,
  };
}

export function mergeIntegrationsForSave(existing = {}, incoming = {}) {
  return {
    email: {
      ...DEFAULT_INTEGRATIONS.email,
      ...(existing.email || {}),
      ...(incoming.email || {}),
      password_encrypted: incoming.email?.password
        ? encryptSecret(incoming.email.password)
        : existing.email?.password_encrypted || '',
    },
    sms: {
      ...DEFAULT_INTEGRATIONS.sms,
      ...(existing.sms || {}),
      ...(incoming.sms || {}),
      auth_token_encrypted: incoming.sms?.auth_token
        ? encryptSecret(incoming.sms.auth_token)
        : existing.sms?.auth_token_encrypted || '',
    },
    whatsapp: {
      ...DEFAULT_INTEGRATIONS.whatsapp,
      ...(existing.whatsapp || {}),
      ...(incoming.whatsapp || {}),
      access_token_encrypted: incoming.whatsapp?.access_token
        ? encryptSecret(incoming.whatsapp.access_token)
        : existing.whatsapp?.access_token_encrypted || '',
    },
    platform_billing: {
      ...DEFAULT_INTEGRATIONS.platform_billing,
      ...(existing.platform_billing || {}),
      ...(incoming.platform_billing || {}),
      secret_encrypted: incoming.platform_billing?.secret_key
        ? encryptSecret(incoming.platform_billing.secret_key)
        : existing.platform_billing?.secret_encrypted || '',
    },
    storage: { ...DEFAULT_INTEGRATIONS.storage, ...(existing.storage || {}), ...(incoming.storage || {}) },
  };
}

export async function testSmtpConnection({ host, port = 587 }) {
  if (!host) return { ok: false, error: 'SMTP host is not configured.' };
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port: Number(port), timeout: 4000 });
    let resolved = false;
    const done = (res) => {
      if (resolved) return;
      resolved = true;
      socket.destroy();
      resolve(res);
    };
    socket.on('data', (chunk) => {
      const msg = chunk.toString();
      if (msg.startsWith('220')) {
        done({ ok: true, message: `Connected to SMTP ${host}:${port} (${msg.trim()})` });
      } else {
        done({ ok: false, error: `Unexpected SMTP greeting: ${msg.trim()}` });
      }
    });
    socket.on('timeout', () => done({ ok: false, error: `SMTP connection timed out (${host}:${port})` }));
    socket.on('error', (err) => done({ ok: false, error: `SMTP error: ${err.message}` }));
  });
}
