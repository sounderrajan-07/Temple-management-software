import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../api';

const ALL_MODULES = [
  { id: 'overview', label: 'Overview Dashboard' },
  { id: 'devotees', label: 'Devotees Directory' },
  { id: 'services', label: 'Poojas & Services' },
  { id: 'counter', label: 'Fast Counter POS' },
  { id: 'bookings', label: 'Booking Calendar' },
  { id: 'finance', label: 'Finance & Ledger' },
  { id: 'festivals', label: 'Festivals & Events' },
  { id: 'communications', label: 'Communication Hub' },
  { id: 'roles', label: 'Roles & RBAC' },
];

const DEFAULT_FORM = {
  name: '',
  name_local: '',
  category: 'Shiva',
  management_type: 'Private Trust',
  deity: '',
  address: '',
  country: 'India',
  state: 'Tamil Nadu',
  city: '',
  pincode: '',
  phone: '',
  email: '',
  slug: '',
  trust_name: '',
  reg_number: '',
  trustee_name: '',
  trustee_phone: '',
  trustee_email: '',
  admin_name: '',
  admin_email: '',
  admin_phone: '',
  send_invite_only: false,
  plan_id: 3,
  billing_cycle: 'monthly',
  trial_days: 14,
  start_date: new Date().toISOString().slice(0, 10),
  payment_mode: 'pay_later',
  is_free_pilot: false,
  pilot_expiry: '',
  enabled_modules: ALL_MODULES.map((m) => m.id),
  limit_overrides: { max_staff: '', max_monthly_bookings: '' },
  branding: {
    primary_color: '#E8751A',
    logo_url: '/images/asset_1.png',
    language: 'en',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    date_format: 'DD/MM/YYYY',
  },
};

export default function AddTempleWizardModal({ onClose, onCreated, initialRegistration = null }) {
  const [step, setStep] = useState(initialRegistration ? 2 : 1);
  const [plans, setPlans] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [draftId, setDraftId] = useState(null);
  const [availability, setAvailability] = useState({ slugAvailable: true, emailAvailable: true, phoneAvailable: true });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const [form, setForm] = useState(() => {
    if (!initialRegistration) return DEFAULT_FORM;
    return {
      ...DEFAULT_FORM,
      registration_temple_id: initialRegistration.id,
      name: initialRegistration.name || '',
      name_local: initialRegistration.name_local || '',
      category: initialRegistration.category || 'Shiva',
      management_type: initialRegistration.management_type || 'Private Trust',
      deity: initialRegistration.deity || '',
      address: initialRegistration.address || '',
      country: initialRegistration.country || 'India',
      state: initialRegistration.state || '',
      city: initialRegistration.city || '',
      pincode: initialRegistration.pincode || '',
      phone: initialRegistration.phone || '',
      email: initialRegistration.email || '',
      slug: initialRegistration.slug || '',
      trust_name: initialRegistration.trust_name || '',
      reg_number: initialRegistration.reg_number || '',
      plan_id: initialRegistration.plan_id || 3,
      admin_email: initialRegistration.email || '',
      admin_phone: initialRegistration.phone || '',
    };
  });

  useEffect(() => {
    api.get('/plans').then(setPlans).catch(() => {});
    if (!initialRegistration) {
      api.get('/super/drafts').then(setDrafts).catch(() => {});
    }
  }, [initialRegistration]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function autoSlug(val) {
    return val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  }

  async function checkDup(overrides = {}) {
    const slug = overrides.slug ?? form.slug;
    const email = overrides.admin_email ?? form.admin_email;
    const phone = overrides.phone ?? form.phone;
    const qs = new URLSearchParams();
    if (slug) qs.set('slug', slug);
    if (email) qs.set('email', email);
    if (phone) qs.set('phone', phone);
    if (form.registration_temple_id) qs.set('excludeTempleId', form.registration_temple_id);
    if (!qs.toString()) return;
    try {
      const res = await api.get(`/super/temples/check-availability?${qs.toString()}`);
      setAvailability(res);
    } catch {
      // ignore transient check failure
    }
  }

  async function handleSaveDraft() {
    setError('');
    try {
      const saved = await api.post('/super/drafts', {
        id: draftId,
        temple_name: form.name || 'Untitled Temple',
        step,
        payload: form,
      });
      setDraftId(saved.id);
      const list = await api.get('/super/drafts');
      setDrafts(list);
    } catch (err) {
      setError(err.message);
    }
  }

  function loadDraft(d) {
    setDraftId(d.id);
    setForm({ ...DEFAULT_FORM, ...(d.payload || {}) });
    setStep(d.step || 1);
  }

  function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, branding: { ...prev.branding, logo_url: reader.result } }));
    };
    reader.readAsDataURL(file);
  }

  function toggleModule(modId) {
    setForm((prev) => {
      const exists = prev.enabled_modules.includes(modId);
      return {
        ...prev,
        enabled_modules: exists
          ? prev.enabled_modules.filter((m) => m !== modId)
          : [...prev.enabled_modules, modId],
      };
    });
  }

  async function handleCreate() {
    setError('');
    setSubmitting(true);
    try {
      const res = await api.post('/super/temples', form);
      if (draftId) {
        api.delete(`/super/drafts/${draftId}`).catch(() => {});
      }
      setResult(res);
      if (onCreated) onCreated(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const selectedPlan = plans.find((p) => Number(p.id) === Number(form.plan_id));
  const steps = ['Temple Details', 'Trustee & Admin', 'Plan & Trial', 'Modules & Limits', 'Branding & Locale', 'Review & Create'];

  return (
    <div
      className="fixed inset-0 portal-overlay-backdrop z-50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={initialRegistration ? `Approve & Onboard ${initialRegistration.name}` : 'Add New Temple'}
    >
      <div className="portal-modal-panel rounded-md max-w-4xl w-full shadow-xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between bg-surface-container-low">
          <div>
            <h2 className="font-display text-headline-md text-on-surface">
              {initialRegistration ? `Approve & Onboard: ${initialRegistration.name}` : 'Add New Temple'}
            </h2>
            <p className="text-label-md text-on-surface-variant">
              Step {step} of 6 — {steps[step - 1]}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!result && !initialRegistration && (
              <button
                type="button"
                onClick={handleSaveDraft}
                className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md hover:bg-surface-container"
              >
                Save Draft
              </button>
            )}
            <button type="button" aria-label="Close wizard" onClick={onClose} className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded hover:bg-surface-container text-ink">
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        {/* Stepper Bar */}
        {!result && (
          <div className="px-6 py-3 border-b border-outline-variant flex flex-wrap gap-2 bg-surface-container-lowest">
            {steps.map((label, idx) => {
              const sNum = idx + 1;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setStep(sNum)}
                  className={`min-h-[44px] px-3 py-1.5 rounded-full text-label-sm transition ${
                    step === sNum
                      ? 'bg-primary text-on-primary font-semibold'
                      : step > sNum
                      ? 'bg-status-confirmed-bg text-status-confirmed'
                      : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {sNum}. {label}
                </button>
              );
            })}
          </div>
        )}

        {/* Saved Drafts Bar */}
        {!result && !initialRegistration && drafts.length > 0 && (
          <div className="px-6 py-2 bg-tertiary-container/40 border-b border-outline-variant flex flex-wrap items-center gap-2 text-label-sm">
            <span className="font-semibold">Resume Draft:</span>
            {drafts.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => loadDraft(d)}
                className="min-h-[44px] px-3 py-1.5 rounded bg-surface text-ink border border-outline hover:bg-primary-container"
              >
                {d.temple_name} (Step {d.step})
              </button>
            ))}
          </div>
        )}

        <div className="p-6 max-h-[70vh] overflow-y-auto">
          {error && (
            <div className="mb-4 p-3 rounded-DEFAULT bg-error-container text-on-error-container text-body-md">
              {error}
            </div>
          )}

          {/* Post-Create Go-Live Checklist */}
          {result ? (
            <div className="flex flex-col gap-5">
              <div className="p-4 rounded-md bg-status-confirmed-bg border border-status-confirmed/30">
                <div className="font-display text-title-lg text-status-confirmed">
                  Temple Onboarded Successfully: {result.temple.name}
                </div>
                <p className="text-body-md text-on-surface mt-1">
                  Tenant ID #{result.temple.id} • Slug: <span className="font-mono">{result.temple.slug}</span>
                </p>
              </div>

              <div className="p-4 rounded-md bg-primary-container text-on-primary-container border border-primary/30">
                <div className="text-label-md font-semibold">
                  Temple Admin Credentials (Shown Once)
                </div>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-body-md">
                  <div>
                    Email: <span className="font-mono font-semibold">{result.adminCredentials.email}</span>
                  </div>
                  <div>
                    {result.adminCredentials.inviteMode ? (
                      <span>Invite link mode enabled</span>
                    ) : (
                      <span>
                        Temp Password:{' '}
                        <span className="font-mono font-semibold tabular-nums bg-surface text-ink px-2.5 py-1 rounded border border-outline select-all">
                          {result.adminCredentials.tempPassword}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="text-label-md font-semibold text-on-surface">Go-Live Checklist</div>
                {result.checklist.map((item) => (
                  <div key={item.label} className="p-3 rounded-DEFAULT border border-outline-variant flex items-center justify-between">
                    <span className="flex items-center gap-2 text-body-md">
                      <span className="material-symbols-outlined text-status-confirmed text-[18px]">check_circle</span>
                      {item.label}
                    </span>
                    <Link to={item.link} onClick={onClose} className="min-h-[44px] inline-flex items-center text-label-md text-primary-text hover:underline">
                      Open →
                    </Link>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button onClick={onClose} className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Step 1: Temple Details */}
              {step === 1 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Temple Name (English) *</label>
                    <input aria-label="Temple Name (English)"
                      type="text"
                      value={form.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextSlug = form.slug ? form.slug : autoSlug(val);
                        setForm({ ...form, name: val, slug: nextSlug });
                      }}
                      onBlur={() => checkDup()}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      placeholder="e.g. Sri Vadapalani Murugan Temple"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Temple Name (Local Language)</label>
                    <input aria-label="Temple Name (Local Language)"
                      type="text"
                      value={form.name_local}
                      onChange={(e) => setForm({ ...form, name_local: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      placeholder="e.g. ஸ்ரீ வடபழனி முருகன் கோயில்"
                    />
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Presiding Deity *</label>
                    <input aria-label="Presiding Deity"
                      type="text"
                      value={form.deity}
                      onChange={(e) => setForm({ ...form, deity: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      placeholder="e.g. Lord Murugan"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Category</label>
                      <select aria-label="Category"
                        value={form.category}
                        onChange={(e) => setForm({ ...form, category: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      >
                        {['Shiva', 'Vishnu', 'Devi', 'Murugan', 'Ganesha', 'Multi-Deity'].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Management Type</label>
                      <select aria-label="Management Type"
                        value={form.management_type}
                        onChange={(e) => setForm({ ...form, management_type: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      >
                        {['Private Trust', 'HRCE / Govt Endowment', 'Society', 'Family Trust'].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-label-md text-on-surface-variant mb-1">Street Address</label>
                    <input aria-label="Street Address"
                      type="text"
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Country</label>
                      <input aria-label="Country"
                        type="text"
                        value={form.country}
                        onChange={(e) => setForm({ ...form, country: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">State *</label>
                      <input aria-label="State"
                        type="text"
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">City *</label>
                      <input aria-label="City"
                        type="text"
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Pincode</label>
                      <input aria-label="Pincode"
                        type="text"
                        value={form.pincode}
                        onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Temple Phone</label>
                    <input aria-label="Temple Phone"
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      onBlur={() => checkDup()}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                    {!availability.phoneAvailable && (
                      <div className="text-label-sm text-error mt-0.5">Phone already registered to another temple.</div>
                    )}
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Temple Email</label>
                    <input aria-label="Temple Email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-label-md text-on-surface-variant mb-1">Website Slug *</label>
                    <div className="flex items-center gap-2">
                      <span className="text-label-md text-on-surface-variant font-mono">/website/</span>
                      <input
                        type="text"
                        value={form.slug}
                        onChange={(e) => setForm({ ...form, slug: autoSlug(e.target.value) })}
                        onBlur={() => checkDup()}
                        className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => checkDup()}
                        className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                      >
                        Check
                      </button>
                    </div>
                    {form.slug && (
                      <div className={`text-label-sm mt-1 ${availability.slugAvailable ? 'text-status-confirmed' : 'text-error'}`}>
                        {availability.slugAvailable ? '✓ Slug available' : '✕ Slug already taken'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Step 2: Trustee & Temple Admin */}
              {step === 2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2 text-title-md text-on-surface">Trustee / Trust Office Details</div>
                  <input
                    type="text"
                    placeholder="Trustee / Chairman Name"
                    value={form.trustee_name}
                    onChange={(e) => setForm({ ...form, trustee_name: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                  <input
                    type="text"
                    placeholder="Trust Registration No."
                    value={form.reg_number}
                    onChange={(e) => setForm({ ...form, reg_number: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                  <input
                    type="text"
                    placeholder="Trustee Phone"
                    value={form.trustee_phone}
                    onChange={(e) => setForm({ ...form, trustee_phone: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />
                  <input
                    type="email"
                    placeholder="Trustee Email"
                    value={form.trustee_email}
                    onChange={(e) => setForm({ ...form, trustee_email: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  />

                  <div className="sm:col-span-2 pt-3 border-t border-outline-variant text-title-md text-on-surface">
                    Primary Temple Admin Account
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Admin Full Name *</label>
                    <input aria-label="Admin Full Name"
                      type="text"
                      value={form.admin_name}
                      onChange={(e) => setForm({ ...form, admin_name: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Admin Login Email *</label>
                    <input aria-label="Admin Login Email"
                      type="email"
                      value={form.admin_email}
                      onChange={(e) => setForm({ ...form, admin_email: e.target.value })}
                      onBlur={() => checkDup()}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      required
                    />
                    {!availability.emailAvailable && (
                      <div className="text-label-sm text-error mt-0.5">Email already exists in users table.</div>
                    )}
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Admin Phone</label>
                    <input aria-label="Admin Phone"
                      type="text"
                      value={form.admin_phone}
                      onChange={(e) => setForm({ ...form, admin_phone: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-6">
                    <input
                      id="inviteMode"
                      type="checkbox"
                      checked={form.send_invite_only}
                      onChange={(e) => setForm({ ...form, send_invite_only: e.target.checked })}
                      className="w-4 h-4 accent-primary"
                    />
                    <label htmlFor="inviteMode" className="text-body-md">
                      Send invite link instead of showing temp password
                    </label>
                  </div>
                </div>
              )}

              {/* Step 3: Plan & Trial */}
              {step === 3 && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {plans.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => setForm({ ...form, plan_id: p.id })}
                        className={`p-4 rounded-md border text-left ${
                          Number(form.plan_id) === Number(p.id)
                            ? 'border-primary bg-primary-container/50'
                            : 'border-outline-variant hover:bg-surface-container-low'
                        }`}
                      >
                        <div className="flex justify-between items-center">
                          <span className="font-display text-title-lg">{p.name}</span>
                          <span className="font-mono text-label-md">{formatINR(p.price_monthly)}/mo</span>
                        </div>
                        <div className="text-label-sm text-on-surface-variant mt-1">
                          Max {p.max_staff} staff • {p.max_monthly_bookings} bookings/mo
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Billing Cycle</label>
                      <select aria-label="Billing Cycle"
                        value={form.billing_cycle}
                        onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      >
                        <option value="monthly">Monthly</option>
                        <option value="yearly">Annual</option>
                      </select>
                    </div>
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
                      <label className="block text-label-md text-on-surface-variant mb-1">Start Date</label>
                      <input aria-label="Start Date"
                        type="date"
                        value={form.start_date}
                        onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-label-md text-on-surface-variant mb-1">Payment Status</label>
                      <select aria-label="Payment Status"
                        value={form.payment_mode}
                        onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      >
                        <option value="pay_later">Pay Later (Invoice Pending)</option>
                        <option value="manual_paid">Manual Payment Recorded (Mark Paid)</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-center gap-2 pt-2">
                      <label className="min-h-[44px] inline-flex items-center gap-2 text-body-md">
                        <input
                          type="checkbox"
                          checked={form.is_free_pilot}
                          onChange={(e) => setForm({ ...form, is_free_pilot: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                        Free Pilot Program
                      </label>
                      {form.is_free_pilot && (
                        <input
                          type="date"
                          value={form.pilot_expiry}
                          onChange={(e) => setForm({ ...form, pilot_expiry: e.target.value })}
                          className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Step 4: Modules & Limits */}
              {step === 4 && (
                <div className="flex flex-col gap-4">
                  <div className="text-body-md text-on-surface-variant">
                    Default limits from <strong>{selectedPlan?.name || 'selected plan'}</strong>: Max Staff{' '}
                    {selectedPlan?.max_staff || 0}, Max Bookings {selectedPlan?.max_monthly_bookings || 0}. Override if needed:
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      placeholder={`Override Max Staff (default ${selectedPlan?.max_staff || 5})`}
                      value={form.limit_overrides.max_staff}
                      onChange={(e) =>
                        setForm({ ...form, limit_overrides: { ...form.limit_overrides, max_staff: e.target.value } })
                      }
                      className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                    <input
                      type="number"
                      placeholder={`Override Monthly Bookings (default ${selectedPlan?.max_monthly_bookings || 500})`}
                      value={form.limit_overrides.max_monthly_bookings}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          limit_overrides: { ...form.limit_overrides, max_monthly_bookings: e.target.value },
                        })
                      }
                      className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                    {ALL_MODULES.map((m) => (
                      <label
                        key={m.id}
                        className="p-3 rounded-DEFAULT border border-outline-variant flex items-center gap-2.5 cursor-pointer hover:bg-surface-container-low"
                      >
                        <input
                          type="checkbox"
                          checked={form.enabled_modules.includes(m.id)}
                          onChange={() => toggleModule(m.id)}
                          className="w-4 h-4 accent-primary"
                        />
                        <span className="text-body-md">{m.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 5: Branding & Localization */}
              {step === 5 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Temple Logo Upload</label>
                    <input aria-label="Temple Logo Upload" type="file" accept="image/*" onChange={handleLogoUpload} className="w-full text-body-md text-on-surface-variant file:mr-3 file:min-h-[44px] file:px-3 file:py-2 file:rounded-DEFAULT file:border file:border-outline file:bg-surface-container-low file:text-ink file:text-label-md file:font-semibold hover:file:bg-surface-container file:cursor-pointer" />
                    {form.branding.logo_url && (
                      <img
                        src={form.branding.logo_url}
                        alt="Logo preview"
                        className="mt-2 w-14 h-14 rounded-md object-cover border border-outline-variant"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Primary Accent Colour</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={form.branding.primary_color}
                        onChange={(e) =>
                          setForm({ ...form, branding: { ...form.branding, primary_color: e.target.value } })
                        }
                        className="w-12 h-11 rounded border border-outline ring-1 ring-outline/60 ring-offset-2 ring-offset-surface cursor-pointer"
                      />
                      <span className="font-mono text-label-md">{form.branding.primary_color}</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Default Language</label>
                    <select aria-label="Default Language"
                      value={form.branding.language}
                      onChange={(e) => setForm({ ...form, branding: { ...form.branding, language: e.target.value } })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    >
                      <option value="en">English (en)</option>
                      <option value="ta">Tamil (ta)</option>
                      <option value="hi">Hindi (hi)</option>
                      <option value="te">Telugu (te)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Currency</label>
                    <select aria-label="Currency"
                      value={form.branding.currency}
                      onChange={(e) => setForm({ ...form, branding: { ...form.branding, currency: e.target.value } })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="SGD">SGD (S$)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Timezone</label>
                    <input aria-label="Timezone"
                      type="text"
                      value={form.branding.timezone}
                      onChange={(e) => setForm({ ...form, branding: { ...form.branding, timezone: e.target.value } })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-label-md text-on-surface-variant mb-1">Date Format</label>
                    <select aria-label="Date Format"
                      value={form.branding.date_format}
                      onChange={(e) => setForm({ ...form, branding: { ...form.branding, date_format: e.target.value } })}
                      className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    >
                      <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Step 6: Review */}
              {step === 6 && (
                <div className="p-4 rounded-md bg-surface-container-low border border-outline-variant grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md">
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Temple Name</div>
                    <div className="font-semibold">{form.name || '—'}</div>
                  </div>
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Slug &amp; Location</div>
                    <div className="font-mono text-label-md">/{form.slug} • {form.city}, {form.state}</div>
                  </div>
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Temple Admin</div>
                    <div>{form.admin_name} ({form.admin_email})</div>
                  </div>
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Plan &amp; Billing</div>
                    <div>{selectedPlan?.name} • {form.billing_cycle} • {form.is_free_pilot ? 'Free Pilot' : `${form.trial_days}d trial`}</div>
                  </div>
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Enabled Modules</div>
                    <div>{form.enabled_modules.length} modules active</div>
                  </div>
                  <div>
                    <div className="text-label-sm text-on-surface-variant">Localization</div>
                    <div>{form.branding.language.toUpperCase()} • {form.branding.currency} • {form.branding.timezone}</div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="px-6 py-4 border-t border-outline-variant flex items-center justify-between bg-surface-container-low">
            <button
              type="button"
              disabled={step <= (initialRegistration ? 2 : 1)}
              onClick={() => setStep((s) => s - 1)}
              className="min-h-[44px] px-4 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md disabled:opacity-40"
            >
              Previous
            </button>
            {step < 6 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
              >
                Next Step →
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreate}
                className="min-h-[44px] px-5 py-2 rounded-DEFAULT bg-status-confirmed text-on-status-confirmed font-label text-label-md disabled:opacity-50"
              >
                {submitting ? 'Provisioning...' : 'Create Temple & Provision'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
