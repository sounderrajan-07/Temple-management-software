import React, { useEffect, useState } from 'react';
import { api } from '../../api';

const TABS = [
  { id: 'platform', label: '1. Platform & Maintenance' },
  { id: 'localization', label: '2. Localization Defaults' },
  { id: 'integrations', label: '3. Integrations & Secrets' },
  { id: 'flags', label: '4. Global Feature Flags' },
  { id: 'templates', label: '5. Email / Msg Templates' },
];

const ALL_MODULES = [
  'bookings', 'donations', 'finance', 'festivals', 'priest_staff', 'annadhanam',
  'inventory', 'website', 'communications', 'reports_basic', 'reports_advanced',
  'counter', 'online_payments', 'whatsapp', 'sms',
];

export default function PlatformSettingsPage() {
  const [tab, setTab] = useState('platform');
  const [cfg, setCfg] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [secrets, setSecrets] = useState({ email_pwd: '', sms_token: '', wa_token: '', billing_secret: '' });
  const [testResult, setTestResult] = useState(null);
  const [launchCheck, setLaunchCheck] = useState(null);
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function load() {
    setLoadError('');
    api.get('/super/settings').then(setCfg).catch((err) => setLoadError(err.message || 'Failed to load platform settings'));
  }

  useEffect(() => {
    load();
  }, []);

  if (loadError) {
    return (
      <div className="p-6 rounded-md bg-status-cancelled-bg border border-status-cancelled/30 text-status-cancelled flex flex-wrap items-center justify-between gap-4">
        <span>{loadError}</span>
        <button type="button" onClick={load} className="px-3 py-1.5 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-current text-label-md">Retry</button>
      </div>
    );
  }

  if (!cfg) return <div className="p-8 text-on-surface-variant">Loading platform settings...</div>;

  async function saveSection(payload, msg = 'Settings saved & audit logged.') {
    await api.put('/super/settings', payload);
    load();
    showToast(msg);
  }

  async function runTest(endpoint, body = {}) {
    setTestResult({ loading: true });
    try {
      const res = await api.post(`/super/settings/${endpoint}`, body);
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err.message });
    }
  }

  function toggleGlobalKill(mod) {
    const cur = cfg.feature_flags.disabled_modules_global || [];
    const next = cur.includes(mod) ? cur.filter((x) => x !== mod) : [...cur, mod];
    setCfg({ ...cfg, feature_flags: { ...cfg.feature_flags, disabled_modules_global: next } });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Platform Settings</h1>
          <p className="text-body-md text-on-surface-variant">
            Global configuration, maintenance mode, encrypted integrations, feature kill-switches, and templates
          </p>
        </div>
        {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT font-label text-label-md ${
              tab === t.id ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest border border-outline-variant'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Platform & Maintenance */}
      {tab === 'platform' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ps-platform-name" className="block text-label-md text-on-surface-variant mb-1">Platform Name</label>
              <input id="ps-platform-name" type="text" value={cfg.platform_general.platform_name} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, platform_name: e.target.value } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-support-email" className="block text-label-md text-on-surface-variant mb-1">Support Email</label>
              <input id="ps-support-email" type="email" value={cfg.platform_general.support_email} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, support_email: e.target.value } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-support-phone" className="block text-label-md text-on-surface-variant mb-1">Support Phone</label>
              <input id="ps-support-phone" type="text" value={cfg.platform_general.support_phone} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, support_phone: e.target.value } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-trial-days" className="block text-label-md text-on-surface-variant mb-1">Default Trial Days</label>
              <input id="ps-trial-days" type="number" value={cfg.platform_general.default_trial_days} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, default_trial_days: Number(e.target.value) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline tabular-nums" />
            </div>
            <div>
              <label htmlFor="ps-grace-days" className="block text-label-md text-on-surface-variant mb-1">Default Grace Days</label>
              <input id="ps-grace-days" type="number" value={cfg.platform_general.default_grace_days} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, default_grace_days: Number(e.target.value) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline tabular-nums" />
            </div>
            <div>
              <label htmlFor="ps-invoice-prefix" className="block text-label-md text-on-surface-variant mb-1">Invoice Prefix</label>
              <input id="ps-invoice-prefix" type="text" value={cfg.platform_general.invoice_prefix} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, invoice_prefix: e.target.value } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline font-mono" />
            </div>
          </div>

          <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <h3 className="font-title text-title-md">Maintenance Mode</h3>
            <label className="flex items-center gap-2 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.platform_general.maintenance_mode)} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, maintenance_mode: e.target.checked } })} className="w-4 h-4 accent-primary shrink-0" />
              Enable Maintenance Mode Banner across Temple Admin
            </label>
            <input type="text" aria-label="Maintenance banner text" placeholder="Maintenance banner text..." value={cfg.platform_general.maintenance_banner} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, maintenance_banner: e.target.value } })} className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            <label className="flex items-center gap-2 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.platform_general.maintenance_block_temple_logins)} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, maintenance_block_temple_logins: e.target.checked } })} className="w-4 h-4 accent-primary shrink-0" />
              Block temple user logins during maintenance (Super Admin / Platform roles exempt)
            </label>
          </div>

          <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <h3 className="font-title text-title-md">Announcement Banner to Temple Admins</h3>
            <label className="flex items-center gap-2 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.platform_general.announcement_banner?.enabled)} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, announcement_banner: { ...cfg.platform_general.announcement_banner, enabled: e.target.checked } } })} className="w-4 h-4 accent-primary shrink-0" />
              Show Announcement Banner
            </label>
            <input type="text" aria-label="Announcement banner message" placeholder="Announcement message..." value={cfg.platform_general.announcement_banner?.text || ''} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, announcement_banner: { ...cfg.platform_general.announcement_banner, text: e.target.value } } })} className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            <label className="flex items-center gap-2 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.platform_general.announcement_banner?.dismissible)} onChange={(e) => setCfg({ ...cfg, platform_general: { ...cfg.platform_general, announcement_banner: { ...cfg.platform_general.announcement_banner, dismissible: e.target.checked } } })} className="w-4 h-4 accent-primary shrink-0" />
              Dismissible by Temple Admin
            </label>
          </div>

          <div className="flex justify-end">
            <button type="button" onClick={() => saveSection({ platform_general: cfg.platform_general })} className="px-5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Platform Settings
            </button>
          </div>
        </div>
      )}

      {/* 2. Localization */}
      {tab === 'localization' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ps-enabled-countries" className="block text-label-md text-on-surface-variant mb-1">Enabled Countries (comma-separated)</label>
              <input id="ps-enabled-countries" type="text" value={(cfg.localization_defaults.enabled_countries || []).join(', ')} onChange={(e) => setCfg({ ...cfg, localization_defaults: { ...cfg.localization_defaults, enabled_countries: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-enabled-currencies" className="block text-label-md text-on-surface-variant mb-1">Enabled Currencies</label>
              <input id="ps-enabled-currencies" type="text" value={(cfg.localization_defaults.enabled_currencies || []).join(', ')} onChange={(e) => setCfg({ ...cfg, localization_defaults: { ...cfg.localization_defaults, enabled_currencies: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-enabled-languages" className="block text-label-md text-on-surface-variant mb-1">Enabled Languages</label>
              <input id="ps-enabled-languages" type="text" value={(cfg.localization_defaults.enabled_languages || []).join(', ')} onChange={(e) => setCfg({ ...cfg, localization_defaults: { ...cfg.localization_defaults, enabled_languages: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
            <div>
              <label htmlFor="ps-enabled-timezones" className="block text-label-md text-on-surface-variant mb-1">Enabled Timezones</label>
              <input id="ps-enabled-timezones" type="text" value={(cfg.localization_defaults.enabled_timezones || []).join(', ')} onChange={(e) => setCfg({ ...cfg, localization_defaults: { ...cfg.localization_defaults, enabled_timezones: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline" />
            </div>
          </div>
          <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
            <div className="text-label-md font-semibold mb-2">Country-Wise Defaults</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md">
              {Object.entries(cfg.localization_defaults.country_defaults || {}).map(([country, info]) => (
                <div key={country} className="p-3 rounded bg-surface-container-lowest border border-outline-variant">
                  <strong>{country}</strong>: {info.currency} • Tax: {info.tax_label} • Providers: {(info.payment_providers || []).join(', ')}
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => saveSection({ localization_defaults: cfg.localization_defaults })} className="px-5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Localization Defaults
            </button>
          </div>
        </div>
      )}

      {/* 3. Integrations */}
      {tab === 'integrations' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-5">
          {testResult && !testResult.loading && (
            <div className={`p-3 rounded-DEFAULT border text-body-md ${testResult.ok ? 'bg-status-confirmed-bg border-status-confirmed/30 text-status-confirmed' : 'bg-error-container border-error/30 text-on-error-container'}`}>
              {testResult.ok ? testResult.message : testResult.error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-md border border-outline-variant flex flex-col gap-2.5">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h3 className="font-title text-title-md">Email (SMTP)</h3>
                <button type="button" onClick={() => runTest('test-email', { host: cfg.integrations.email.host, port: cfg.integrations.email.port })} className="px-2.5 py-1 min-h-[44px] sm:min-h-0 rounded border border-outline text-label-sm">
                  Test Email
                </button>
              </div>
              <input type="text" aria-label="SMTP host" placeholder="SMTP Host (e.g. smtp.gmail.com)" value={cfg.integrations.email.host} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, email: { ...cfg.integrations.email, host: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="number" aria-label="SMTP port" placeholder="Port" value={cfg.integrations.email.port} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, email: { ...cfg.integrations.email, port: Number(e.target.value) } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline tabular-nums" />
                <input type="text" aria-label="SMTP username" placeholder="Username" value={cfg.integrations.email.user} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, email: { ...cfg.integrations.email, user: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
              </div>
              <input type="password" aria-label="SMTP password" placeholder={cfg.integrations.email.has_secret ? 'Password saved (••••••••)' : 'SMTP Password'} value={secrets.email_pwd} onChange={(e) => setSecrets({ ...secrets, email_pwd: e.target.value })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
            </div>

            <div className="p-4 rounded-md border border-outline-variant flex flex-col gap-2.5">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h3 className="font-title text-title-md">SMS (Twilio)</h3>
                <button type="button" onClick={() => runTest('test-sms', { account_sid: cfg.integrations.sms.account_sid })} className="px-2.5 py-1 min-h-[44px] sm:min-h-0 rounded border border-outline text-label-sm">
                  Test SMS
                </button>
              </div>
              <input type="text" aria-label="Twilio Account SID" placeholder="Account SID" value={cfg.integrations.sms.account_sid} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, sms: { ...cfg.integrations.sms, account_sid: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline font-mono" />
              <input type="text" aria-label="Twilio from number" placeholder="From Number" value={cfg.integrations.sms.from_number} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, sms: { ...cfg.integrations.sms, from_number: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
              <input type="password" aria-label="Twilio auth token" placeholder={cfg.integrations.sms.has_secret ? 'Auth Token saved (••••••••)' : 'Auth Token'} value={secrets.sms_token} onChange={(e) => setSecrets({ ...secrets, sms_token: e.target.value })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
            </div>

            <div className="p-4 rounded-md border border-outline-variant flex flex-col gap-2.5">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h3 className="font-title text-title-md">WhatsApp Cloud API</h3>
                <button type="button" onClick={() => runTest('test-whatsapp', { phone_number_id: cfg.integrations.whatsapp.phone_number_id })} className="px-2.5 py-1 min-h-[44px] sm:min-h-0 rounded border border-outline text-label-sm">
                  Test WhatsApp
                </button>
              </div>
              <input type="text" aria-label="WhatsApp phone number ID" placeholder="Phone Number ID" value={cfg.integrations.whatsapp.phone_number_id} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, whatsapp: { ...cfg.integrations.whatsapp, phone_number_id: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline font-mono" />
              <input type="password" aria-label="WhatsApp access token" placeholder={cfg.integrations.whatsapp.has_secret ? 'Access Token saved (••••••••)' : 'Access Token'} value={secrets.wa_token} onChange={(e) => setSecrets({ ...secrets, wa_token: e.target.value })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
            </div>

            <div className="p-4 rounded-md border border-outline-variant flex flex-col gap-2.5">
              <h3 className="font-title text-title-md">Platform Billing Gateway</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select aria-label="Billing gateway provider" value={cfg.integrations.platform_billing.provider} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, platform_billing: { ...cfg.integrations.platform_billing, provider: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline">
                  <option value="razorpay">Razorpay</option>
                  <option value="stripe">Stripe</option>
                </select>
                <select aria-label="Billing gateway mode" value={cfg.integrations.platform_billing.mode} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, platform_billing: { ...cfg.integrations.platform_billing, mode: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline">
                  <option value="test">Test</option>
                  <option value="live">Live</option>
                </select>
              </div>
              <input type="text" aria-label="Billing gateway public key ID" placeholder="Public Key ID" value={cfg.integrations.platform_billing.key_id} onChange={(e) => setCfg({ ...cfg, integrations: { ...cfg.integrations, platform_billing: { ...cfg.integrations.platform_billing, key_id: e.target.value } } })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline font-mono" />
              <input type="password" aria-label="Billing gateway secret key" placeholder={cfg.integrations.platform_billing.has_secret ? 'Secret saved (••••••••)' : 'Secret Key'} value={secrets.billing_secret} onChange={(e) => setSecrets({ ...secrets, billing_secret: e.target.value })} className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline" />
              <div className="text-label-sm text-on-surface-variant break-words">
                Webhook: <span className="font-mono break-all">{cfg.integrations.platform_billing.webhook_url}</span> • Status: {cfg.integrations.platform_billing.last_webhook_status} • Storage: <strong>{cfg.integrations.storage.status}</strong>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                saveSection({
                  integrations: {
                    email: { ...cfg.integrations.email, password: secrets.email_pwd || undefined },
                    sms: { ...cfg.integrations.sms, auth_token: secrets.sms_token || undefined },
                    whatsapp: { ...cfg.integrations.whatsapp, access_token: secrets.wa_token || undefined },
                    platform_billing: { ...cfg.integrations.platform_billing, secret_key: secrets.billing_secret || undefined },
                    storage: cfg.integrations.storage,
                  },
                });
                setSecrets({ email_pwd: '', sms_token: '', wa_token: '', billing_secret: '' });
              }}
              className="px-5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-primary text-on-primary font-label"
            >
              Save Integrations (Encrypt Secrets)
            </button>
          </div>
        </div>
      )}

      {/* 4. Global Feature Flags */}
      {tab === 'flags' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-3 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.feature_flags.new_registrations_open)} onChange={(e) => setCfg({ ...cfg, feature_flags: { ...cfg.feature_flags, new_registrations_open: e.target.checked } })} className="w-4 h-4 accent-primary shrink-0" />
              Public Temple Registrations Open (when unchecked, public signup is hidden; Super Admin + Add Temple wizard still works)
            </label>
            <label className="flex items-center gap-3 text-body-md min-h-[44px] sm:min-h-0">
              <input type="checkbox" checked={Boolean(cfg.feature_flags.public_pricing_page)} onChange={(e) => setCfg({ ...cfg, feature_flags: { ...cfg.feature_flags, public_pricing_page: e.target.checked } })} className="w-4 h-4 accent-primary shrink-0" />
              Public Pricing Page Enabled
            </label>
          </div>

          <div className="p-4 rounded-md border border-status-pending/40 bg-status-pending-bg/30 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="font-title text-title-md text-on-surface">Demo Kill Switch (Testing vs Production)</h3>
                <p className="text-body-md text-on-surface-variant">
                  When OFF, all Quick Demo Login buttons, pre-filled demo credentials, and password hints are hidden across Sign In modals and public pages.
                </p>
              </div>
              <label className="flex items-center gap-2 font-label text-label-md cursor-pointer min-h-[44px] sm:min-h-0">
                <input
                  type="checkbox"
                  checked={cfg.feature_flags.demo_mode_enabled !== false}
                  onChange={(e) => setCfg({ ...cfg, feature_flags: { ...cfg.feature_flags, demo_mode_enabled: e.target.checked } })}
                  className="w-4 h-4 accent-primary shrink-0"
                />
                <span>{cfg.feature_flags.demo_mode_enabled !== false ? 'Demo Mode ON (Testing)' : 'Demo Mode KILLED (Production Safe)'}</span>
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-outline-variant">
            <h3 className="font-title text-title-md mb-2">Global Module Kill-Switches (Check to disable platform-wide)</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {ALL_MODULES.map((m) => (
                <label key={m} className="p-2.5 rounded-DEFAULT border border-outline-variant flex items-center gap-2 text-body-md min-h-[44px] sm:min-h-0">
                  <input
                    type="checkbox"
                    checked={(cfg.feature_flags.disabled_modules_global || []).includes(m)}
                    onChange={() => toggleGlobalKill(m)}
                    className="w-4 h-4 accent-error shrink-0"
                  />
                  <span className="capitalize">{m.replace('_', ' ')}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="button" onClick={() => saveSection({ feature_flags: cfg.feature_flags })} className="px-5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Feature Flags
            </button>
          </div>

          {/* Launch Readiness Checklist */}
          <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-title text-title-md">Production Launch Readiness Checklist</h3>
                <p className="text-label-sm text-on-surface-variant">Disable demo logins, rotate default passwords, revoke all sessions, and verify logged-out security</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await api.get('/super/launch/security-check').catch(() => null);
                  if (res) setLaunchCheck(res);
                }}
                className="px-3 py-1.5 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline text-label-md"
              >
                Run Security Check
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await api.post('/super/launch/kill-demo', {});
                  load();
                  showToast('Demo Kill Switch activated (demo_mode_enabled = false).');
                }}
                className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-error text-on-error text-label-md font-label"
              >
                1. Kill Demo Access
              </button>
              <button
                type="button"
                onClick={async () => {
                  const r = await api.post('/super/launch/revoke-all-sessions', {});
                  showToast(`Revoked ${r.revokedCount} active sessions.`);
                }}
                className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline text-label-md font-label"
              >
                2. Invalidate All Sessions
              </button>
              <button
                type="button"
                onClick={async () => {
                  const r = await api.post('/super/launch/rotate-demo-passwords', {});
                  showToast(`Rotated ${r.rotatedCount} demo account passwords.`);
                }}
                className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT border border-outline text-label-md font-label"
              >
                3. Rotate Demo Passwords
              </button>
            </div>
            {launchCheck && (
              <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-label-sm tabular-nums break-words">
                demo_mode_enabled={String(launchCheck.demo_mode_enabled)} • active_sessions={launchCheck.active_sessions} • audit_logs={launchCheck.audit_count} • ai_enabled={String(launchCheck.ai_enabled)} • pii_routes_locked={String(launchCheck.pii_routes_locked)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Templates */}
      {tab === 'templates' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
          {Object.entries(cfg.platform_templates || {}).map(([key, tpl]) => (
            <div key={key} className="p-4 rounded-DEFAULT border border-outline-variant flex flex-col gap-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <strong className="capitalize">{key.replace('_', ' ')}</strong>
                <span className="font-mono text-label-sm text-on-surface-variant break-all">
                  Vars: {(tpl.variables || []).map((v) => `{{${v}}}`).join(', ')}
                </span>
              </div>
              <input
                type="text"
                aria-label={`${key.replace('_', ' ')} template subject`}
                value={tpl.subject}
                onChange={(e) => setCfg({ ...cfg, platform_templates: { ...cfg.platform_templates, [key]: { ...tpl, subject: e.target.value } } })}
                className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-DEFAULT border border-outline font-medium"
              />
              <textarea
                rows={2}
                aria-label={`${key.replace('_', ' ')} template body`}
                value={tpl.body}
                onChange={(e) => setCfg({ ...cfg, platform_templates: { ...cfg.platform_templates, [key]: { ...tpl, body: e.target.value } } })}
                className="px-3 py-1.5 rounded-DEFAULT border border-outline text-body-md"
              />
            </div>
          ))}
          <div className="flex justify-end">
            <button type="button" onClick={() => saveSection({ platform_templates: cfg.platform_templates })} className="px-5 py-2 min-h-[44px] sm:min-h-[38px] rounded-DEFAULT bg-primary text-on-primary font-label">
              Save Templates
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
