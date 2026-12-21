import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, FormField, IstDateInput, StatusBadge } from '../../components/ui';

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
        <div className="flex flex-wrap gap-1.5 rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5">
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
              className={`px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
                tab === t.id ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {receiptModal && (
        <div className="p-5 rounded-md bg-status-confirmed-bg border border-status-confirmed/30 shadow-card flex flex-wrap items-center justify-between gap-4">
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
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print 80G</Button>
            <Button variant="ghost" size="sm" onClick={() => setReceiptModal(null)}>Close</Button>
          </div>
        </div>
      )}

      {tab === 'register' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <DataTable
              columns={[
                { key: 'receipt_no', label: 'Receipt', className: 'font-mono font-semibold text-primary' },
                { key: 'donor_name', label: 'Donor', className: 'font-medium' },
                { key: 'cause', label: 'Category' },
                { key: 'payment_method', label: 'Mode' },
                {
                  key: 'amount',
                  label: 'Amount',
                  align: 'right',
                  className: 'font-mono font-semibold text-status-confirmed',
                  render: (d) => formatINR(d.amount),
                },
              ]}
              rows={donations}
              pageSize={10}
            />
          </section>

          <section className="xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
            <h2 className="font-title text-title-lg mb-4">Record Donation</h2>
            <form onSubmit={handleDonate} className="flex flex-col gap-3">
              <label className="flex items-center gap-2 text-label-md">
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
                    className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                    required
                  />
                </FormField>
              )}
              <FormField label="Phone">
                <input
                  type="text"
                  value={form.donor_phone}
                  onChange={(e) => setForm({ ...form, donor_phone: e.target.value })}
                  className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                />
              </FormField>
              <FormField label="Category">
                <select
                  value={form.cause}
                  onChange={(e) => setForm({ ...form, cause: e.target.value })}
                  className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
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
                    className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline font-mono"
                    required
                  />
                </FormField>
                <FormField label="Mode">
                  <select
                    value={form.payment_method}
                    onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                    className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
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
          <section className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-title text-title-lg">Recurring Donation Plans</h2>
              <Button size="sm" variant="primary" icon="send" onClick={handleSendDueReminders}>
                Run Due Reminders
              </Button>
            </div>
            <DataTable
              columns={[
                { key: 'donor_name', label: 'Donor', className: 'font-medium' },
                { key: 'cause', label: 'Cause' },
                { key: 'frequency', label: 'Frequency', className: 'capitalize' },
                { key: 'next_due_date', label: 'Next Due', render: (r) => new Date(r.next_due_date).toLocaleDateString('en-IN') },
                { key: 'amount', label: 'Amount', align: 'right', className: 'font-mono font-semibold', render: (r) => formatINR(r.amount) },
              ]}
              rows={summary.recurringPlans}
            />
          </section>
          <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <h2 className="font-title text-title-lg mb-3">New Recurring Plan</h2>
            <form onSubmit={handleCreateRecurring} className="flex flex-col gap-3">
              <FormField label="Donor Name" required>
                <input type="text" value={recForm.donor_name} onChange={(e) => setRecForm({ ...recForm, donor_name: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline" required />
              </FormField>
              <FormField label="Phone">
                <input type="text" value={recForm.donor_phone} onChange={(e) => setRecForm({ ...recForm, donor_phone: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline" />
              </FormField>
              <FormField label="Amount (₹)">
                <input type="number" value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: Number(e.target.value) })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline font-mono" required />
              </FormField>
              <FormField label="Frequency">
                <select value={recForm.frequency} onChange={(e) => setRecForm({ ...recForm, frequency: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline">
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
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Annadhanam &amp; Festival Sponsor Calendar</h2>
          <DataTable
            columns={[
              { key: 'sponsor_date', label: 'Sponsored Date', className: 'font-mono', render: (r) => new Date(r.sponsor_date).toLocaleDateString('en-IN') },
              { key: 'donor_name', label: 'Sponsor', className: 'font-medium' },
              { key: 'cause', label: 'Cause' },
              { key: 'receipt_no', label: 'Receipt', className: 'font-mono text-primary' },
              { key: 'amount', label: 'Amount', align: 'right', className: 'font-mono font-semibold', render: (r) => formatINR(r.amount) },
            ]}
            rows={summary.sponsorCalendar}
            emptyMessage="No sponsored dates recorded yet."
          />
        </section>
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <h2 className="font-title text-title-lg mb-3">By Category</h2>
            <DataTable
              columns={[
                { key: 'category', label: 'Category', className: 'font-medium' },
                { key: 'count', label: 'Count', align: 'right' },
                { key: 'total', label: 'Total', align: 'right', className: 'font-mono font-semibold', render: (r) => formatINR(r.total) },
              ]}
              rows={summary.byCategory}
            />
          </section>
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <h2 className="font-title text-title-lg mb-3">By Month</h2>
            <DataTable
              columns={[
                { key: 'month', label: 'Month', className: 'font-mono' },
                { key: 'count', label: 'Count', align: 'right' },
                { key: 'total', label: 'Total', align: 'right', className: 'font-mono font-semibold', render: (r) => formatINR(r.total) },
              ]}
              rows={summary.byMonth}
            />
          </section>
        </div>
      )}

      {tab === 'top' && summary.topDonors && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Top Donors (Permission-Gated)</h2>
          <DataTable
            columns={[
              { key: 'donor_name', label: 'Donor', className: 'font-medium' },
              { key: 'donor_phone', label: 'Phone', className: 'font-mono' },
              { key: 'count', label: 'Offerings', align: 'right' },
              { key: 'total', label: 'Total Contributed', align: 'right', className: 'font-mono font-semibold text-status-confirmed', render: (r) => formatINR(r.total) },
            ]}
            rows={summary.topDonors}
          />
        </section>
      )}
    </div>
  );
}
