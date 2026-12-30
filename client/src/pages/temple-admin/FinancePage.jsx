import React, { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, EmptyState, FormField, KpiCard, Modal, StatusBadge } from '../../components/ui';

export default function FinancePage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [mainTab, setMainTab] = useState('ledger'); // 'ledger' | 'cash_bank' | 'reports' | 'controls'
  const [data, setData] = useState({ entries: [], summary: { income: 0, expense: 0, netBalance: 0, pendingCount: 0 } });
  const [cashBank, setCashBank] = useState({ bankAccounts: [], settlements: [], modeSummary: [], dayCloses: [] });
  const [reports, setReports] = useState(null);
  const [periodLocks, setPeriodLocks] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState(() => searchParams.get('type') || 'all');
  const [dateFilter, setDateFilter] = useState(() => (searchParams.get('date') === 'today' ? new Date().toISOString().slice(0, 10) : ''));
  const [q, setQ] = useState(() => searchParams.get('q') || '');

  const [reportDate, setReportDate] = useState(new Date().toISOString().slice(0, 10));
  const [reportMonth, setReportMonth] = useState(new Date().toISOString().slice(0, 7));
  const [lockMonth, setLockMonth] = useState(new Date().toISOString().slice(0, 7));

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    entry_type: 'expense',
    category: 'Prasadam & Kitchen',
    description: '',
    vendor_name: '',
    attachment_url: '',
    amount: '',
    payment_mode: 'Bank Transfer',
  });

  const [bankForm, setBankForm] = useState({ account_name: '', bank_name: '', account_number_masked: '', ifsc: '', opening_balance: 0 });
  const [settleForm, setSettleForm] = useState({ utr_ref: '', amount: '', mode: 'UPI' });

  useEffect(() => {
    const action = searchParams.get('action');
    if (action === 'new-expense') {
      setForm((p) => ({ ...p, entry_type: 'expense' }));
      setShowModal(true);
    } else if (action === 'new-donation') {
      setForm((p) => ({ ...p, entry_type: 'income', category: '80G Donation' }));
      setShowModal(true);
    }
  }, [searchParams]);

  function loadAll() {
    setLoading(true);
    Promise.all([
      api.get(`/ledger?type=${filter}`).then(setData),
      api.get('/finance/cash-bank').then(setCashBank).catch(() => {}),
      api.get(`/finance/reports?date=${reportDate}&month=${reportMonth}`).then(setReports).catch(() => {}),
      api.get('/finance/period-locks').then(setPeriodLocks).catch(() => {}),
      api.get('/finance/audit').then(setAuditLogs).catch(() => {}),
    ]).finally(() => setLoading(false));
  }

  useEffect(() => {
    loadAll();
  }, [filter, reportDate, reportMonth]);

  const filteredEntries = useMemo(() => {
    return (data.entries || []).filter((r) => {
      if (dateFilter) {
        const dStr = new Date(r.entry_date).toISOString().slice(0, 10);
        if (dStr !== dateFilter) return false;
      }
      if (q.trim()) {
        const needle = q.trim().toLowerCase();
        const hay = `${r.reference_code || ''} ${r.category} ${r.description} ${r.vendor_name || ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [data.entries, dateFilter, q]);

  async function handleAddEntry(e) {
    e.preventDefault();
    try {
      const created = await api.post('/ledger', { ...form, amount: Number(form.amount) });
      setShowModal(false);
      setForm({ entry_type: 'expense', category: 'Prasadam & Kitchen', description: '', vendor_name: '', attachment_url: '', amount: '', payment_mode: 'Bank Transfer' });
      toast.push(
        created.status === 'pending_approval'
          ? 'Expense queued for maker-checker approval'
          : 'Ledger entry recorded',
        { tone: created.status === 'pending_approval' ? 'warning' : 'success' }
      );
      loadAll();
    } catch (err) {
      toast.push(err.message || 'Failed to save entry', { tone: 'error' });
    }
  }

  async function handleApprove(id) {
    try {
      await api.post(`/finance/ledger/${id}/approve`, {});
      toast.push('Expense approved & settled', { tone: 'success' });
      loadAll();
    } catch (err) {
      toast.push(err.message || 'Approval denied', { tone: 'error' });
    }
  }

  async function handleReverse(id) {
    const reason = window.prompt('Enter reversal reason:', 'Adjustment reversal');
    if (!reason) return;
    try {
      await api.post(`/finance/ledger/${id}/reverse`, { reason });
      toast.push('Reversal entry posted', { tone: 'success' });
      loadAll();
    } catch (err) {
      toast.push(err.message || 'Reversal failed', { tone: 'error' });
    }
  }

  async function handleLockPeriod(e) {
    e.preventDefault();
    try {
      await api.post('/finance/period-locks', { period_month: lockMonth });
      toast.push(`Period ${lockMonth} locked`, { tone: 'success' });
      loadAll();
    } catch (err) {
      toast.push(err.message || 'Period lock failed', { tone: 'error' });
    }
  }

  function exportCsv() {
    const header = 'Date,Type,Category,Vendor,Description,Reference,Mode,Status,Amount\n';
    const rows = filteredEntries
      .map(
        (r) =>
          `${r.entry_date},${r.entry_type},"${r.category}","${r.vendor_name || ''}","${r.description}",${r.reference_code},${r.payment_mode},${r.status},${r.amount}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'templeos-trust-ledger.csv';
    a.click();
  }

  const { summary } = data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Finance &amp; Trust Ledger</h1>
          <p className="text-body-md text-on-surface-variant">
            Maker-checker approvals, immutable reversals, cash/bank/UPI reconciliation, reports &amp; period locks
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" icon="download" onClick={exportCsv}>Export CSV</Button>
          <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print PDF</Button>
          <Button variant="primary" size="sm" icon="add" onClick={() => setShowModal(true)}>Record Entry</Button>
        </div>
      </div>

      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiCard label="Approved Income" value={formatINR(summary.income)} accent="success" icon="trending_up" />
        <KpiCard label="Approved Expenses" value={formatINR(summary.expense)} icon="trending_down" />
        <KpiCard label="Net Trust Surplus" value={formatINR(summary.netBalance)} accent="primary" icon="account_balance_wallet" />
        <KpiCard label="Ledger Entries" value={filteredEntries.length} icon="receipt_long" />
        <KpiCard
          label="Pending Approvals"
          value={summary.pendingCount}
          accent={summary.pendingCount > 0 ? 'warning' : 'default'}
          icon="pending_actions"
        />
      </section>

      {/* Main Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5 w-fit max-w-full">
        {[
          { id: 'ledger', label: 'Ledger & Approvals' },
          { id: 'cash_bank', label: 'Cash, Bank & UPI Recon' },
          { id: 'reports', label: 'Financial Reports' },
          { id: 'controls', label: `Period Locks (${periodLocks.length}) & Audit` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setMainTab(t.id)}
            className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
              mainTab === t.id ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mainTab === 'ledger' && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
          <div className="p-4 border-b border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {['all', 'income', 'expense'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`min-h-[44px] sm:min-h-[34px] px-3 py-1 rounded-full text-label-md capitalize ${
                    filter === f ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="date"
                aria-label="Filter ledger by date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded border border-outline tabular-nums text-label-md"
              />
              <input
                type="text"
                aria-label="Search ledger by reference, vendor, or category"
                placeholder="Search ref, vendor, category..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="min-h-[44px] sm:min-h-[36px] px-3 py-1 rounded border border-outline text-label-md"
              />
            </div>
          </div>

          {!loading && filteredEntries.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon="receipt_long"
                title="No ledger entries found"
                description="Record an income or expense entry, or clear the date or search filters to see existing ledger entries."
                actionLabel="Record Entry"
                onAction={() => setShowModal(true)}
              />
            </div>
          ) : (
            <DataTable
              loading={loading}
              rows={filteredEntries}
              pageSize={10}
              columns={[
                { key: 'entry_date', label: 'Date', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.entry_date).toLocaleDateString('en-IN') },
                { key: 'reference_code', label: 'Ref / Source', className: 'font-mono text-label-sm whitespace-nowrap', render: (r) => `${r.reference_code || '—'} (${r.source_type || 'manual'})` },
                { key: 'category', label: 'Category', render: (r) => <div><div className="font-medium">{r.category}</div>{r.vendor_name && <div className="text-label-sm text-on-surface-variant">{r.vendor_name}</div>}</div> },
                { key: 'description', label: 'Description' },
                {
                  key: 'status',
                  label: 'Status',
                  render: (r) => (
                    <StatusBadge
                      status={r.status === 'reconciled' ? 'confirmed' : r.status === 'pending_approval' ? 'pending' : r.status === 'reversed' ? 'cancelled' : 'pending'}
                      label={r.status.replace('_', ' ')}
                    />
                  ),
                },
                {
                  key: 'amount',
                  label: 'Amount',
                  align: 'right',
                  className: 'tabular-nums font-semibold whitespace-nowrap',
                  render: (r) => (
                    <span className={r.entry_type === 'income' ? 'text-status-confirmed' : 'text-error'}>
                      {r.entry_type === 'income' ? '+' : '-'}{formatINR(r.amount)}
                    </span>
                  ),
                },
              ]}
              renderRowActions={(r) => (
                <div className="inline-flex gap-1.5">
                  {r.status === 'pending_approval' && (
                    <Button size="sm" variant="primary" onClick={() => handleApprove(r.id)}>Approve</Button>
                  )}
                  {r.status !== 'reversed' && (
                    <Button size="sm" variant="outline" onClick={() => handleReverse(r.id)}>Reverse</Button>
                  )}
                </div>
              )}
            />
          )}
        </section>
      )}

      {mainTab === 'cash_bank' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
            <h2 className="font-title text-title-lg">Bank Accounts &amp; Mode Summary</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {cashBank.modeSummary.map((m, i) => (
                <div key={i} className="p-3 rounded bg-surface-container-low border border-outline-variant text-label-md">
                  <div className="text-on-surface-variant">{m.payment_mode} ({m.entry_type})</div>
                  <div className="tabular-nums font-bold text-title-md">{formatINR(m.total)}</div>
                </div>
              ))}
            </div>
            <div className="divide-y divide-outline-variant border border-outline-variant rounded-DEFAULT">
              {cashBank.bankAccounts.map((b) => (
                <div key={b.id} className="p-3 flex justify-between items-center gap-3 text-body-md">
                  <div className="min-w-0">
                    <div className="font-medium">{b.account_name} ({b.bank_name})</div>
                    <div className="text-label-sm font-mono text-on-surface-variant break-all">{b.account_number_masked} • {b.ifsc}</div>
                  </div>
                  <span className="tabular-nums font-semibold whitespace-nowrap">{formatINR(b.opening_balance)}</span>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/finance/bank-accounts', bankForm);
                setBankForm({ account_name: '', bank_name: '', account_number_masked: '', ifsc: '', opening_balance: 0 });
                toast.push('Bank account added', { tone: 'success' });
                loadAll();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-outline-variant"
            >
              <input aria-label="Account name" placeholder="Account Name" value={bankForm.account_name} onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline text-label-md" required />
              <input aria-label="Bank name" placeholder="Bank Name" value={bankForm.bank_name} onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline text-label-md" required />
              <input aria-label="Masked account number" placeholder="Masked Acc No" value={bankForm.account_number_masked} onChange={(e) => setBankForm({ ...bankForm, account_number_masked: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline text-label-md font-mono" required />
              <Button type="submit" size="sm" variant="outline">+ Add Bank</Button>
            </form>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
            <h2 className="font-title text-title-lg">UPI / Gateway Settlement Reconciliation</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/finance/settlements', settleForm);
                setSettleForm({ utr_ref: '', amount: '', mode: 'UPI' });
                toast.push('Settlement recorded', { tone: 'success' });
                loadAll();
              }}
              className="flex flex-wrap gap-2"
            >
              <input aria-label="UTR or reference number" placeholder="UTR / Ref No" value={settleForm.utr_ref} onChange={(e) => setSettleForm({ ...settleForm, utr_ref: e.target.value })} className="flex-1 min-w-[140px] min-h-[44px] px-2.5 py-1.5 rounded border border-outline font-mono text-label-md" required />
              <input type="number" aria-label="Settlement amount (₹)" placeholder="Amount (₹)" value={settleForm.amount} onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })} className="w-28 min-h-[44px] px-2.5 py-1.5 rounded border border-outline tabular-nums text-label-md" required />
              <Button type="submit" size="sm" variant="primary">Reconcile UTR</Button>
            </form>
            {(cashBank.settlements || []).length === 0 ? (
              <EmptyState
                icon="account_balance"
                title="No settlements recorded yet"
                description="Reconcile a UPI or gateway settlement UTR above to start matching collections."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'utr_ref', label: 'UTR Ref', className: 'font-mono text-label-sm whitespace-nowrap' },
                  { key: 'mode', label: 'Mode' },
                  { key: 'amount', label: 'Amount', align: 'right', className: 'tabular-nums', render: (s) => formatINR(s.amount) },
                  { key: 'status', label: 'Status', render: (s) => <StatusBadge status={s.status === 'matched' ? 'confirmed' : 'pending'} label={s.status} /> },
                ]}
                rows={cashBank.settlements || []}
                emptyMessage="No gateway settlements imported yet."
                pageSize={6}
              />
            )}
          </section>
        </div>
      )}

      {mainTab === 'reports' && reports && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-3 items-center">
            <FormField label="Daily Report Date">
              <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="min-h-[44px] px-3 py-1.5 rounded border border-outline tabular-nums" />
            </FormField>
            <FormField label="Monthly Statement">
              <input type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} className="min-h-[44px] px-3 py-1.5 rounded border border-outline tabular-nums" />
            </FormField>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-md bg-surface-container-lowest border border-outline-variant shadow-card">
              <h3 className="font-title text-title-md mb-2">Daily Collection ({reports.date})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular-nums">
                <div><span className="text-label-sm text-on-surface-variant block">Income</span><strong className="text-status-confirmed">{formatINR(reports.dailyCollection.income)}</strong></div>
                <div><span className="text-label-sm text-on-surface-variant block">Expense</span><strong className="text-error">{formatINR(reports.dailyCollection.expense)}</strong></div>
                <div><span className="text-label-sm text-on-surface-variant block">Net</span><strong className="text-primary">{formatINR(reports.dailyCollection.net)}</strong></div>
              </div>
            </div>
            <div className="p-5 rounded-md bg-surface-container-lowest border border-outline-variant shadow-card">
              <h3 className="font-title text-title-md mb-2">Monthly Statement ({reports.month})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular-nums">
                <div><span className="text-label-sm text-on-surface-variant block">Income</span><strong className="text-status-confirmed">{formatINR(reports.monthlyStatement.income)}</strong></div>
                <div><span className="text-label-sm text-on-surface-variant block">Expense</span><strong className="text-error">{formatINR(reports.monthlyStatement.expense)}</strong></div>
                <div><span className="text-label-sm text-on-surface-variant block">Net</span><strong className="text-primary">{formatINR(reports.monthlyStatement.net)}</strong></div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
              <h3 className="font-title text-title-md mb-3">Category-Wise Summary</h3>
              {(reports.byCategory || []).length === 0 ? (
                <EmptyState
                  icon="category"
                  title="No category summary yet"
                  description="Category totals appear here once ledger entries are recorded for the selected period."
                />
              ) : (
                <DataTable
                  columns={[
                    { key: 'category', label: 'Category' },
                    { key: 'entry_type', label: 'Type', className: 'capitalize' },
                    { key: 'total', label: 'Total', align: 'right', className: 'tabular-nums font-semibold', render: (r) => formatINR(r.total) },
                  ]}
                  rows={reports.byCategory || []}
                  pageSize={6}
                />
              )}
            </section>
            <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
              <h3 className="font-title text-title-md mb-3">Service-Wise Revenue</h3>
              {(reports.byService || []).length === 0 ? (
                <EmptyState
                  icon="receipt_long"
                  title="No service revenue yet"
                  description="Revenue by pooja or seva appears here once bookings are recorded for the selected period."
                />
              ) : (
                <DataTable
                  columns={[
                    { key: 'service_name', label: 'Service' },
                    { key: 'count', label: 'Bookings', align: 'right' },
                    { key: 'total', label: 'Revenue', align: 'right', className: 'tabular-nums font-semibold', render: (r) => formatINR(r.total) },
                  ]}
                  rows={reports.byService || []}
                  pageSize={6}
                />
              )}
            </section>
          </div>
        </div>
      )}

      {mainTab === 'controls' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
            <h2 className="font-title text-title-lg">Period Lock (Month Close)</h2>
            <form onSubmit={handleLockPeriod} className="flex flex-wrap gap-2">
              <input
                type="month"
                aria-label="Period month to lock"
                value={lockMonth}
                onChange={(e) => setLockMonth(e.target.value)}
                className="min-h-[44px] px-3 py-1.5 rounded-DEFAULT border border-outline tabular-nums"
                required
              />
              <Button type="submit" variant="primary" size="md" icon="lock">Lock Month</Button>
            </form>
            {periodLocks.length === 0 ? (
              <EmptyState
                icon="lock_clock"
                title="No periods locked yet"
                description="Lock a month above after closing its ledger to prevent back-dated edits."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'period_month', label: 'Month', className: 'tabular-nums font-bold' },
                  { key: 'locked_by', label: 'Locked By' },
                  { key: 'status', label: 'Status', render: (l) => <StatusBadge status="completed" label={l.status} /> },
                ]}
                rows={periodLocks}
                emptyMessage="No months locked yet."
              />
            )}
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <h2 className="font-title text-title-lg mb-3">Finance Audit Trail</h2>
            {auditLogs.length === 0 ? (
              <EmptyState
                icon="history"
                title="No audit activity yet"
                description="Finance approvals, reversals, and period locks will be logged here."
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'created_at', label: 'Time', className: 'tabular-nums whitespace-nowrap', render: (a) => new Date(a.created_at).toLocaleString('en-IN') },
                  { key: 'actor_email', label: 'Actor' },
                  { key: 'action', label: 'Action', className: 'font-mono text-label-sm' },
                ]}
                rows={auditLogs}
                pageSize={8}
              />
            )}
          </section>
        </div>
      )}

      <Modal open={showModal} onClose={() => setShowModal(false)} title="Record Ledger Entry">
        <form onSubmit={handleAddEntry} className="flex flex-col gap-3">
          <FormField label="Entry Type">
            <select value={form.entry_type} onChange={(e) => setForm({ ...form, entry_type: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline">
              <option value="income">Income</option>
              <option value="expense">Expense (Maker-checker if ≥ ₹5,000)</option>
            </select>
          </FormField>
          <FormField label="Category" required>
            <input type="text" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline" required />
          </FormField>
          <FormField label="Vendor / Payee">
            <input type="text" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline" />
          </FormField>
          <FormField label="Description" required>
            <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline" required />
          </FormField>
          <FormField label="Bill Attachment URL">
            <input type="text" placeholder="https://..." value={form.attachment_url} onChange={(e) => setForm({ ...form, attachment_url: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline" />
          </FormField>
          <FormField label="Amount (₹)" required>
            <input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="min-h-[44px] px-3 py-2 rounded border border-outline tabular-nums" required />
          </FormField>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Entry</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
