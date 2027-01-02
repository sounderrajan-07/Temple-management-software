import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';
import TempleCustomizationTab from '../../components/TempleCustomizationTab';
import PlanEditorModal from '../../components/PlanEditorModal';
import { Modal } from '../../components/ui';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'profile', label: 'Profile' },
  { id: 'verification', label: 'Verification' },
  { id: 'subscription', label: 'Subscription' },
  { id: 'users', label: 'Users' },
  { id: 'customization', label: 'Customization' },
  { id: 'activity', label: 'Activity' },
  { id: 'support', label: 'Support' },
];

export default function Temple360Page() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { startImpersonation } = useAuth();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') || 'overview');
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [editForm, setEditForm] = useState({});
  const [verifNotes, setVerifNotes] = useState('');
  const [tempPwdInfo, setTempPwdInfo] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [showSuspendBox, setShowSuspendBox] = useState(false);
  const [resetOverridesOnPlan, setResetOverridesOnPlan] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [couponCode, setCouponCode] = useState('');
  const [couponPreview, setCouponPreview] = useState(null);
  const [showCustomPlanModal, setShowCustomPlanModal] = useState(false);
  const [impReason, setImpReason] = useState('');
  const [showImpModal, setShowImpModal] = useState(false);
  const [toast, setToast] = useState('');
  const [piiRevealed, setPiiRevealed] = useState(false);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function maskEmail(value) {
    if (!value) return '—';
    const str = String(value);
    const [local, domain] = str.split('@');
    if (!domain) return maskPhone(str);
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
  }

  function maskPhone(value) {
    if (!value) return '—';
    const str = String(value).trim();
    if (str.length <= 4) return '••••';
    return `${'•'.repeat(Math.min(6, Math.max(4, str.length - 4)))}${str.slice(-4)}`;
  }

  function maskContact(value) {
    if (!value) return '';
    return String(value).includes('@') ? maskEmail(value) : maskPhone(value);
  }

  function displayContact(value) {
    return piiRevealed ? value || '—' : maskContact(value) || '—';
  }

  function load() {
    api.get(`/super/temples/${id}`).then((res) => {
      setData(res);
      setEditForm(res.temple);
      setVerifNotes(res.temple.verification_notes || '');
      setSelectedPlanId(String(res.temple.plan_id || ''));
    });
  }

  useEffect(() => {
    load();
    api.get('/super/plans').then(setPlans).catch(() => {});
  }, [id]);

  if (!data) return <div className="p-8 text-muted">Loading Temple 360...</div>;

  const { temple, kpis, subscription, subscriptionsHistory, invoices, users, auditLogs, tickets } = data;

  async function saveProfile(e) {
    e.preventDefault();
    try {
      await api.patch(`/super/temples/${id}`, editForm);
      load();
      showToast('Temple profile updated & audit logged.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleStatus(targetStatus) {
    try {
      await api.patch(`/super/temples/${id}/status`, {
        status: targetStatus,
        reason: suspendReason,
      });
      setShowSuspendBox(false);
      setSuspendReason('');
      load();
      showToast(`Temple status set to ${targetStatus}.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleVerification(verification_status) {
    try {
      await api.patch(`/super/temples/${id}/verification`, {
        verification_status,
        verification_notes: verifNotes,
      });
      load();
      showToast(`Verification updated: ${verification_status}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleAssignPlan(planId) {
    try {
      await api.patch(`/super/temples/${id}/plan`, {
        plan_id: Number(planId),
        billing_cycle: billingCycle,
        reset_overrides: resetOverridesOnPlan,
        coupon_code: couponCode.trim() || undefined,
      });
      setCouponCode('');
      setCouponPreview(null);
      load();
      showToast(resetOverridesOnPlan ? 'Plan updated and overrides reset.' : 'Plan updated (overrides preserved).');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function previewCoupon() {
    if (!couponCode.trim()) return;
    try {
      const res = await api.post('/super/coupons/validate', {
        code: couponCode,
        plan_id: Number(selectedPlanId),
        billing_cycle: billingCycle,
      });
      setCouponPreview(res);
    } catch (err) {
      setCouponPreview({ error: err.message });
    }
  }

  async function resetUserPassword(u) {
    const res = await api.post(`/super/temples/${id}/users/${u.id}/reset-password`, {});
    setTempPwdInfo(res);
    load();
  }

  async function toggleUserActive(u) {
    await api.patch(`/super/temples/${id}/users/${u.id}/toggle`, {});
    load();
  }

  async function handleImpersonate(e) {
    e.preventDefault();
    try {
      const res = await api.post(`/super/impersonate/${id}`, { reason: impReason });
      startImpersonation(res.token, res.user, res.expiresAt);
      setShowImpModal(false);
      navigate('/admin/overview');
    } catch (err) {
      showToast(err.message);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header */}
      <div className="portal-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 min-w-0">
          <img
            src={temple.branding?.logo_url || '/images/asset_1.png'}
            alt={temple.name}
            className="w-14 h-14 rounded-md object-cover border border-border shrink-0"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/super/temples" className="min-h-[44px] inline-flex items-center text-label-md text-primary-text hover:underline">
                ← All Temples
              </Link>
              <span
                className={`px-2.5 py-0.5 rounded-pill text-label-sm font-label font-semibold capitalize border whitespace-nowrap ${
                  temple.status === 'verified'
                    ? 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30'
                    : temple.status === 'suspended' || temple.status === 'rejected'
                    ? 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30'
                    : 'bg-status-pending-bg text-status-pending border-status-pending/30'
                }`}
              >
                {temple.status}
              </span>
            </div>
            <h1 className="font-display text-headline-lg text-ink mt-1 [overflow-wrap:anywhere]">{temple.name}</h1>
            <div className="text-body-md text-muted break-words">
              {temple.city}, {temple.state} • Slug: <span className="font-mono break-all">/{temple.slug}</span> • Plan:{' '}
              <strong>{temple.plan_name || 'None'}</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toast && (
            <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">
              {toast}
            </span>
          )}
          <button
            type="button"
            onClick={() => setPiiRevealed((v) => !v)}
            aria-pressed={piiRevealed}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-pill border font-label text-label-md transition-colors ${
              piiRevealed
                ? 'border-status-pending/50 bg-status-pending-bg text-status-pending'
                : 'border-outline/70 bg-surface-container-low text-ink hover:border-primary'
            }`}
            title="Toggle masking of emails, phone numbers and trustee contact details"
          >
            <span className="material-symbols-outlined text-[18px]">
              {piiRevealed ? 'visibility_off' : 'visibility'}
            </span>
            {piiRevealed ? 'Hide PII' : 'Reveal PII'}
          </button>
          {!piiRevealed && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-pill bg-surface-container text-muted border border-outline/60 text-label-sm font-label font-semibold">
              <span className="material-symbols-outlined text-[14px]">shield</span>
              PII Masked
            </span>
          )}
          <Link
            to={`/website/${temple.slug}`}
            className="min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-pill border border-outline/70 bg-surface text-ink font-label text-label-md hover:bg-surface-container-low transition-colors"
          >
            Open Website
          </Link>
          {temple.status === 'suspended' || temple.status === 'inactive' ? (
            <button
              onClick={() => handleStatus('verified')}
              className="min-h-[44px] px-4 py-2 rounded-pill bg-status-confirmed text-on-status-confirmed font-label text-label-md"
            >
              Reactivate Temple
            </button>
          ) : (
            <button
              onClick={() => setShowSuspendBox(true)}
              className="min-h-[44px] px-4 py-2 rounded-pill bg-status-cancelled text-on-status-cancelled font-label text-label-md"
            >
              Suspend Temple
            </button>
          )}
        </div>
      </div>

      {showSuspendBox && (
        <div className="p-4 rounded-md bg-status-cancelled-bg border border-status-cancelled/30 flex flex-wrap items-center gap-3">
          <input
            type="text"
            placeholder="Suspension reason (required)…"
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
            className="flex-1 min-w-[240px] min-h-[44px] px-3.5 py-2 rounded-pill border border-outline bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <button onClick={() => handleStatus('suspended')} className="min-h-[44px] px-4 py-2 rounded-pill bg-status-cancelled text-on-status-cancelled text-label-md font-label">
            Confirm Suspend
          </button>
          <button onClick={() => setShowSuspendBox(false)} className="min-h-[44px] px-4 py-2 rounded-pill border border-outline bg-surface text-ink text-label-md hover:bg-surface-container-low">
            Cancel
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3" role="tablist" aria-label="Temple 360 sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] px-4 py-2 rounded-pill font-label text-label-md transition-colors ${
              tab === t.id
                ? 'bg-primary text-on-primary border border-primary'
                : 'text-muted border border-transparent hover:bg-surface-container-low hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab: Overview */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {[
            { label: 'Devotees', val: kpis.devoteesCount },
            { label: 'Bookings', val: kpis.bookingsCount },
            { label: 'Donations', val: formatINR(kpis.donationsTotal) },
            { label: 'Last Login', val: kpis.lastLoginAt ? new Date(kpis.lastLoginAt).toLocaleDateString('en-IN') : 'Never' },
            { label: 'Storage Used', val: `${kpis.storageBytes} MB` },
            { label: 'Subscription', val: subscription?.status || 'none' },
          ].map((k) => (
            <div key={k.label} className="portal-card p-4">
              <div className="text-label-md text-muted">{k.label}</div>
              <div className="font-display text-headline-md text-ink mt-1 capitalize">{k.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* Tab: Profile (View + Edit Every Field) */}
      {tab === 'profile' && (
        <form onSubmit={saveProfile} className="portal-card p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            ['name', 'Temple Name (EN)'],
            ['name_local', 'Temple Name (Local)'],
            ['deity', 'Presiding Deity'],
            ['category', 'Category'],
            ['management_type', 'Management Type'],
            ['slug', 'Website Slug'],
            ['phone', 'Phone'],
            ['email', 'Email'],
            ['address', 'Address'],
            ['city', 'City'],
            ['state', 'State'],
            ['country', 'Country'],
            ['pincode', 'Pincode'],
            ['timings', 'Darshan Timings'],
            ['trust_name', 'Trust Name'],
            ['reg_number', 'Registration Number'],
            ['trustee_name', 'Trustee Name'],
            ['trustee_phone', 'Trustee Phone'],
          ].map(([field, label]) => {
            const isPiiField = ['phone', 'email', 'trustee_phone'].includes(field);
            const isLockedPii = isPiiField && !piiRevealed;
            return (
              <div key={field}>
                <label className="flex items-center justify-between text-label-md text-muted mb-1.5">
                  <span>{label}</span>
                  {isPiiField && (
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-pill text-[10px] font-label font-semibold uppercase tracking-wide ${isLockedPii ? 'bg-surface-container text-muted border border-outline/50' : 'bg-status-pending-bg text-status-pending'}`}>
                      <span className="material-symbols-outlined text-[12px]">{isLockedPii ? 'lock' : 'lock_open'}</span>
                      {isLockedPii ? 'Masked' : 'PII'}
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={isLockedPii ? maskContact(editForm[field]) : editForm[field] || ''}
                  readOnly={isLockedPii}
                  onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })}
                  placeholder={isLockedPii ? 'Reveal PII to view' : ''}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 ${
                    isLockedPii ? 'font-mono text-muted bg-surface-container-low cursor-not-allowed' : ''
                  }`}
                />
              </div>
            );
          })}
          <div className="sm:col-span-2 text-label-sm text-muted flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-muted">shield</span>
            Contact PII is masked by default. Use <strong className="font-semibold text-ink">Reveal PII</strong> in the header to view or edit phone and email fields.
          </div>
          <div className="sm:col-span-2 flex justify-end pt-2">
            <button type="submit" className="min-h-[44px] px-5 py-2.5 rounded-pill bg-accent-cta text-on-primary hover:bg-primary-hover transition-colors font-label text-label-md">
              Save Temple Profile
            </button>
          </div>
        </form>
      )}

      {/* Tab: Verification */}
      {tab === 'verification' && (
        <div className="portal-card p-6 flex flex-col gap-4">
          <div className="text-title-md">
            Current Verification Status: <strong className="capitalize">{temple.verification_status}</strong>
          </div>
          <div className="p-4 rounded-sm bg-canvas border border-border">
            <div className="text-label-md font-semibold mb-2">Document Checklist</div>
            <ul className="text-body-md flex flex-col gap-1.5">
              <li>• Trust Deed / HRCE Registration: <span className="font-mono">{temple.reg_number || 'Not provided'}</span></li>
              <li>• Primary Contact: {displayContact(temple.phone)} • {displayContact(temple.email)}</li>
            </ul>
          </div>
          <textarea
            rows={3}
            placeholder="Verification notes / reason for rejection or requested changes…"
            value={verifNotes}
            onChange={(e) => setVerifNotes(e.target.value)}
            className="w-full px-3.5 py-2 rounded-sm border border-outline bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <div className="flex flex-wrap gap-2">
            <button onClick={() => handleVerification('verified')} className="min-h-[44px] px-4 py-2 rounded-pill bg-status-confirmed text-on-status-confirmed font-label text-label-md">
              Approve &amp; Verify
            </button>
            <button onClick={() => handleVerification('changes_requested')} className="min-h-[44px] px-4 py-2 rounded-pill bg-status-pending text-on-status-pending font-label text-label-md">
              Request Changes
            </button>
            <button onClick={() => handleVerification('rejected')} className="min-h-[44px] px-4 py-2 rounded-pill bg-status-cancelled text-on-status-cancelled font-label text-label-md">
              Reject
            </button>
          </div>
        </div>
      )}

      {/* Tab: Subscription */}
      {tab === 'subscription' && (
        <div className="flex flex-col gap-5">
          <div className="portal-card p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-label-md text-muted">Current Plan</div>
                <div className="font-display text-headline-md">{temple.plan_name || 'None'}</div>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomPlanModal(true)}
                className="min-h-[44px] px-4 py-2 rounded-pill border border-outline/70 bg-surface text-accent-text font-label text-label-md hover:bg-surface-container-low"
              >
                + Create Custom Plan for This Temple
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-border">
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatINR(p.price_monthly)}/mo){!p.is_public ? ' [Private]' : ''}
                  </option>
                ))}
              </select>
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value)}
                className="min-h-[44px] px-3 py-2 rounded-sm border border-outline bg-surface text-ink"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Annual</option>
              </select>
              <input
                type="text"
                placeholder="Coupon code (optional)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                className="min-h-[44px] px-3.5 py-2 rounded-pill border border-outline bg-surface text-ink font-mono w-44"
              />
              <button
                type="button"
                onClick={previewCoupon}
                className="min-h-[44px] px-4 py-2 rounded-pill border border-outline/70 bg-surface text-ink text-label-md hover:bg-surface-container-low"
              >
                Check Coupon
              </button>
              <label className="min-h-[44px] inline-flex items-center gap-1.5 text-label-md">
                <input
                  type="checkbox"
                  checked={resetOverridesOnPlan}
                  onChange={(e) => setResetOverridesOnPlan(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                Reset overrides
              </label>
              <button
                type="button"
                onClick={() => handleAssignPlan(selectedPlanId)}
                className="min-h-[44px] px-4 py-2 rounded-pill bg-accent-cta text-on-primary hover:bg-primary-hover transition-colors font-label text-label-md"
              >
                Change Plan
              </button>
            </div>
            {couponPreview && (
              <div className={`text-label-md p-2.5 rounded ${couponPreview.error ? 'bg-status-cancelled-bg text-status-cancelled border border-status-cancelled/30' : 'bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/30'}`}>
                {couponPreview.error
                  ? couponPreview.error
                  : `Coupon ${couponPreview.coupon.code} valid: Subtotal ${formatINR(couponPreview.subtotal)} − Discount ${formatINR(couponPreview.discountAmount)} = Final ${formatINR(couponPreview.finalAmount)}`}
              </div>
            )}
          </div>

          <div className="portal-card p-5">
            <h3 className="font-title text-title-lg mb-3">Subscription History ({subscriptionsHistory.length})</h3>
            {subscriptionsHistory.length === 0 ? (
              <div className="text-body-md text-muted">No subscription history recorded yet.</div>
            ) : (
              <div className="divide-y divide-border">
                {subscriptionsHistory.map((s) => (
                  <div key={s.id} className="py-2.5 flex justify-between text-body-md">
                    <span>{s.plan_name} ({s.billing_cycle}) — <strong className="capitalize">{s.status}</strong></span>
                    <span className="font-mono">{formatINR(s.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="portal-card p-5">
            <h3 className="font-title text-title-lg mb-3">Invoices ({invoices.length})</h3>
            {invoices.length === 0 ? (
              <div className="text-body-md text-muted">No invoices generated yet.</div>
            ) : (
              <div className="divide-y divide-border">
                {invoices.map((inv) => (
                  <div key={inv.id} className="py-2.5 flex flex-wrap justify-between gap-2 text-body-md">
                    <div>
                      <span className="font-mono font-semibold">{inv.invoice_no}</span>
                      {inv.coupon_code && (
                        <span className="ml-2 px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm font-mono">
                          {inv.coupon_code} (-{formatINR(inv.discount_amount)})
                        </span>
                      )}
                      {inv.notes && <div className="text-label-sm text-muted">{inv.notes}</div>}
                    </div>
                    <span>
                      {inv.discount_amount > 0 && (
                        <span className="line-through text-muted mr-2 font-mono text-label-sm">
                          {formatINR(inv.subtotal)}
                        </span>
                      )}
                      <strong className="font-mono">{formatINR(inv.amount)}</strong> •{' '}
                      <strong className="capitalize">{inv.status}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab: Users */}
      {tab === 'users' && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { setImpReason(''); setShowImpModal(true); }}
              className="min-h-[44px] px-4 py-2 rounded-pill bg-status-review text-on-status-review font-label text-label-md hover:opacity-90 transition-opacity"
            >
              Login as Temple Admin (30m Support Session)
            </button>
          </div>
          {tempPwdInfo && (
            <div className="p-4 rounded-md bg-primary-container text-on-primary-container border border-primary/30 text-body-md">
              Temporary password for <strong>{displayContact(tempPwdInfo.user.email)}</strong>:{' '}
              <span className="font-mono font-semibold tabular-nums bg-surface text-ink px-2.5 py-1 rounded border border-outline select-all">{tempPwdInfo.tempPassword}</span>
            </div>
          )}
          <div className="portal-card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-canvas text-label-md text-muted">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-medium">{u.full_name}</td>
                    <td className="px-5 py-3 font-mono text-label-md">{displayContact(u.email)}</td>
                    <td className="px-5 py-3 capitalize">{u.role.replace('_', ' ')}</td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-label-sm ${u.is_active ? 'bg-status-confirmed-bg text-status-confirmed' : 'bg-status-cancelled-bg text-status-cancelled'}`}>
                        {u.is_active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button onClick={() => resetUserPassword(u)} className="min-h-[44px] px-3 py-1.5 rounded-pill border border-outline/70 bg-surface text-ink text-label-sm hover:bg-surface-container-low transition-colors">
                          Reset Password
                        </button>
                        <button onClick={() => toggleUserActive(u)} className="min-h-[44px] px-3 py-1.5 rounded-pill border border-outline/70 bg-surface text-ink text-label-sm hover:bg-surface-container-low transition-colors">
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan="5" className="px-5 py-6 text-center text-muted">No users assigned to this temple yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Customization */}
      {tab === 'customization' && (
        <TempleCustomizationTab templeId={id} onSaved={load} />
      )}

      {/* Tab: Activity (Audit Logs) */}
      {tab === 'activity' && (
        <div className="portal-card overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-canvas text-label-md text-muted">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-5 py-3 font-mono text-label-sm">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                  <td className="px-5 py-3 font-mono text-label-md">{displayContact(l.actor_email)}</td>
                  <td className="px-5 py-3 font-mono text-label-md">{l.action}</td>
                  <td className="px-5 py-3 text-label-sm text-muted">{JSON.stringify(l.new_value || {})}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-5 py-6 text-center text-muted">No audit events recorded for this temple yet.</td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Tab: Support */}
      {tab === 'support' && (
        <div className="portal-card overflow-hidden">
          <div className="px-5 py-3 border-b border-border flex justify-between items-center">
            <h3 className="font-title text-title-lg">Support Tickets ({tickets.length})</h3>
            <Link to="/super/tickets" className="min-h-[44px] inline-flex items-center text-label-md text-primary-text hover:underline">Open Tickets Desk →</Link>
          </div>
          {tickets.length === 0 ? (
            <div className="p-6 text-body-md text-muted">No support tickets for this temple yet.</div>
          ) : (
            <div className="divide-y divide-border">
              {tickets.map((t) => (
                <div key={t.id} className="px-5 py-3 flex justify-between items-center text-body-md">
                  <div>
                    <span className="font-mono text-label-sm text-primary-text mr-2">{t.ticket_code}</span>
                    <strong>{t.subject}</strong>
                    {t.is_sla_breached && <span className="ml-2 px-1.5 py-0.5 rounded bg-status-cancelled text-on-status-cancelled text-[10px] font-bold">SLA BREACHED</span>}
                  </div>
                  <span className="capitalize text-label-md">{t.priority} • {t.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showCustomPlanModal && (
        <PlanEditorModal
          customTemple={temple}
          onClose={() => setShowCustomPlanModal(false)}
          onSaved={async (savedPlan) => {
            await api.patch(`/super/temples/${id}/plan`, { plan_id: savedPlan.id, reset_overrides: false });
            const list = await api.get('/super/plans');
            setPlans(list);
            load();
            showToast(`Custom plan "${savedPlan.name}" created & assigned!`);
          }}
        />
      )}

      <Modal
        open={showImpModal}
        onClose={() => setShowImpModal(false)}
        title={`Support Impersonation: ${temple?.name || ''}`}
      >
        <form onSubmit={handleImpersonate} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-status-review-bg text-status-review border border-status-review/30 text-label-sm font-label font-semibold">
              <span className="material-symbols-outlined text-[15px]">support_agent</span>
              Support Grant
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill bg-status-review text-on-status-review text-label-sm font-label font-semibold">
              <span className="material-symbols-outlined text-[14px]">lock</span>
              Finance Locked
            </span>
          </div>
          <p className="text-body-md text-muted">
            This creates a 30-minute time-boxed session with a live expiry timer in the top banner. All actions are audit-logged under both your identity and the temple admin. Finance edits are blocked.
          </p>
          <div className="p-3 rounded-md bg-status-review-bg/60 border border-status-review/20 text-label-md text-status-review flex items-start gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0">timer</span>
            <span>Session expires automatically after 30:00 and can be ended anytime with <strong>Exit Support Session</strong>.</span>
          </div>
          <input
            type="text"
            aria-label="Support ticket or reason"
            placeholder="Support ticket / reason (required) *"
            value={impReason}
            onChange={(e) => setImpReason(e.target.value)}
            className="px-3 py-2 min-h-[44px] rounded-sm border border-outline bg-surface text-ink"
            required
          />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setShowImpModal(false)} className="px-4 py-2 min-h-[44px] rounded-pill border border-outline bg-surface text-ink text-label-md">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-pill bg-status-review text-on-status-review font-label text-label-md hover:opacity-90 transition-opacity">Start Support Session</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
