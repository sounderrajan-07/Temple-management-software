import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function FinancePage() {
  const [data, setData] = useState({ entries: [], summary: { income: 0, expense: 0, netBalance: 0, pendingCount: 0 } });
  const [filter, setFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    entry_type: 'expense',
    category: 'Prasadam & Kitchen',
    description: '',
    amount: '',
    payment_mode: 'Bank Transfer',
  });

  function load(type = filter) {
    api.get(`/ledger?type=${type}`).then(setData);
  }

  useEffect(() => {
    load(filter);
  }, [filter]);

  async function handleAdd(e) {
    e.preventDefault();
    await api.post('/ledger', { ...form, amount: Number(form.amount) });
    setShowModal(false);
    setForm({ entry_type: 'expense', category: 'Prasadam & Kitchen', description: '', amount: '', payment_mode: 'Bank Transfer' });
    load();
  }

  function exportCsv() {
    const header = 'Date,Type,Category,Description,Reference,Mode,Status,Amount\n';
    const rows = data.entries
      .map(
        (r) =>
          `${r.entry_date},${r.entry_type},"${r.category}","${r.description}",${r.reference_code},${r.payment_mode},${r.status},${r.amount}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'templeos-trust-ledger.csv';
    a.click();
  }

  const { entries, summary } = data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Finance &amp; Trust Ledger</h1>
          <p className="text-body-md text-on-surface-variant">
            Auditable temple trust accounting, 80G donations, and ritual expenses
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={exportCsv}
            className="px-4 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest font-label text-label-md hover:bg-surface-container-low"
          >
            Export CSV
          </button>
          <button
            onClick={() => setShowModal(true)}
            className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md hover:opacity-90"
          >
            + Record Entry
          </button>
        </div>
      </div>

      {/* 5 Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Gross Income</div>
          <div className="font-display text-headline-md text-status-confirmed mt-1 tabular-nums">{formatINR(summary.income)}</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Total Expenses</div>
          <div className="font-display text-headline-md text-error mt-1 tabular-nums">{formatINR(summary.expense)}</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Net Trust Surplus</div>
          <div className="font-display text-headline-md text-primary-text mt-1 tabular-nums">{formatINR(summary.netBalance)}</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Total Entries</div>
          <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">{entries.length}</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Pending Audit</div>
          <div className="font-display text-headline-md text-status-pending mt-1 tabular-nums">{summary.pendingCount}</div>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex gap-2">
        {[
          { id: 'all', label: 'All Ledger Entries' },
          { id: 'income', label: 'Income Only' },
          { id: 'expense', label: 'Expenses Only' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setFilter(t.id)}
            className={`px-4 py-2 rounded-DEFAULT font-label text-label-md ${
              filter === t.id
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Ledger Table */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant">
          <h2 className="font-title text-title-lg text-on-surface">Ledger Entries</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Ref Code</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Mode</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {entries.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3.5 font-mono text-label-md">
                    {new Date(r.entry_date).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-label-sm text-on-surface-variant">{r.reference_code}</td>
                  <td className="px-5 py-3.5 font-medium">{r.category}</td>
                  <td className="px-5 py-3.5 text-on-surface-variant">{r.description}</td>
                  <td className="px-5 py-3.5">{r.payment_mode}</td>
                  <td className="px-5 py-3.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-label-sm capitalize ${
                        r.status === 'reconciled'
                          ? 'bg-status-confirmed-bg text-status-confirmed'
                          : 'bg-status-pending-bg text-status-pending'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td
                    className={`px-5 py-3.5 text-right font-mono font-semibold ${
                      r.entry_type === 'income' ? 'text-status-confirmed' : 'text-error'
                    }`}
                  >
                    {r.entry_type === 'income' ? '+' : '-'}
                    {formatINR(r.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest rounded-md border border-outline-variant max-w-md w-full p-6">
            <h3 className="font-display text-headline-md mb-4">Record Ledger Entry</h3>
            <form onSubmit={handleAdd} className="flex flex-col gap-3">
              <select
                value={form.entry_type}
                onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              >
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </select>
              <input
                type="text"
                placeholder="Category (e.g. Flowers & Deepam)"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
                required
              />
              <input
                type="text"
                placeholder="Description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
                required
              />
              <input
                type="number"
                placeholder="Amount (₹)"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
                required
              />
              <div className="flex justify-end gap-2 mt-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-DEFAULT border border-outline">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
