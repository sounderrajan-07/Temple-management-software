import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';
import TempleCustomizationTab from '../../components/TempleCustomizationTab';
import PlanEditorModal from '../../components/PlanEditorModal';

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

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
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

  if (!data) return <div className="p-8 text-on-surface-variant">Loading Temple 360...</div>;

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
      startImpersonation(res.token, res.user);
      setShowImpModal(false);
      navigate('/admin/overview');
    } catch (err) {
      showToast(err.message);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={temple.branding?.logo_url || '/images/asset_1.png'}
            alt={temple.name}
            className="w-14 h-14 rounded-md object-cover border border-outline-variant"
          />
          <div>
            <div className="flex items-center gap-2">
              <Link to="/super/temples" className="text-label-md text-primary-text hover:underline">
                ← All Temples
              </Link>
              <span
                className={`px-2.5 py-0.5 rounded-full text-label-sm capitalize ${
                  temple.status === 'verified'
                    ? 'bg-status-confirmed-bg text-status-confirmed'
                    : temple.status === 'suspended' || temple.status === 'rejected'
                    ? 'bg-status-cancelled-bg text-status-cancelled'
                    : 'bg-status-pending-bg text-status-pending'
                }`}
              >
                {temple.status}
              </span>
            </div>
            <h1 className="font-display text-headline-lg text-on-surface mt-1">{temple.name}</h1>
            <div className="text-body-md text-on-surface-variant">
              {temple.city}, {temple.state} • Slug: <span className="font-mono">/{temple.slug}</span> • Plan:{' '}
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
          <Link
            to={`/website/${temple.slug}`}
            className="px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-low font-label text-label-md"
          >
            Open Website
          </Link>
          {temple.status === 'suspended' || temple.status === 'inactive' ? (
            <button
              onClick={() => handleStatus('verified')}
              className="px-4 py-2 rounded-DEFAULT bg-status-confirmed text-white font-label text-label-md"
            >
              Reactivate Temple
            </button>
          ) : (
            <button
              onClick={() => setShowSuspendBox(true)}
              className="px-4 py-2 rounded-DEFAULT bg-error text-white font-label text-label-md"
            >
              Suspend Temple
            </button>
          )}
        </div>
      </div>

      {showSuspendBox && (
        <div className="p-4 rounded-md bg-error-container/50 border border-error/30 flex flex-wrap items-center gap-3">
          <input
            type="text"
            placeholder="Suspension reason (required)..."
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
            className="flex-1 min-w-[240px] px-3 py-2 rounded-DEFAULT border border-outline bg-white"
          />
          <button onClick={() => handleStatus('suspended')} className="px-4 py-2 rounded-DEFAULT bg-error text-white text-label-md">
            Confirm Suspend
          </button>
          <button onClick={() => setShowSuspendBox(false)} className="px-3 py-2 rounded-DEFAULT border border-outline text-label-md">
            Cancel
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-outline-variant pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-DEFAULT font-label text-label-md ${
              tab === t.id
                ? 'bg-primary-container text-on-primary-container'
                : 'text-on-surface-variant hover:bg-surface-container-low'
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
            <div key={k.label} className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
              <div className="text-label-md text-on-surface-variant">{k.label}</div>
              <div className="font-display text-headline-md text-on-surface mt-1 capitalize">{k.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* Tab: Profile (View + Edit Every Field) */}
      {tab === 'profile' && (
        <form onSubmit={saveProfile} className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          ].map(([field, label]) => (
            <div key={field}>
              <label className="block text-label-md text-on-surface-variant mb-1">{label}</label>
              <input
                type="text"
                value={editForm[field] || ''}
                onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })}
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
          ))}
          <div className="sm:col-span-2 flex justify-end pt-2">
            <button type="submit" className="px-5 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
              Save Temple Profile
            </button>
          </div>
        </form>
      )}

      {/* Tab: Verification */}
      {tab === 'verification' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
          <div className="text-title-md">
            Current Verification Status: <strong className="capitalize">{temple.verification_status}</strong>
          </div>
          <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
            <div className="text-label-md font-semibold mb-2">Document Checklist</div>
            <ul className="text-body-md flex flex-col gap-1.5">
              <li>• Trust Deed / HRCE Registration: <span className="font-mono">{temple.reg_number || 'Not provided'}</span></li>
              <li>• Primary Contact: {temple.phone || '—'} • {temple.email || '—'}</li>
            </ul>
          </div>
          <textarea
            rows={3}
            placeholder="Verification notes / reason for rejection or requested changes..."
            value={verifNotes}
            onChange={(e) => setVerifNotes(e.target.value)}
            className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
          />
          <div className="flex flex-wrap gap-2">
            <button onClick={() => handleVerification('verified')} className="px-4 py-2 rounded-DEFAULT bg-status-confirmed text-white text-label-md">
              Approve &amp; Verify
            </button>
            <button onClick={() => handleVerification('changes_requested')} className="px-4 py-2 rounded-DEFAULT bg-status-pending text-white text-label-md">
              Request Changes
            </button>
            <button onClick={() => handleVerification('rejected')} className="px-4 py-2 rounded-DEFAULT bg-error text-white text-label-md">
              Reject
            </button>
          </div>
        </div>
      )}

      {/* Tab: Subscription */}
      {tab === 'subscription' && (
        <div className="flex flex-col gap-5">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-label-md text-on-surface-variant">Current Plan</div>
                <div className="font-display text-headline-md">{temple.plan_name || 'None'}</div>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomPlanModal(true)}
                className="px-3.5 py-2 rounded-DEFAULT border border-secondary text-secondary font-label text-label-md hover:bg-secondary-container/40"
              >
                + Create Custom Plan for This Temple
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-outline-variant">
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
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
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Annual</option>
              </select>
              <input
                type="text"
                placeholder="Coupon code (optional)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                className="px-3 py-2 rounded-DEFAULT border border-outline font-mono w-44"
              />
              <button
                type="button"
                onClick={previewCoupon}
                className="px-3 py-2 rounded-DEFAULT border border-outline text-label-md"
              >
                Check Coupon
              </button>
              <label className="inline-flex items-center gap-1.5 text-label-md">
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
                className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
              >
                Change Plan
              </button>
            </div>
            {couponPreview && (
              <div className={`text-label-md p-2.5 rounded ${couponPreview.error ? 'bg-error-container text-on-error-container' : 'bg-status-confirmed-bg text-status-confirmed'}`}>
                {couponPreview.error
                  ? couponPreview.error
                  : `Coupon ${couponPreview.coupon.code} valid: Subtotal ${formatINR(couponPreview.subtotal)} − Discount ${formatINR(couponPreview.discountAmount)} = Final ${formatINR(couponPreview.finalAmount)}`}
              </div>
            )}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
            <h3 className="font-title text-title-lg mb-3">Subscription History ({subscriptionsHistory.length})</h3>
            {subscriptionsHistory.length === 0 ? (
              <div className="text-body-md text-on-surface-variant">No subscription history recorded yet.</div>
            ) : (
              <div className="divide-y divide-outline-variant">
                {subscriptionsHistory.map((s) => (
                  <div key={s.id} className="py-2.5 flex justify-between text-body-md">
                    <span>{s.plan_name} ({s.billing_cycle}) — <strong className="capitalize">{s.status}</strong></span>
                    <span className="font-mono">{formatINR(s.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
            <h3 className="font-title text-title-lg mb-3">Invoices ({invoices.length})</h3>
            {invoices.length === 0 ? (
              <div className="text-body-md text-on-surface-variant">No invoices generated yet.</div>
            ) : (
              <div className="divide-y divide-outline-variant">
                {invoices.map((inv) => (
                  <div key={inv.id} className="py-2.5 flex flex-wrap justify-between gap-2 text-body-md">
                    <div>
                      <span className="font-mono font-semibold">{inv.invoice_no}</span>
                      {inv.coupon_code && (
                        <span className="ml-2 px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm font-mono">
                          {inv.coupon_code} (-{formatINR(inv.discount_amount)})
                        </span>
                      )}
                      {inv.notes && <div className="text-label-sm text-on-surface-variant">{inv.notes}</div>}
                    </div>
                    <span>
                      {inv.discount_amount > 0 && (
                        <span className="line-through text-on-surface-variant mr-2 font-mono text-label-sm">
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
              className="px-4 py-2 rounded-DEFAULT bg-secondary text-on-secondary font-label text-label-md"
            >
              Login as Temple Admin (30m Support Session)
            </button>
          </div>
          {tempPwdInfo && (
            <div className="p-4 rounded-md bg-primary-container border border-primary/30 text-body-md">
              Temporary password for <strong>{tempPwdInfo.user.email}</strong>:{' '}
              <span className="font-mono font-semibold bg-white px-2 py-0.5 rounded border">{tempPwdInfo.tempPassword}</span>
            </div>
          )}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-medium">{u.full_name}</td>
                    <td className="px-5 py-3">{u.email}</td>
                    <td className="px-5 py-3 capitalize">{u.role.replace('_', ' ')}</td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-label-sm ${u.is_active ? 'bg-status-confirmed-bg text-status-confirmed' : 'bg-status-cancelled-bg text-status-cancelled'}`}>
                        {u.is_active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right flex justify-end gap-2">
                      <button onClick={() => resetUserPassword(u)} className="px-2.5 py-1 rounded border border-outline text-label-sm">
                        Reset Password
                      </button>
                      <button onClick={() => toggleUserActive(u)} className="px-2.5 py-1 rounded border border-outline text-label-sm">
                        {u.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan="5" className="px-5 py-6 text-center text-on-surface-variant">No users assigned to this temple yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Customization */}
      {tab === 'customization' && (
        <TempleCustomizationTab templeId={id} onSaved={load} />
      )}

      {/* Tab: Activity (Audit Logs) */}
      {tab === 'activity' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-5 py-3 font-mono text-label-sm">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                  <td className="px-5 py-3">{l.actor_email}</td>
                  <td className="px-5 py-3 font-mono text-label-md">{l.action}</td>
                  <td className="px-5 py-3 text-label-sm text-on-surface-variant">{JSON.stringify(l.new_value || {})}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-5 py-6 text-center text-on-surface-variant">No audit events recorded for this temple yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Support */}
      {tab === 'support' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-outline-variant flex justify-between items-center">
            <h3 className="font-title text-title-lg">Support Tickets ({tickets.length})</h3>
            <Link to="/super/tickets" className="text-label-md text-primary-text hover:underline">Open Tickets Desk →</Link>
          </div>
          {tickets.length === 0 ? (
            <div className="p-6 text-body-md text-on-surface-variant">No support tickets for this temple yet.</div>
          ) : (
            <div className="divide-y divide-outline-variant">
              {tickets.map((t) => (
                <div key={t.id} className="px-5 py-3 flex justify-between items-center text-body-md">
                  <div>
                    <span className="font-mono text-label-sm text-primary-text mr-2">{t.ticket_code}</span>
                    <strong>{t.subject}</strong>
                    {t.is_sla_breached && <span className="ml-2 px-1.5 py-0.5 rounded bg-error text-white text-[10px]">SLA BREACHED</span>}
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

      {showImpModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleImpersonate} className="bg-surface-container-lowest rounded-md p-6 max-w-md w-full flex flex-col gap-3">
            <h3 className="font-display text-headline-md">Support Impersonation: {temple.name}</h3>
            <p className="text-body-md text-on-surface-variant">
              This creates a 30-minute time-boxed session. All actions are audit-logged under both your identity and the temple admin. Finance edits are blocked.
            </p>
            <input
              type="text"
              placeholder="Support ticket / reason (required) *"
              value={impReason}
              onChange={(e) => setImpReason(e.target.value)}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setShowImpModal(false)} className="px-4 py-2 rounded-DEFAULT border border-outline">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-secondary text-on-secondary font-label">Start Support Session</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
