import React, { useEffect, useState, useMemo } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { useI18n } from '../../context/I18nContext';
import { Button, DataTable, EmptyState, FormField, StatusBadge, StickySaveBar } from '../../components/ui';

const SECTIONS = [
  { id: 'profile', label: '1. Temple Profile', icon: 'temple_hindu', keywords: 'name deity address trustee hrce logo' },
  { id: 'timings', label: '2. Timings & Darshan', icon: 'schedule', keywords: 'opening closing queue wait break advisory' },
  { id: 'booking_rules', label: '3. Booking Rules', icon: 'event_available', keywords: 'advance window cutoff capacity refund reschedule code' },
  { id: 'payments', label: '4. Payments', icon: 'payments', keywords: 'upi qr razorpay stripe cash drawer mode' },
  { id: 'receipts_tax', label: '5. Receipts & Tax', icon: 'receipt_long', keywords: 'prefix 80g gst fcra bilingual template categories' },
  { id: 'notifications', label: '6. Notifications', icon: 'notifications_active', keywords: 'whatsapp sms email push template test send reminder' },
  { id: 'website_mobile', label: '7. Website & Mobile', icon: 'public', keywords: 'publish theme gallery announcement enquiry online' },
  { id: 'roles_users', label: '8. Roles & Users', icon: 'admin_panel_settings', keywords: 'permissions rbac staff priest counter finance' },
  { id: 'localization', label: '9. Localization', icon: 'translate', keywords: 'language tamil english currency timezone date fy' },
  { id: 'data_backup', label: '10. Data & Backup', icon: 'cloud_download', keywords: 'export csv backup audit log subscription usage' },
];

const EVENT_LABELS = {
  booking_confirm: 'Booking Confirmation',
  booking_reminder: 'Booking Reminder',
  receipt: '80G / Seva Receipt',
  cancellation: 'Cancellation Alert',
  festival: 'Festival Broadcast',
  donation_thanks: 'Donation Thank-You',
};

const CHANNEL_LABELS = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  push: 'Push',
};

const PERMISSION_FIELDS = [
  ['can_view', 'View'],
  ['can_create', 'Create'],
  ['can_edit', 'Edit'],
  ['can_delete', 'Delete'],
  ['can_approve', 'Approve'],
];

export default function SettingsPage() {
  const toast = useToast();
  const { t } = useI18n();
  const [activeSection, setActiveSection] = useState('profile');
  const [sectionSearch, setSectionSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [staffUsers, setStaffUsers] = useState([]);
  const [tplEvent, setTplEvent] = useState('booking_confirm');
  const [tplLang, setTplLang] = useState('en');
  const [testPhone, setTestPhone] = useState('+91 98400 00000');

  function loadAll() {
    setLoading(true);
    setError(null);
    Promise.all([
      api.get('/admin/settings'),
      api.get('/rbac/permissions').catch(() => []),
      api.get('/rbac/users').catch(() => []),
    ])
      .then(([res, perms, users]) => {
        setSettings(res.settings);
        setDraft(JSON.parse(JSON.stringify(res.settings)));
        setAuditLogs(res.auditLogs || []);
        setSubscription(res.subscription || null);
        setPermissions(Array.isArray(perms) ? perms : []);
        setStaffUsers(Array.isArray(users) ? users : []);
        setDirty(false);
      })
      .catch((err) => setError(err.message || 'Access denied or failed to load settings'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadAll();
  }, []);

  const visibleSections = useMemo(() => {
    const q = sectionSearch.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) => s.label.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q)
    );
  }, [sectionSearch]);

  function updateSectionField(section, field, value) {
    setDraft((prev) => ({
      ...prev,
      [section]: {
        ...(prev[section] || {}),
        [field]: value,
      },
    }));
    setDirty(true);
  }

  async function saveActiveSection() {
    if (!draft || activeSection === 'roles_users' || activeSection === 'data_backup') return;
    setSaving(true);
    try {
      const res = await api.put(`/admin/settings/${activeSection}`, draft[activeSection]);
      setSettings(res.settings);
      setDraft(JSON.parse(JSON.stringify(res.settings)));
      setDirty(false);
      toast.push('Settings saved & audit-logged', { tone: 'success' });
      api.get('/admin/settings').then((full) => setAuditLogs(full.auditLogs || [])).catch(() => {});
    } catch (err) {
      toast.push(err.message || 'Failed to save settings', { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestSend() {
    try {
      const templateText = draft?.notifications?.templates?.[tplEvent]?.[tplLang] || '';
      const res = await api.post('/admin/settings/notifications/test-send', {
        event: tplEvent,
        channel: 'WhatsApp',
        lang: tplLang,
        phone: testPhone,
        templateText,
      });
      toast.push(`Test sent: ${res.rendered.slice(0, 80)}...`, { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Test send failed', { tone: 'error' });
    }
  }

  async function handleManualBackup() {
    try {
      const res = await api.post('/admin/settings/backup', {});
      setDraft((prev) => ({ ...prev, data_backup: res.backup }));
      toast.push('Manual backup recorded & audit-logged', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Backup failed', { tone: 'error' });
    }
  }

  async function togglePerm(row, field) {
    try {
      await api.patch(`/rbac/permissions/${row.id}`, { [field]: !row[field] });
      const perms = await api.get('/rbac/permissions');
      setPermissions(perms);
      toast.push(`Updated ${row.role_name} • ${row.module}`, { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Failed to update permission', { tone: 'error' });
    }
  }

  async function downloadCsv(entity) {
    try {
      const token = localStorage.getItem('templeos_token');
      const res = await fetch(`/api/admin/settings/export/${entity}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `templeos-${entity}.csv`;
      a.click();
    } catch {
      toast.push('Export failed', { tone: 'error' });
    }
  }

  if (loading && !draft) {
    return <div className="p-8 text-center text-on-surface-variant">{t('common.loading')}</div>;
  }

  if (error) {
    return (
      <div className="p-6 rounded-md bg-status-cancelled-bg border border-status-cancelled/30 text-status-cancelled">
        <div className="font-title text-title-lg">Settings Access Restricted</div>
        <p className="text-body-md mt-1">{error}</p>
      </div>
    );
  }

  const lastMeta = draft?.last_changed?.[activeSection];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Temple Settings Centre</h1>
          <p className="text-body-md text-on-surface-variant">
            Unified configuration across profile, timings, booking rules, receipts, notifications, website, and RBAC
          </p>
        </div>
        <input
          type="search"
          aria-label="Search settings sections"
          value={sectionSearch}
          onChange={(e) => setSectionSearch(e.target.value)}
          placeholder="Search settings..."
          className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest w-full sm:w-64 text-body-md"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Settings Rail */}
        <aside className="lg:col-span-3 portal-card p-2 flex flex-col gap-1">
          {visibleSections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => {
                if (dirty && !window.confirm('Discard unsaved changes in this section?')) return;
                setDraft(JSON.parse(JSON.stringify(settings)));
                setDirty(false);
                setActiveSection(sec.id);
              }}
              className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-DEFAULT flex items-center gap-2.5 text-label-md font-label transition-colors ${
                activeSection === sec.id
                  ? 'bg-primary text-on-primary font-semibold shadow-sm'
                  : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">{sec.icon}</span>
              <span className="truncate">{sec.label}</span>
            </button>
          ))}
        </aside>

        {/* Right Section Form */}
        <section className="lg:col-span-9 portal-card p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-variant">
            <h2 className="font-title text-title-lg text-on-surface">
              {SECTIONS.find((s) => s.id === activeSection)?.label}
            </h2>
            <span className="text-label-sm tabular-nums text-on-surface-variant">
              {lastMeta
                ? `Last changed by ${lastMeta.by} • ${new Date(lastMeta.at).toLocaleString('en-IN')}`
                : 'Default configuration'}
            </span>
          </div>

          {activeSection === 'profile' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Temple Name (English)" required>
                <input
                  type="text"
                  value={draft.profile.name}
                  onChange={(e) => updateSectionField('profile', 'name', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Temple Name (Tamil / Local)">
                <input
                  type="text"
                  value={draft.profile.name_local}
                  onChange={(e) => updateSectionField('profile', 'name_local', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Main Deity">
                <input
                  type="text"
                  value={draft.profile.deity}
                  onChange={(e) => updateSectionField('profile', 'deity', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Category">
                <input
                  type="text"
                  value={draft.profile.category}
                  onChange={(e) => updateSectionField('profile', 'category', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Phone">
                <input
                  type="text"
                  value={draft.profile.phone}
                  onChange={(e) => updateSectionField('profile', 'phone', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Email">
                <input
                  type="email"
                  value={draft.profile.email}
                  onChange={(e) => updateSectionField('profile', 'email', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Address" className="sm:col-span-2">
                <input
                  type="text"
                  value={draft.profile.address}
                  onChange={(e) => updateSectionField('profile', 'address', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Trust Name">
                <input
                  type="text"
                  value={draft.profile.trust_name}
                  onChange={(e) => updateSectionField('profile', 'trust_name', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Registration / HRCE Number">
                <input
                  type="text"
                  value={draft.profile.hrce_number || draft.profile.reg_number}
                  onChange={(e) => updateSectionField('profile', 'hrce_number', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="Trustee Name">
                <input
                  type="text"
                  value={draft.profile.trustee_name}
                  onChange={(e) => updateSectionField('profile', 'trustee_name', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Map Pin / Coordinates">
                <input
                  type="text"
                  placeholder="13.0338, 80.2699"
                  value={draft.profile.map_pin}
                  onChange={(e) => updateSectionField('profile', 'map_pin', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="History / About (feeds public website)" className="sm:col-span-2">
                <textarea
                  rows={3}
                  value={draft.profile.history_about}
                  onChange={(e) => updateSectionField('profile', 'history_about', e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
            </div>
          )}

          {activeSection === 'timings' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Daily Opening Time">
                <input
                  type="text"
                  value={draft.timings.opening_time}
                  onChange={(e) => updateSectionField('timings', 'opening_time', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Daily Closing Time">
                <input
                  type="text"
                  value={draft.timings.closing_time}
                  onChange={(e) => updateSectionField('timings', 'closing_time', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Darshan Sessions" className="sm:col-span-2">
                <input
                  type="text"
                  value={draft.timings.darshan_sessions}
                  onChange={(e) => updateSectionField('timings', 'darshan_sessions', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Break Times">
                <input
                  type="text"
                  value={draft.timings.break_times}
                  onChange={(e) => updateSectionField('timings', 'break_times', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Default Queue Wait (mins)">
                <input
                  type="number"
                  value={draft.timings.default_queue_wait_mins}
                  onChange={(e) => updateSectionField('timings', 'default_queue_wait_mins', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
            </div>
          )}

          {activeSection === 'booking_rules' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Advance Booking Window (days)" hint="Enforced on Counter, Website & Mobile">
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={draft.booking_rules.advance_window_days}
                  onChange={(e) => updateSectionField('booking_rules', 'advance_window_days', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="Same-Day Cutoff (hours before slot)">
                <input
                  type="number"
                  min="0"
                  value={draft.booking_rules.same_day_cutoff_hours}
                  onChange={(e) => updateSectionField('booking_rules', 'same_day_cutoff_hours', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="Default Slot Duration (mins)">
                <input
                  type="number"
                  value={draft.booking_rules.default_slot_duration_mins}
                  onChange={(e) => updateSectionField('booking_rules', 'default_slot_duration_mins', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="Booking Code Format">
                <input
                  type="text"
                  value={draft.booking_rules.booking_code_format}
                  onChange={(e) => updateSectionField('booking_rules', 'booking_code_format', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="Cancellation Window (hours)">
                <input
                  type="number"
                  value={draft.booking_rules.cancellation_window_hours}
                  onChange={(e) => updateSectionField('booking_rules', 'cancellation_window_hours', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="Refund Policy">
                <select
                  value={draft.booking_rules.refund_policy}
                  onChange={(e) => updateSectionField('booking_rules', 'refund_policy', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="full">Full Refund</option>
                  <option value="partial">Partial Refund (50%)</option>
                  <option value="none">No Refund</option>
                </select>
              </FormField>
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {[
                  ['capacity_enforcement', 'Enforce slot capacity'],
                  ['reschedule_allowed', 'Allow devotee reschedule'],
                  ['waitlist_enabled', 'Enable waitlist when full'],
                  ['online_enabled', 'Enable online booking'],
                  ['counter_enabled', 'Enable counter POS booking'],
                ].map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2.5 p-2.5 min-h-[44px] rounded-DEFAULT border border-outline-variant bg-surface-container-low cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.booking_rules[k])}
                      onChange={(e) => updateSectionField('booking_rules', k, e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span className="text-body-md text-on-surface">{lbl}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'payments' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Temple UPI ID">
                <input
                  type="text"
                  placeholder="templetrust@icici"
                  value={draft.payments.upi_id}
                  onChange={(e) => updateSectionField('payments', 'upi_id', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="Gateway Provider">
                <select
                  value={draft.payments.provider}
                  onChange={(e) => updateSectionField('payments', 'provider', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="manual">Manual / Counter Only</option>
                  <option value="razorpay">Razorpay</option>
                  <option value="stripe">Stripe</option>
                </select>
              </FormField>
              <FormField label="Mode">
                <select
                  value={draft.payments.mode}
                  onChange={(e) => updateSectionField('payments', 'mode', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="test">Test / Sandbox</option>
                  <option value="live">Live Production</option>
                </select>
              </FormField>
              <FormField label="API Key ID">
                <input
                  type="text"
                  value={draft.payments.key_id}
                  onChange={(e) => updateSectionField('payments', 'key_id', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="New API Secret (stored encrypted, never displayed)" className="sm:col-span-2">
                <input
                  type="password"
                  placeholder={draft.payments.has_secret ? '•••••••••••• (leave blank to keep existing)' : 'Enter secret key'}
                  value={draft.payments.new_secret || ''}
                  onChange={(e) => updateSectionField('payments', 'new_secret', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <label className="flex items-center gap-2.5 p-2.5 min-h-[44px] rounded-DEFAULT border border-outline-variant bg-surface-container-low cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.payments.display_upi_qr)}
                  onChange={(e) => updateSectionField('payments', 'display_upi_qr', e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>Display UPI QR on Counter &amp; Website</span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 min-h-[44px] rounded-DEFAULT border border-outline-variant bg-surface-container-low cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.payments.require_day_close)}
                  onChange={(e) => updateSectionField('payments', 'require_day_close', e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>Require Counter Cash Drawer Day-Close</span>
              </label>
            </div>
          )}

          {activeSection === 'receipts_tax' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Receipt Prefix" hint="Used for next generated donation/seva receipt">
                <input
                  type="text"
                  value={draft.receipts_tax.receipt_prefix}
                  onChange={(e) => updateSectionField('receipts_tax', 'receipt_prefix', e.target.value.toUpperCase())}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono uppercase"
                />
              </FormField>
              <FormField label="Next Receipt Number">
                <input
                  type="number"
                  value={draft.receipts_tax.next_receipt_number}
                  onChange={(e) => updateSectionField('receipts_tax', 'next_receipt_number', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="Receipt Template Language">
                <select
                  value={draft.receipts_tax.receipt_template_lang}
                  onChange={(e) => updateSectionField('receipts_tax', 'receipt_template_lang', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="bilingual">Bilingual (English + தமிழ்)</option>
                  <option value="en">English Only</option>
                  <option value="ta">Tamil Only (தமிழ்)</option>
                </select>
              </FormField>
              <FormField label="80G Registration Number">
                <input
                  type="text"
                  value={draft.receipts_tax.reg_80g_number}
                  onChange={(e) => updateSectionField('receipts_tax', 'reg_80g_number', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="GSTIN (if GST enabled)">
                <input
                  type="text"
                  value={draft.receipts_tax.gstin}
                  onChange={(e) => updateSectionField('receipts_tax', 'gstin', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </FormField>
              <FormField label="Default GST %">
                <input
                  type="number"
                  value={draft.receipts_tax.default_tax_pct}
                  onChange={(e) => updateSectionField('receipts_tax', 'default_tax_pct', Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  ['enable_80g', '80G Tax Exemption'],
                  ['enable_gst', 'GST Enabled'],
                  ['enable_fcra', 'FCRA Enabled'],
                ].map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2 p-2.5 min-h-[44px] rounded-DEFAULT border border-outline-variant bg-surface-container-low cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.receipts_tax[k])}
                      onChange={(e) => updateSectionField('receipts_tax', k, e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>
              <FormField label="Donation Categories (comma-separated)" className="sm:col-span-2">
                <input
                  type="text"
                  value={(draft.receipts_tax.donation_categories || []).join(', ')}
                  onChange={(e) =>
                    updateSectionField(
                      'receipts_tax',
                      'donation_categories',
                      e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                    )
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
            </div>
          )}

          {activeSection === 'notifications' && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Sender Name">
                  <input
                    type="text"
                    value={draft.notifications.sender_name}
                    onChange={(e) => updateSectionField('notifications', 'sender_name', e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                </FormField>
                <FormField label="WhatsApp / SMS Sender Number">
                  <input
                    type="text"
                    value={draft.notifications.sender_number}
                    onChange={(e) => updateSectionField('notifications', 'sender_number', e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                  />
                </FormField>
              </div>

              <div>
                <h3 className="font-label text-label-lg font-semibold text-on-surface mb-2">
                  Channels Per Event
                </h3>
                <div className="overflow-x-auto border border-outline-variant rounded-DEFAULT">
                  <table className="w-full min-w-[560px] text-left text-body-md">
                    <thead className="bg-surface-container text-label-md text-on-surface-variant">
                      <tr>
                        <th className="px-4 py-2.5 whitespace-nowrap">Event</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">WhatsApp</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">SMS</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">Email</th>
                        <th className="px-3 py-2.5 text-center whitespace-nowrap">Push</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {Object.keys(EVENT_LABELS).map((evKey) => {
                        const row = draft.notifications.events?.[evKey] || {};
                        return (
                          <tr key={evKey}>
                            <td className="px-4 py-2.5 font-medium whitespace-nowrap">{EVENT_LABELS[evKey]}</td>
                            {['whatsapp', 'sms', 'email', 'push'].map((ch) => (
                              <td key={ch} className="px-3 py-1.5 text-center">
                                <label className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(row[ch])}
                                    aria-label={`${EVENT_LABELS[evKey]} ${CHANNEL_LABELS[ch]} channel`}
                                    onChange={(e) => {
                                      const nextEvents = {
                                        ...(draft.notifications.events || {}),
                                        [evKey]: { ...row, [ch]: e.target.checked },
                                      };
                                      updateSectionField('notifications', 'events', nextEvents);
                                    }}
                                    className="w-4 h-4 accent-primary"
                                  />
                                </label>
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Notification template event"
                      value={tplEvent}
                      onChange={(e) => setTplEvent(e.target.value)}
                      className="min-h-[44px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                    >
                      <option value="booking_confirm">Booking Confirm</option>
                      <option value="booking_reminder">Booking Reminder</option>
                      <option value="receipt">Receipt</option>
                    </select>
                    <select
                      aria-label="Notification template language"
                      value={tplLang}
                      onChange={(e) => setTplLang(e.target.value)}
                      className="min-h-[44px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                    >
                      <option value="en">English</option>
                      <option value="ta">Tamil (தமிழ்)</option>
                      <option value="hi">Hindi (हिन्दी)</option>
                    </select>
                  </div>
                  <span className="text-label-sm font-mono text-on-surface-variant min-w-0 break-words">
                    Variables: {'{{devotee_name}}'}, {'{{service_name}}'}, {'{{booking_code}}'}, {'{{date}}'}, {'{{time_slot}}'}
                  </span>
                </div>
                <textarea
                  rows={3}
                  aria-label="Notification template message"
                  value={draft.notifications.templates?.[tplEvent]?.[tplLang] || ''}
                  onChange={(e) => {
                    const nextTpls = {
                      ...(draft.notifications.templates || {}),
                      [tplEvent]: {
                        ...(draft.notifications.templates?.[tplEvent] || {}),
                        [tplLang]: e.target.value,
                      },
                    };
                    updateSectionField('notifications', 'templates', nextTpls);
                  }}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Test phone number"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    className="min-w-0 min-h-[44px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums text-label-md"
                  />
                  <Button variant="outline" size="sm" icon="send" onClick={handleTestSend}>
                    Test Send
                  </Button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'website_mobile' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Theme Accent Colour">
                <input
                  type="color"
                  value={draft.website_mobile.theme_color || '#7A1F2B'}
                  onChange={(e) => updateSectionField('website_mobile', 'theme_color', e.target.value)}
                  className="h-11 w-24 rounded-DEFAULT border border-outline ring-1 ring-outline/60 ring-offset-2 ring-offset-surface cursor-pointer"
                />
              </FormField>
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['published', 'Public Website Published'],
                  ['show_poojas', 'Show Poojas Catalog'],
                  ['show_festivals', 'Show Festivals Section'],
                  ['show_gallery', 'Show Photo Gallery'],
                  ['show_announcements', 'Show Announcements'],
                  ['enquiry_form_enabled', 'Enable Devotee Enquiry Form'],
                  ['online_booking_visible', 'Online Booking Visible'],
                  ['online_donation_visible', 'Online 80G Donation Visible'],
                ].map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2.5 p-2.5 min-h-[44px] rounded-DEFAULT border border-outline-variant bg-surface-container-low cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.website_mobile[k])}
                      onChange={(e) => updateSectionField('website_mobile', k, e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'roles_users' && (
            <div className="flex flex-col gap-5">
              <div className="overflow-x-auto border border-outline-variant rounded-DEFAULT">
                <table className="w-full min-w-[760px] text-left text-body-md">
                  <thead className="bg-surface-container text-label-md text-on-surface-variant">
                    <tr>
                      <th className="px-4 py-2.5 whitespace-nowrap">Role</th>
                      <th className="px-4 py-2.5 whitespace-nowrap">Module</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">View</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Create</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Edit</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Delete</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Approve</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {permissions.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2 capitalize font-medium whitespace-nowrap">{p.role_name.replace('_', ' ')}</td>
                        <td className="px-4 py-2 whitespace-nowrap">{p.module}</td>
                        {PERMISSION_FIELDS.map(([f, action]) => (
                          <td key={f} className="px-3 py-1.5 text-center">
                            <label className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(p[f])}
                                aria-label={`${p.role_name.replace(/_/g, ' ')} ${p.module} ${action} permission`}
                                onChange={() => togglePerm(p, f)}
                                className="w-4 h-4 accent-primary"
                              />
                            </label>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h3 className="font-title text-title-md text-on-surface mb-2">
                  Temple Staff (<span className="tabular-nums">{staffUsers.length}</span>)
                </h3>
                {staffUsers.length ? (
                  <div className="divide-y divide-outline-variant border border-outline-variant rounded-DEFAULT">
                    {staffUsers.map((u) => (
                      <div key={u.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-body-md">
                        <div className="min-w-0">
                          <div className="font-medium break-words">{u.full_name}</div>
                          <div className="text-label-sm text-on-surface-variant break-all">{u.email}</div>
                        </div>
                        <StatusBadge status={u.is_active ? 'active' : 'inactive'} label={u.role.replace('_', ' ')} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="No staff users assigned yet"
                    description="Staff and priests added to this temple will appear here with their assigned roles."
                  />
                )}
              </div>
            </div>
          )}

          {activeSection === 'localization' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Default Language">
                <select
                  value={draft.localization.default_language}
                  onChange={(e) => updateSectionField('localization', 'default_language', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="en">English (en)</option>
                  <option value="ta">Tamil (ta)</option>
                </select>
              </FormField>
              <FormField label="Currency">
                <select
                  value={draft.localization.currency}
                  onChange={(e) => updateSectionField('localization', 'currency', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="SGD">SGD (S$)</option>
                </select>
              </FormField>
              <FormField label="Timezone">
                <input
                  type="text"
                  value={draft.localization.timezone}
                  onChange={(e) => updateSectionField('localization', 'timezone', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                />
              </FormField>
              <FormField label="Date Format">
                <select
                  value={draft.localization.date_format}
                  onChange={(e) => updateSectionField('localization', 'date_format', e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </select>
              </FormField>
            </div>
          )}

          {activeSection === 'data_backup' && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" icon="download" onClick={() => downloadCsv('devotees')}>
                  Export Devotees CSV
                </Button>
                <Button variant="outline" size="sm" icon="download" onClick={() => downloadCsv('bookings')}>
                  Export Bookings CSV
                </Button>
                <Button variant="outline" size="sm" icon="download" onClick={() => downloadCsv('ledger')}>
                  Export Ledger CSV
                </Button>
                <Button variant="outline" size="sm" icon="download" onClick={() => downloadCsv('donations')}>
                  Export Donations CSV
                </Button>
                <Button variant="primary" size="sm" icon="backup" onClick={handleManualBackup}>
                  Request Manual Backup
                </Button>
              </div>
              {draft.data_backup?.last_backup_at && (
                <div className="text-label-md text-on-surface-variant tabular-nums">
                  Last backup: {new Date(draft.data_backup.last_backup_at).toLocaleString('en-IN')} by {draft.data_backup.last_backup_by}
                </div>
              )}
              {subscription && (
                <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md">
                  <div className="font-label text-label-lg font-semibold mb-2">Subscription &amp; Plan Usage</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-label-md tabular-nums">
                    <div>Devotees: <strong>{subscription.usage?.devotees ?? 0}</strong> / {subscription.effectiveLimits?.max_devotees ?? '∞'}</div>
                    <div>Monthly Bookings: <strong>{subscription.usage?.monthly_bookings ?? 0}</strong> / {subscription.effectiveLimits?.max_monthly_bookings ?? '∞'}</div>
                    <div>Services: <strong>{subscription.usage?.services ?? 0}</strong></div>
                    <div>Staff: <strong>{subscription.usage?.staff_users ?? 0}</strong></div>
                  </div>
                </div>
              )}
              <div>
                <h3 className="font-title text-title-md mb-2">Recent Temple Audit Logs</h3>
                {auditLogs.length ? (
                  <DataTable
                    columns={[
                      { key: 'created_at', label: 'Time', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.created_at).toLocaleString('en-IN') },
                      { key: 'actor_email', label: 'Actor', className: 'whitespace-nowrap' },
                      { key: 'action', label: 'Action', className: 'font-mono text-label-sm whitespace-nowrap' },
                    ]}
                    rows={auditLogs}
                    pageSize={6}
                  />
                ) : (
                  <EmptyState
                    title="No audit log entries yet"
                    description="Settings changes, backups, and staff actions will be recorded here automatically for temple oversight."
                  />
                )}
              </div>
            </div>
          )}

          <StickySaveBar
            dirty={dirty}
            saving={saving}
            onSave={saveActiveSection}
            onReset={() => {
              setDraft(JSON.parse(JSON.stringify(settings)));
              setDirty(false);
            }}
          />
        </section>
      </div>
    </div>
  );
}
