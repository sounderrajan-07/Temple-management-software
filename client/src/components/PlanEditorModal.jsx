import React, { useEffect, useState } from 'react';
import { api } from '../api';

const MODULE_OPTIONS = [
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

const LIMIT_FIELDS = [
  ['max_devotees', 'Max Devotees'],
  ['max_staff', 'Max Staff Users'],
  ['max_terminals', 'Counter Terminals'],
  ['max_services', 'Poojas / Services'],
  ['max_storage_mb', 'Storage (MB)'],
  ['max_sms_credits', 'SMS Credits / mo'],
  ['max_whatsapp_credits', 'WhatsApp Credits / mo'],
  ['max_monthly_bookings', 'Monthly Bookings'],
];

export default function PlanEditorModal({ plan = null, customTemple = null, onClose, onSaved }) {
  const isEdit = Boolean(plan?.id);
  const [tab, setTab] = useState('details');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState(() => ({
    name: customTemple ? `${customTemple.name} Custom Plan` : plan?.name || '',
    tagline: plan?.tagline || '',
    description: plan?.description || '',
    price_monthly: plan?.price_monthly ?? 2999,
    price_yearly: plan?.price_yearly ?? 29990,
    usd_monthly: plan?.prices_by_currency?.USD?.monthly ?? 39,
    usd_yearly: plan?.prices_by_currency?.USD?.yearly ?? 390,
    trial_days: plan?.trial_days ?? 14,
    grace_days: plan?.grace_days ?? 7,
    setup_fee: plan?.setup_fee ?? 0,
    status: plan?.status || 'active',
    sort_order: plan?.sort_order ?? 10,
    is_popular: Boolean(plan?.is_popular),
    is_public: customTemple ? false : plan?.is_public ?? true,
    custom_temple_id: customTemple?.id || plan?.custom_temple_id || null,
    default_modules: plan?.default_modules || ['overview', 'devotees', 'services', ...MODULE_OPTIONS.map((m) => m.key), 'roles'],
    default_limits: {
      max_devotees: plan?.default_limits?.max_devotees ?? 2000,
      max_staff: plan?.default_limits?.max_staff ?? 10,
      max_terminals: plan?.default_limits?.max_terminals ?? 3,
      max_services: plan?.default_limits?.max_services ?? 40,
      max_storage_mb: plan?.default_limits?.max_storage_mb ?? 1000,
      max_sms_credits: plan?.default_limits?.max_sms_credits ?? 500,
      max_whatsapp_credits: plan?.default_limits?.max_whatsapp_credits ?? 500,
      max_monthly_bookings: plan?.default_limits?.max_monthly_bookings ?? 1000,
    },
    override_bullets_text: Array.isArray(plan?.feature_bullets_override)
      ? plan.feature_bullets_override.join('\n')
      : '',
  }));

  function toggleModule(key) {
    const exists = form.default_modules.includes(key);
    setForm({
      ...form,
      default_modules: exists
        ? form.default_modules.filter((m) => m !== key)
        : [...form.default_modules, key],
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        tagline: form.tagline,
        description: form.description,
        price_monthly: Number(form.price_monthly),
        price_yearly: Number(form.price_yearly),
        prices_by_currency: {
          INR: { monthly: Number(form.price_monthly), yearly: Number(form.price_yearly) },
          USD: { monthly: Number(form.usd_monthly), yearly: Number(form.usd_yearly) },
        },
        trial_days: Number(form.trial_days),
        grace_days: Number(form.grace_days),
        setup_fee: Number(form.setup_fee),
        status: form.status,
        sort_order: Number(form.sort_order),
        is_popular: form.is_popular,
        is_public: form.is_public,
        custom_temple_id: form.custom_temple_id,
        default_modules: form.default_modules,
        default_limits: form.default_limits,
        feature_bullets_override: form.override_bullets_text.trim()
          ? form.override_bullets_text.split('\n').map((s) => s.trim()).filter(Boolean)
          : null,
      };

      let saved;
      if (isEdit) {
        saved = await api.patch(`/super/plans/${plan.id}`, payload);
      } else {
        saved = await api.post('/super/plans', payload);
      }
      if (onSaved) await onSaved(saved);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 portal-overlay-backdrop z-50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={customTemple ? `Custom Plan for ${customTemple.name}` : isEdit ? `Edit Plan ${plan.name}` : 'Create Subscription Plan'}
    >
      <form onSubmit={handleSubmit} className="portal-modal-panel rounded-md max-w-3xl w-full shadow-xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between bg-surface-container-low">
          <div>
            <h2 className="font-display text-headline-md">
              {customTemple ? `Custom Plan for ${customTemple.name}` : isEdit ? `Edit Plan: ${plan.name}` : 'Create Subscription Plan'}
            </h2>
            <p className="text-label-sm text-on-surface-variant">
              Editing a plan never silently alters existing temples.
            </p>
          </div>
          <button type="button" aria-label="Close plan editor" onClick={onClose} className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded hover:bg-surface-container text-ink">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="px-6 pt-3 border-b border-outline-variant flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('details')}
            className={`min-h-[44px] px-3.5 py-2 rounded-t text-label-md font-label ${tab === 'details' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-ink'}`}
          >
            1. Pricing &amp; Visibility
          </button>
          <button
            type="button"
            onClick={() => setTab('entitlements')}
            className={`min-h-[44px] px-3.5 py-2 rounded-t text-label-md font-label ${tab === 'entitlements' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-ink'}`}
          >
            2. Entitlements Matrix (Modules &amp; Limits)
          </button>
        </div>

        <div className="p-6 max-h-[68vh] overflow-y-auto">
          {error && <div className="mb-4 p-3 rounded bg-error-container text-on-error-container text-body-md">{error}</div>}

          {tab === 'details' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Plan Name *</label>
                <input aria-label="Plan Name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  required
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Tagline</label>
                <input aria-label="Tagline"
                  type="text"
                  value={form.tagline}
                  onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-label-md text-on-surface-variant mb-1">Description</label>
                <textarea aria-label="Description"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Monthly Price (₹ INR)</label>
                <input aria-label="Monthly Price (₹ INR)"
                  type="number"
                  min="0"
                  value={form.price_monthly}
                  onChange={(e) => setForm({ ...form, price_monthly: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Annual Price (₹ INR)</label>
                <input aria-label="Annual Price (₹ INR)"
                  type="number"
                  min="0"
                  value={form.price_yearly}
                  onChange={(e) => setForm({ ...form, price_yearly: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Monthly Price ($ USD)</label>
                <input aria-label="Monthly Price ($ USD)"
                  type="number"
                  min="0"
                  value={form.usd_monthly}
                  onChange={(e) => setForm({ ...form, usd_monthly: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Annual Price ($ USD)</label>
                <input aria-label="Annual Price ($ USD)"
                  type="number"
                  min="0"
                  value={form.usd_yearly}
                  onChange={(e) => setForm({ ...form, usd_yearly: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label className="block text-label-md text-on-surface-variant mb-1">Trial Days</label>
                  <input aria-label="Trial Days"
                    type="number"
                    min="0"
                    value={form.trial_days}
                    onChange={(e) => setForm({ ...form, trial_days: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                </div>
                <div>
                  <label className="block text-label-md text-on-surface-variant mb-1">Grace Days</label>
                  <input aria-label="Grace Days"
                    type="number"
                    min="0"
                    value={form.grace_days}
                    onChange={(e) => setForm({ ...form, grace_days: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                </div>
                <div>
                  <label className="block text-label-md text-on-surface-variant mb-1">Setup Fee (₹)</label>
                  <input aria-label="Setup Fee (₹)"
                    type="number"
                    min="0"
                    value={form.setup_fee}
                    onChange={(e) => setForm({ ...form, setup_fee: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                </div>
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Status</label>
                <select aria-label="Status"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                >
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Sort Order</label>
                <input aria-label="Sort Order"
                  type="number"
                  value={form.sort_order}
                  onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </div>
              <label className="flex items-center gap-2 text-body-md">
                <input
                  type="checkbox"
                  checked={form.is_popular}
                  onChange={(e) => setForm({ ...form, is_popular: e.target.checked })}
                  className="w-4 h-4 accent-primary"
                />
                Mark as &quot;Most Popular&quot;
              </label>
              <label className="flex items-center gap-2 text-body-md">
                <input
                  type="checkbox"
                  checked={form.is_public}
                  onChange={(e) => setForm({ ...form, is_public: e.target.checked })}
                  className="w-4 h-4 accent-primary"
                />
                Publicly visible on pricing page
              </label>
            </div>
          )}

          {tab === 'entitlements' && (
            <div className="flex flex-col gap-5">
              <div>
                <div className="text-label-md font-semibold mb-2">Default Modules Included</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MODULE_OPTIONS.map((m) => (
                    <label key={m.key} className="p-2.5 rounded-DEFAULT border border-outline-variant flex items-center gap-2 text-body-md cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.default_modules.includes(m.key)}
                        onChange={() => toggleModule(m.key)}
                        className="w-4 h-4 accent-primary"
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-label-md font-semibold mb-2">Default Quota Limits</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {LIMIT_FIELDS.map(([key, label]) => (
                    <div key={key}>
                      <label className="block text-label-sm text-on-surface-variant mb-1">{label}</label>
                      <input
                        type="number"
                        min="0"
                        value={form.default_limits[key]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            default_limits: { ...form.default_limits, [key]: Number(e.target.value) },
                          })
                        }
                        className="w-full min-h-[44px] px-2.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono text-body-md"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-label-md font-semibold mb-1">
                  Feature Bullets Override (Optional — leave blank to auto-generate from entitlements)
                </label>
                <textarea
                  rows={3}
                  placeholder="One bullet per line..."
                  value={form.override_bullets_text}
                  onChange={(e) => setForm({ ...form, override_bullets_text: e.target.value })}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-outline-variant flex justify-end gap-2 bg-surface-container-low">
          <button type="button" onClick={onClose} className="min-h-[44px] px-4 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
            {saving ? 'Saving…' : isEdit ? 'Save Plan' : 'Create Plan'}
          </button>
        </div>
      </form>
    </div>
  );
}
