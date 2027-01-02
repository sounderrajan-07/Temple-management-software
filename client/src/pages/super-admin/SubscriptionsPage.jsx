import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { Modal } from '../../components/ui';

function genIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SubscriptionsPage() {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') || 'subs');
  const [subsData, setSubsData] = useState({ items: [], actionQueue: {} });
  const [invoices, setInvoices] = useState([]);
  const [plans, setPlans] = useState([]);
  const [filters, setFilters] = useState(() => ({
    status: searchParams.get('status') || '',
    plan_id: searchParams.get('plan_id') || '',
    expiring_within: searchParams.get('expiring_within') || '',
    payment_failed: searchParams.get('payment_failed') || '',
    is_free_pilot: searchParams.get('is_free_pilot') || '',
    q: searchParams.get('q') || '',
  }));
  const [renewModal, setRenewModal] = useState(null);
  const [renewForm, setRenewForm] = useState({ amount: '', payment_mode: 'UPI', payment_ref: '', payment_date: new Date().toISOString().slice(0, 10), billing_cycle: 'monthly' });
  const [cancelModal, setCancelModal] = useState(null);
  const [cancelForm, setCancelForm] = useState({ reason: '', end_of_period: true });
  const [planModal, setPlanModal] = useState(null);
  const [planForm, setPlanForm] = useState({ plan_id: '', billing_cycle: 'monthly', effective_mode: 'immediate', proration_note: '' });
  const [viewInvoice, setViewInvoice] = useState(null);
  const [refundModal, setRefundModal] = useState(null);
  const [refundForm, setRefundForm] = useState({ refund_amount: '', refund_reason: '' });
  const [toast, setToast] = useState('');
  const renewIdemRef = useRef({ targetId: null, key: null });
  const refundIdemRef = useRef({ targetId: null, key: null });

  function getActionKey(ref, targetId) {
    if (ref.current.targetId !== targetId || !ref.current.key) {
      ref.current = { targetId, key: genIdempotencyKey() };
    }
    return ref.current.key;
  }

  function clearActionKey(ref) {
    ref.current = { targetId: null, key: null };
  }

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  function load() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    api.get(`/super/subscriptions?${qs.toString()}`).then(setSubsData).catch(() => {});
    api.get('/super/invoices').then(setInvoices).catch(() => {});
  }

  useEffect(() => {
    api.get('/super/plans').then(setPlans).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [filters]);

  async function runLifecycle() {
    const res = await api.post('/super/subscriptions/run-lifecycle', {});
    load();
    showToast(`Lifecycle run: checked ${res.checked}, grace ${res.movedToGrace}, expired ${res.expired}, suspended ${res.suspended}, reminders ${res.remindersSent}`);
  }

  async function submitRenew(e) {
    e.preventDefault();
    const idemKey = getActionKey(renewIdemRef, renewModal.id);
    try {
      await api.post(
        `/super/subscriptions/${renewModal.id}/renew`,
        {
          ...renewForm,
          amount: Number(renewForm.amount),
        },
        { headers: { 'Idempotency-Key': idemKey } }
      );
      clearActionKey(renewIdemRef);
      setRenewModal(null);
      load();
      showToast('Payment recorded, subscription extended & invoice generated!');
    } catch (err) {
      showToast(err.message || 'Renewal failed. You can safely retry.');
    }
  }

  async function quickAction(sub, action, body = {}) {
    await api.post(`/super/subscriptions/${sub.id}/${action}`, body);
    load();
    showToast(`Action "${action}" completed.`);
  }

  async function submitCancel(e) {
    e.preventDefault();
    await api.post(`/super/subscriptions/${cancelModal.id}/cancel`, cancelForm);
    setCancelModal(null);
    load();
    showToast('Subscription cancelled.');
  }

  async function submitPlanChange(e) {
    e.preventDefault();
    await api.post(`/super/subscriptions/${planModal.id}/change-plan`, planForm);
    setPlanModal(null);
    load();
    showToast('Subscription plan changed.');
  }

  async function submitRefund(e) {
    e.preventDefault();
    const idemKey = getActionKey(refundIdemRef, refundModal.id);
    try {
      await api.post(
        `/super/invoices/${refundModal.id}/refund`,
        {
          refund_amount: Number(refundForm.refund_amount),
          refund_reason: refundForm.refund_reason,
        },
        { headers: { 'Idempotency-Key': idemKey } }
      );
      clearActionKey(refundIdemRef);
      setRefundModal(null);
      load();
      showToast('Refund recorded.');
    } catch (err) {
      showToast(err.message || 'Refund failed. You can safely retry.');
    }
  }

  function exportInvoicesCsv() {
    const header = 'InvoiceNo,Temple,Subtotal,Discount,GST,Amount,Status,Mode,PaidAt\n';
    const rows = invoices
      .map((i) => `${i.invoice_no},"${i.temple_name}",${i.subtotal},${i.discount_amount},${i.gst_amount},${i.amount},${i.status},${i.payment_mode || ''},${i.paid_at || ''}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'templeos-invoices.csv';
    a.click();
  }

  const q = subsData.actionQueue || {};

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Subscriptions &amp; Billing Operations</h1>
          <p className="text-body-md text-on-surface-variant">
            Renewals, grace/trial extensions, lifecycle enforcement, and GST invoices
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
          <button onClick={runLifecycle} className="min-h-[44px] px-4 py-2 rounded-DEFAULT border border-primary/50 bg-surface text-primary-text font-label text-label-md hover:bg-surface-container-low transition-colors">
            Run Lifecycle Job
          </button>
        </div>
      </div>

      {/* Action Queue */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Expiring in 7d', count: q.expiring_soon || 0, onClick: () => setFilters({ ...filters, expiring_within: '7', status: '', payment_failed: '' }) },
          { label: 'Grace Ending', count: q.grace_ending || 0, onClick: () => setFilters({ ...filters, status: 'grace', expiring_within: '', payment_failed: '' }) },
          { label: 'Failed Payments', count: q.failed_payments || 0, onClick: () => setFilters({ ...filters, payment_failed: 'true', status: '', expiring_within: '' }) },
          { label: 'Trials Active', count: q.trials_ending || 0, onClick: () => setFilters({ ...filters, status: 'trial', expiring_within: '', payment_failed: '' }) },
        ].map((card) => (
          <button
            key={card.label}
            onClick={card.onClick}
            className="text-left portal-card p-4 hover:border-primary transition"
          >
            <div className="text-label-md text-on-surface-variant">{card.label}</div>
            <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">{card.count}</div>
          </button>
        ))}
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Subscriptions and invoices">
        <button
          role="tab"
          aria-selected={tab === 'subs'}
          onClick={() => setTab('subs')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${tab === 'subs' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'}`}
        >
          Subscriptions ({subsData.items.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === 'invoices'}
          onClick={() => setTab('invoices')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${tab === 'invoices' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'}`}
        >
          Invoices &amp; Payments ({invoices.length})
        </button>
      </div>

      {tab === 'subs' && (
        <>
          <section className="portal-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="text"
              aria-label="Search subscriptions by temple"
              placeholder="Search temple..."
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
            />
            <select aria-label="Filter by subscription status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Statuses</option>
              {['trial', 'active', 'grace', 'expired', 'suspended', 'paused', 'cancelled', 'pilot'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select aria-label="Filter by plan" value={filters.plan_id} onChange={(e) => setFilters({ ...filters, plan_id: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select aria-label="Filter by expiry window" value={filters.expiring_within} onChange={(e) => setFilters({ ...filters, expiring_within: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">Any Expiry</option>
              <option value="7">Expiring in 7 days</option>
              <option value="30">Expiring in 30 days</option>
            </select>
            <label className="min-h-[44px] flex items-center gap-2 text-body-md">
              <input type="checkbox" checked={filters.payment_failed === 'true'} onChange={(e) => setFilters({ ...filters, payment_failed: e.target.checked ? 'true' : '' })} className="w-4 h-4 accent-primary shrink-0" />
              Payment Failed
            </label>
            <label className="min-h-[44px] flex items-center gap-2 text-body-md">
              <input type="checkbox" checked={filters.is_free_pilot === 'true'} onChange={(e) => setFilters({ ...filters, is_free_pilot: e.target.checked ? 'true' : '' })} className="w-4 h-4 accent-primary shrink-0" />
              Free Pilot
            </label>
          </section>

          <section className="portal-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-md">
                <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                  <tr>
                    <th className="px-4 py-3">Temple</th>
                    <th className="px-4 py-3">Plan / Cycle</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">End Date</th>
                    <th className="px-4 py-3">Grace</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {subsData.items.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <Link to={`/super/temples/${s.temple_id}`} className="min-h-[44px] inline-flex items-center font-medium text-primary-text hover:underline">
                          {s.temple_name}
                        </Link>
                        <div className="text-label-sm text-on-surface-variant">{s.city}, {s.country}</div>
                      </td>
                      <td className="px-4 py-3">{s.plan_name} ({s.billing_cycle})</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-label-sm capitalize ${
                          s.status === 'active' ? 'bg-status-confirmed-bg text-status-confirmed' :
                          s.status === 'suspended' || s.status === 'cancelled' || s.status === 'expired' ? 'bg-status-cancelled-bg text-status-cancelled' :
                          'bg-status-pending-bg text-status-pending'
                        }`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-label-md">{s.end_date ? new Date(s.end_date).toLocaleDateString('en-IN') : '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-label-md">{s.grace_days}d</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatINR(s.amount)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setRenewModal(s);
                              setRenewForm({
                                amount: String(s.amount || s.price_monthly || 0),
                                payment_mode: 'UPI',
                                payment_ref: '',
                                payment_date: new Date().toISOString().slice(0, 10),
                                billing_cycle: s.billing_cycle || 'monthly',
                              });
                            }}
                            className="min-h-[44px] px-2.5 py-1.5 rounded bg-primary text-on-primary text-label-sm font-label"
                          >
                            Renew (Pay)
                          </button>
                          <button onClick={() => quickAction(s, 'extend-trial', { days: 7 })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">+7d Trial</button>
                          <button onClick={() => quickAction(s, 'add-grace', { days: 7 })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">+7d Grace</button>
                          <button
                            onClick={() => {
                              setPlanModal(s);
                              setPlanForm({ plan_id: String(s.plan_id || 1), billing_cycle: s.billing_cycle || 'monthly', effective_mode: 'immediate', proration_note: '' });
                            }}
                            className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm"
                          >
                            Plan
                          </button>
                          <button onClick={() => quickAction(s, 'generate-invoice')} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">Invoice</button>
                          <button onClick={() => quickAction(s, 'send-reminder')} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">Remind</button>
                          {s.status === 'suspended' || s.status === 'paused' || s.status === 'cancelled' ? (
                            <button onClick={() => quickAction(s, 'reactivate')} className="min-h-[44px] px-2.5 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-sm">Reactivate</button>
                          ) : (
                            <>
                              <button onClick={() => quickAction(s, 'pause')} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">Pause</button>
                              <button onClick={() => { setCancelModal(s); setCancelForm({ reason: '', end_of_period: true }); }} className="min-h-[44px] px-2.5 py-1.5 rounded text-error border border-error bg-surface text-label-sm">Cancel</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'invoices' && (
        <section className="portal-card overflow-hidden">
          <div className="px-5 py-3 border-b border-outline-variant flex flex-wrap justify-between items-center gap-2">
            <h2 className="font-title text-title-lg">Platform Invoices</h2>
            <button onClick={exportInvoicesCsv} className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md">Export CSV</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Temple</th>
                  <th className="px-4 py-3">Subtotal</th>
                  <th className="px-4 py-3">GST</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{inv.invoice_no}</td>
                    <td className="px-4 py-3">{inv.temple_name}</td>
                    <td className="px-4 py-3 tabular-nums">{formatINR(inv.subtotal)}</td>
                    <td className="px-4 py-3 tabular-nums">{formatINR(inv.gst_amount)} ({inv.gst_pct}%)</td>
                    <td className="px-4 py-3 tabular-nums font-semibold">{formatINR(inv.amount)}</td>
                    <td className="px-4 py-3 capitalize">{inv.status}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button onClick={() => setViewInvoice(inv)} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm">View / PDF</button>
                        {inv.status !== 'paid' && (
                          <button
                            onClick={() => api.post(`/super/invoices/${inv.id}/mark-paid`, { payment_mode: 'UPI' }).then(load)}
                            className="min-h-[44px] px-2.5 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-sm"
                          >
                            Mark Paid
                          </button>
                        )}
                        {inv.status === 'paid' && (
                          <>
                            <button
                              onClick={() => api.post(`/super/invoices/${inv.id}/mark-unpaid`, {}).then(load)}
                              className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm"
                            >
                              Mark Unpaid
                            </button>
                            <button
                              onClick={() => { setRefundModal(inv); setRefundForm({ refund_amount: String(inv.amount), refund_reason: '' }); }}
                              className="min-h-[44px] px-2.5 py-1.5 rounded border border-error bg-surface text-error text-label-sm"
                            >
                              Refund
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Renew / Record Payment Modal */}
      <Modal
        open={Boolean(renewModal)}
        onClose={() => { clearActionKey(renewIdemRef); setRenewModal(null); }}
        title={`Renew & Record Payment: ${renewModal?.temple_name || ''}`}
      >
        <form onSubmit={submitRenew} className="flex flex-col gap-3">
          <input type="number" aria-label="Renewal amount in INR" placeholder="Amount (₹)" value={renewForm.amount} onChange={(e) => setRenewForm({ ...renewForm, amount: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select aria-label="Payment mode" value={renewForm.payment_mode} onChange={(e) => setRenewForm({ ...renewForm, payment_mode: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Card">Card</option>
              <option value="Cash">Cash</option>
            </select>
            <select aria-label="Billing cycle" value={renewForm.billing_cycle} onChange={(e) => setRenewForm({ ...renewForm, billing_cycle: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="monthly">Monthly</option>
              <option value="yearly">Annual</option>
            </select>
          </div>
          <input type="text" aria-label="Payment reference or UTR number" placeholder="Reference / UTR #" value={renewForm.payment_ref} onChange={(e) => setRenewForm({ ...renewForm, payment_ref: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" />
          <input type="date" aria-label="Payment date" value={renewForm.payment_date} onChange={(e) => setRenewForm({ ...renewForm, payment_date: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => { clearActionKey(renewIdemRef); setRenewModal(null); }} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Record &amp; Extend</button>
          </div>
        </form>
      </Modal>

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancelModal)}
        onClose={() => setCancelModal(null)}
        title={`Cancel Subscription: ${cancelModal?.temple_name || ''}`}
      >
        <form onSubmit={submitCancel} className="flex flex-col gap-3">
          <textarea aria-label="Cancellation reason" rows={3} placeholder="Cancellation reason *" value={cancelForm.reason} onChange={(e) => setCancelForm({ ...cancelForm, reason: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <label className="flex items-center gap-2 text-body-md">
            <input type="checkbox" checked={cancelForm.end_of_period} onChange={(e) => setCancelForm({ ...cancelForm, end_of_period: e.target.checked })} className="w-4 h-4 accent-primary" />
            Cancel at end of billing period (uncheck for immediate)
          </label>
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setCancelModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Close</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-error text-on-error font-label">Confirm Cancel</button>
          </div>
        </form>
      </Modal>

      {/* Upgrade/Downgrade Plan Modal */}
      <Modal
        open={Boolean(planModal)}
        onClose={() => setPlanModal(null)}
        title={`Upgrade / Downgrade: ${planModal?.temple_name || ''}`}
      >
        <form onSubmit={submitPlanChange} className="flex flex-col gap-3">
          <select aria-label="New plan" value={planForm.plan_id} onChange={(e) => setPlanForm({ ...planForm, plan_id: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatINR(p.price_monthly)}/mo)</option>)}
          </select>
          <select aria-label="Plan change effective timing" value={planForm.effective_mode} onChange={(e) => setPlanForm({ ...planForm, effective_mode: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
            <option value="immediate">Effective Immediately</option>
            <option value="next_cycle">Effective Next Billing Cycle</option>
          </select>
          <input type="text" aria-label="Proration note" placeholder="Proration note..." value={planForm.proration_note} onChange={(e) => setPlanForm({ ...planForm, proration_note: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setPlanModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Apply Plan Change</button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundModal)}
        onClose={() => { clearActionKey(refundIdemRef); setRefundModal(null); }}
        title={`Record Refund: ${refundModal?.invoice_no || ''}`}
      >
        <form onSubmit={submitRefund} className="flex flex-col gap-3">
          <input type="number" aria-label="Refund amount in INR" value={refundForm.refund_amount} onChange={(e) => setRefundForm({ ...refundForm, refund_amount: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <input type="text" aria-label="Refund reason" placeholder="Refund reason *" value={refundForm.refund_reason} onChange={(e) => setRefundForm({ ...refundForm, refund_reason: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => { clearActionKey(refundIdemRef); setRefundModal(null); }} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-error text-on-error font-label">Record Refund</button>
          </div>
        </form>
      </Modal>

      {/* Printable Invoice PDF Modal */}
      <Modal
        open={Boolean(viewInvoice)}
        onClose={() => setViewInvoice(null)}
        title="TempleOS Tax Invoice"
        maxWidth="max-w-lg"
      >
        {viewInvoice && (
          <div className="flex flex-col gap-4">
            <div className="flex justify-between items-start border-b border-outline-variant pb-4">
              <div>
                <div className="font-mono text-label-md">{viewInvoice.invoice_no}</div>
                <div className="text-label-sm text-on-surface-variant">Issued {new Date(viewInvoice.created_at).toLocaleDateString('en-IN')}</div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-surface-container text-label-sm uppercase">{viewInvoice.status}</span>
            </div>
            <div className="text-body-md">
              <div><strong>Billed To:</strong> {viewInvoice.temple_name}</div>
              <div>{viewInvoice.city}, {viewInvoice.state}, {viewInvoice.country}</div>
              {viewInvoice.receipt_tax_settings?.gstin && <div>GSTIN: {viewInvoice.receipt_tax_settings.gstin}</div>}
            </div>
            <div className="border-t border-b border-outline-variant py-3 flex flex-col gap-1 text-body-md">
              <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{formatINR(viewInvoice.subtotal)}</span></div>
              {Number(viewInvoice.discount_amount) > 0 && (
                <div className="flex justify-between text-status-confirmed"><span>Discount ({viewInvoice.coupon_code})</span><span className="tabular-nums">-{formatINR(viewInvoice.discount_amount)}</span></div>
              )}
              {Number(viewInvoice.gst_amount) > 0 && (
                <div className="flex justify-between"><span>GST ({viewInvoice.gst_pct}%)</span><span className="tabular-nums">{formatINR(viewInvoice.gst_amount)}</span></div>
              )}
              <div className="flex justify-between font-bold text-title-md pt-2 border-t"><span>Total</span><span className="tabular-nums">{formatINR(viewInvoice.amount)}</span></div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setViewInvoice(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Close</button>
              <button type="button" onClick={() => window.print()} className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Print / Save PDF</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
