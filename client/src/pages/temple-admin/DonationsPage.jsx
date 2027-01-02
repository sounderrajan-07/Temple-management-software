import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, EmptyState, FormField, IstDateInput, StatusBadge } from '../../components/ui';

export default function DonationsPage() {
  const toast = useToast();
  const [tab, setTab] = useState('register'); // 'register' | 'recurring' | 'sponsors' | 'reports' | 'top'
  const [donations, setDonations] = useState([]);
  const [summary, setSummary] = useState({
    byCategory: [],
    byMonth: [],
    sponsorCalendar: [],
    recurringPlans: [],
    topDonors: null,
    receiptSettings: {},
  });
  const [receiptModal, setReceiptModal] = useState(null);
  const [verifyingId, setVerifyingId] = useState(null);
  const [paymentRefInput, setPaymentRefInput] = useState('');

  const [form, setForm] = useState({
    donor_name: '',
    donor_phone: '',
    cause: 'Daily Annadhanam',
    amount: 501,
    payment_method: 'UPI',
    is_80g: true,
    is_anonymous: false,
    sponsor_date: '',
  });

  const [recForm, setRecForm] = useState({
    donor_name: '',
    donor_phone: '',
    cause: 'Daily Annadhanam',
    amount: 1001,
    frequency: 'monthly',
    next_due_date: new Date().toISOString().slice(0, 10),
  });

  function load() {
    api.get('/donations').then(setDonations).catch(() => {});
    api.get('/donations/summary').then(setSummary).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleDonate(e) {
    e.preventDefault();
    try {
      const res = await api.post('/donations', {
        ...form,
        amount: Number(form.amount),
        sponsor_date: form.sponsor_date || null,
      });
      setReceiptModal(res);
      setForm({ ...form, donor_name: '', donor_phone: '', sponsor_date: '' });
      toast.push(`80G Receipt ${res.donation.receipt_no} issued`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to record donation', { tone: 'error' });
    }
  }

  async function handleDonationStatus(donationId, nextStatus, paymentReference = '') {
    try {
      const payload = { status: nextStatus };
      const cleanRef = String(paymentReference || '').trim();
      if (cleanRef) payload.payment_reference = cleanRef;
      await api.patch(`/donations/${donationId}/status`, payload);
      setVerifyingId(null);
      setPaymentRefInput('');
      toast.push(
        nextStatus === 'completed' ? 'Donation marked paid and posted to ledger' : `Donation marked ${nextStatus}`,
        { tone: 'success' }
      );
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to update donation status', { tone: 'error' });
    }
  }

  async function handleCreateRecurring(e) {
    e.preventDefault();
    try {
      await api.post('/donations/recurring', recForm);
      setRecForm({ ...recForm, donor_name: '', donor_phone: '' });
      toast.push('Recurring donation plan created', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to create plan', { tone: 'error' });
    }
  }

  async function handleSendDueReminders() {
    try {
      const res = await api.post('/donations/recurring/send-reminders', {});
      toast.push(`Sent ${res.sentCount} recurring donation reminders`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to send reminders', { tone: 'error' });
    }
  }

  const categories = summary.receiptSettings?.donation_categories || [
    'Daily Annadhanam',
    'Goshala & Cow Care',
    'Gopuram Heritage Restoration',
    'General Hundi',
    'Festival Sponsorship',
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Donations &amp; 80G Receipts</h1>
          <p className="text-body-md text-on-surface-variant">
            Counter &amp; online offerings, recurring plans, Annadhanam sponsor calendar, and 80G tax receipts
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5 max-w-full">
          {[
            { id: 'register', label: 'Register' },
            { id: 'recurring', label: `Recurring (${summary.recurringPlans.length})` },
            { id: 'sponsors', label: `Sponsor Calendar (${summary.sponsorCalendar.length})` },
            { id: 'reports', label: 'Reports' },
            ...(summary.topDonors ? [{ id: 'top', label: 'Top Donors' }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
                tab === t.id ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {receiptModal && (
        <div className="a4-receipt-print p-5 rounded-md bg-status-confirmed-bg border border-status-confirmed/30 shadow-card flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge status="confirmed" label={receiptModal.donation.is_80g ? '80G Receipt' : 'Receipt'} />
              <span className="font-mono font-bold text-title-lg text-status-confirmed">{receiptModal.donation.receipt_no}</span>
            </div>
            <div className="text-body-md text-on-surface mt-1">
              {receiptModal.donation.donor_name} • {formatINR(receiptModal.donation.amount)} ({receiptModal.donation.cause})
            </div>
            {receiptModal.receiptMeta?.reg_80g_number && (
              <div className="text-label-md font-mono text-on-surface-variant mt-0.5">
                80G Reg No: {receiptModal.receiptMeta.reg_80g_number} (Valid till {receiptModal.receiptMeta.reg_80g_validity || '2028-03-31'})
              </div>
            )}
            <p className="text-label-md text-on-surface-variant mt-1">{receiptModal.notificationPreview}</p>
          </div>
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print 80G</Button>
            <Button variant="ghost" size="sm" onClick={() => setReceiptModal(null)}>Close</Button>
          </div>
        </div>
      )}

      {tab === 'register' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-8 portal-card overflow-hidden">
            {donations.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon="volunteer_activism"
                  title="No donations recorded yet"
                  description="Record a donation using the form to issue an 80G receipt and start the donation register."
                />
              </div>
            ) : (
              <DataTable
                columns={[
                  { key: 'receipt_no', label: 'Receipt', className: 'font-mono font-semibold text-primary whitespace-nowrap' },
                  { key: 'donor_name', label: 'Donor', className: 'font-medium' },
                  { key: 'cause', label: 'Category' },
                  { key: 'payment_method', label: 'Mode' },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (d) => {
                      const isExpired =
                        d.status === 'pending' &&
                        d.payment_expires_at &&
                        new Date(d.payment_expires_at).getTime() < Date.now();
                      return (
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <StatusBadge
                              status={d.status === 'completed' ? 'confirmed' : d.status || 'confirmed'}
                              label={
                                d.status === 'completed'
                                  ? 'Completed'
                                  : d.status === 'pending'
                                  ? isExpired
                                    ? 'Pending (Expired)'
                                    : 'Pending'
                                  : d.status || 'Completed'
                              }
                            />
                            {d.status === 'pending' && verifyingId !== d.id && (
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVerifyingId(d.id);
                                    setPaymentRefInput('');
                                  }}
                                  className="min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-DEFAULT bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/40 text-label-sm font-label font-semibold whitespace-nowrap hover:opacity-90"
                                >
                                  Mark Paid
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDonationStatus(d.id, 'failed')}
                                  className="min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-DEFAULT bg-surface border border-outline text-ink text-label-sm font-label whitespace-nowrap hover:bg-surface-container-low"
                                >
                                  Mark Failed
                                </button>
                              </div>
                            )}
                          </div>
                          {d.status === 'pending' && verifyingId === d.id && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-1">
                              <input
                                type="text"
                                aria-label="Payment UTR or reference"
                                value={paymentRefInput}
                                onChange={(e) => setPaymentRefInput(e.target.value)}
                                placeholder="UTR / Ref (optional)"
                                maxLength={128}
                                className="min-h-[44px] px-3 py-1.5 rounded-DEFAULT border border-outline text-label-sm w-44 bg-surface text-ink tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => handleDonationStatus(d.id, 'completed', paymentRefInput)}
                                className="min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-DEFAULT bg-status-confirmed text-on-status-confirmed text-label-sm font-label font-semibold whitespace-nowrap hover:opacity-90"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setVerifyingId(null);
                                  setPaymentRefInput('');
                                }}
                                className="min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-DEFAULT bg-surface border border-outline text-ink text-label-sm font-label whitespace-nowrap hover:bg-surface-container-low"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'amount',
                    label: 'Amount',
                    align: 'right',
                    className: 'tabular-nums font-semibold text-status-confirmed whitespace-nowrap',
                    render: (d) => formatINR(d.amount),
                  },
                ]}
                rows={donations}
                pageSize={10}
              />
            )}
          </section>

          <section className="xl:col-span-4 portal-card p-5">
            <h2 className="font-title text-title-lg mb-4">Record Donation</h2>
            <form onSubmit={handleDonate} className="flex flex-col gap-3">
              <label className="flex items-center gap-2 min-h-[44px] text-label-md">
                <input
                  type="checkbox"
                  checked={form.is_anonymous}
                  onChange={(e) => setForm({ ...form, is_anonymous: e.target.checked })}
                  className="w-4 h-4 accent-primary"
                />
                <span>Anonymous Offering</span>
              </label>
              {!form.is_anonymous && (
                <FormField label="Donor Name" required>
                  <input
                    type="text"
                    value={form.donor_name}
                    onChange={(e) => setForm({ ...form, donor_name: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                    required
                  />
                </FormField>
              )}
              <FormField label="Phone">
                <input
                  type="text"
                  value={form.donor_phone}
                  onChange={(e) => setForm({ ...form, donor_phone: e.target.value })}
                  className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                />
              </FormField>
              <FormField label="Category">
                <select
                  value={form.cause}
                  onChange={(e) => setForm({ ...form, cause: e.target.value })}
                  className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </FormField>
              <div className="grid grid-cols-2 gap-2">
                <FormField label="Amount (₹)" required>
                  <input
                    type="number"
                    min="1"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums"
                    required
                  />
                </FormField>
                <FormField label="Mode">
                  <select
                    value={form.payment_method}
                    onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Online">Online</option>
                  </select>
                </FormField>
              </div>
              <IstDateInput
                label="Sponsor Date (Annadhanam / Festival)"
                value={form.sponsor_date}
                onChange={(e) => setForm({ ...form, sponsor_date: e.target.value })}
              />
              <Button type="submit" variant="primary" size="md" icon="volunteer_activism">
                Issue 80G Receipt
              </Button>
            </form>
          </section>
        </div>
      )}

      {tab === 'recurring' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 portal-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-title text-title-lg">Recurring Donation Plans</h2>
              <Button size="sm" variant="primary" icon="send" onClick={handleSendDueReminders}>
                Run Due Reminders
              </Button>
            </div>
            {(summary.recurringPlans || []).length === 0 ? (
              <EmptyState
                icon="autorenew"
                title="No recurring donation plans yet"
                description="Create a monthly, quarterly, or yearly plan using the form to start tracking recurring donors."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'donor_name', label: 'Donor', className: 'font-medium' },
                  { key: 'cause', label: 'Cause' },
                  { key: 'frequency', label: 'Frequency', className: 'capitalize' },
                  { key: 'next_due_date', label: 'Next Due', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.next_due_date).toLocaleDateString('en-IN') },
                  { key: 'amount', label: 'Amount', align: 'right', className: 'tabular-nums font-semibold whitespace-nowrap', render: (r) => formatINR(r.amount) },
                ]}
                rows={summary.recurringPlans || []}
              />
            )}
          </section>
          <section className="lg:col-span-4 portal-card p-5">
            <h2 className="font-title text-title-lg mb-3">New Recurring Plan</h2>
            <form onSubmit={handleCreateRecurring} className="flex flex-col gap-3">
              <FormField label="Donor Name" required>
                <input type="text" value={recForm.donor_name} onChange={(e) => setRecForm({ ...recForm, donor_name: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
              </FormField>
              <FormField label="Phone">
                <input type="text" value={recForm.donor_phone} onChange={(e) => setRecForm({ ...recForm, donor_phone: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" />
              </FormField>
              <FormField label="Amount (₹)">
                <input type="number" value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: Number(e.target.value) })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums" required />
              </FormField>
              <FormField label="Frequency">
                <select value={recForm.frequency} onChange={(e) => setRecForm({ ...recForm, frequency: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </FormField>
              <IstDateInput label="Next Due Date" value={recForm.next_due_date} onChange={(e) => setRecForm({ ...recForm, next_due_date: e.target.value })} required />
              <Button type="submit" variant="primary" size="md">Create Plan</Button>
            </form>
          </section>
        </div>
      )}

      {tab === 'sponsors' && (
        <section className="portal-card p-5">
          <h2 className="font-title text-title-lg mb-3">Annadhanam &amp; Festival Sponsor Calendar</h2>
          {(summary.sponsorCalendar || []).length === 0 ? (
            <EmptyState
              icon="event"
              title="No sponsor dates booked yet"
              description="Assign a sponsor date when recording an Annadhanam or festival donation to populate the calendar."
            />
          ) : (
            <DataTable
              columns={[
                { key: 'sponsor_date', label: 'Sponsored Date', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.sponsor_date).toLocaleDateString('en-IN') },
                { key: 'donor_name', label: 'Sponsor', className: 'font-medium' },
                { key: 'cause', label: 'Cause' },
                { key: 'receipt_no', label: 'Receipt', className: 'font-mono text-primary whitespace-nowrap' },
                { key: 'amount', label: 'Amount', align: 'right', className: 'tabular-nums font-semibold whitespace-nowrap', render: (r) => formatINR(r.amount) },
              ]}
              rows={summary.sponsorCalendar || []}
              emptyMessage="No sponsored dates recorded yet."
            />
          )}
        </section>
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="portal-card p-5">
            <h2 className="font-title text-title-lg mb-3">By Category</h2>
            {(summary.byCategory || []).length === 0 ? (
              <EmptyState
                icon="category"
                title="No category totals yet"
                description="Donation totals by category will appear here once donations are recorded."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'category', label: 'Category', className: 'font-medium' },
                  { key: 'count', label: 'Count', align: 'right', className: 'tabular-nums' },
                  { key: 'total', label: 'Total', align: 'right', className: 'tabular-nums font-semibold', render: (r) => formatINR(r.total) },
                ]}
                rows={summary.byCategory || []}
              />
            )}
          </section>
          <section className="portal-card p-5">
            <h2 className="font-title text-title-lg mb-3">By Month</h2>
            {(summary.byMonth || []).length === 0 ? (
              <EmptyState
                icon="calendar_month"
                title="No monthly totals yet"
                description="Monthly donation totals will appear here once donations are recorded."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'month', label: 'Month', className: 'tabular-nums whitespace-nowrap' },
                  { key: 'count', label: 'Count', align: 'right', className: 'tabular-nums' },
                  { key: 'total', label: 'Total', align: 'right', className: 'tabular-nums font-semibold', render: (r) => formatINR(r.total) },
                ]}
                rows={summary.byMonth || []}
              />
            )}
          </section>
        </div>
      )}

      {tab === 'top' && summary.topDonors && (
        <section className="portal-card p-5">
          <h2 className="font-title text-title-lg mb-3">Top Donors (Permission-Gated)</h2>
          {(summary.topDonors || []).length === 0 ? (
            <EmptyState
              icon="workspace_premium"
              title="No top donor data available"
              description="Top donors appear once donations are recorded and permissions allow viewing this report."
            />
          ) : (
            <DataTable
              columns={[
                { key: 'donor_name', label: 'Donor', className: 'font-medium' },
                { key: 'donor_phone', label: 'Phone', className: 'tabular-nums whitespace-nowrap' },
                { key: 'count', label: 'Offerings', align: 'right', className: 'tabular-nums' },
                { key: 'total', label: 'Total Contributed', align: 'right', className: 'tabular-nums font-semibold text-status-confirmed whitespace-nowrap', render: (r) => formatINR(r.total) },
              ]}
              rows={summary.topDonors}
            />
          )}
        </section>
      )}
    </div>
  );
}
