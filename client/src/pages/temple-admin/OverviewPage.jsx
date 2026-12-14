import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';

export default function OverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/overview').then(setData).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-8 text-on-surface-variant">Loading temple operations...</div>;
  if (!data) return null;

  const { kpis, upcomingPoojas, upcomingFestivals, recentLedger, staff } = data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Temple Operations Overview</h1>
          <p className="text-body-md text-on-surface-variant">
            Real-time snapshot of bookings, trust ledger, staff &amp; devotee communication
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/admin/counter"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[18px]">point_of_sale</span>
            Fast Counter Booking
          </Link>
          <Link
            to="/admin/communications"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest font-label text-label-md hover:bg-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]">campaign</span>
            Broadcast Update
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Today&apos;s Bookings</div>
          <div className="font-display text-headline-lg text-on-surface mt-1 tabular-nums">{kpis.todayBookings}</div>
          <div className="text-label-sm text-status-confirmed mt-1">Counter + Online</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Registered Devotees</div>
          <div className="font-display text-headline-lg text-on-surface mt-1 tabular-nums">{kpis.totalDevotees}</div>
          <div className="text-label-sm text-on-surface-variant mt-1">With Gotra &amp; Nakshatra</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Total Income</div>
          <div className="font-display text-headline-lg text-status-confirmed mt-1 tabular-nums">{formatINR(kpis.totalIncome)}</div>
          <div className="text-label-sm text-on-surface-variant mt-1">Poojas + 80G Donations</div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm">
          <div className="text-label-md text-on-surface-variant">Net Trust Balance</div>
          <div className="font-display text-headline-lg text-primary-text mt-1 tabular-nums">{formatINR(kpis.netBalance)}</div>
          <div className="text-label-sm text-on-surface-variant mt-1">Expenses: {formatINR(kpis.totalExpense)}</div>
        </div>
        <Link
          to="/admin/communications"
          className="bg-primary-container border border-primary/30 rounded-md p-4 shadow-sm hover:shadow transition"
        >
          <div className="text-label-md text-on-primary-container">Open Devotee Queries</div>
          <div className="font-display text-headline-lg text-on-primary-container mt-1 tabular-nums">{kpis.openMessages}</div>
          <div className="text-label-sm text-primary-text mt-1 flex items-center gap-1">
            <span>Reply in Comms Hub</span>
            <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
          </div>
        </Link>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Upcoming Poojas */}
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-title text-title-lg text-on-surface">Upcoming Poojas (Today &amp; Tomorrow)</h2>
            <Link to="/admin/bookings" className="text-label-md text-primary-text hover:underline">
              View Calendar
            </Link>
          </div>
          <div className="divide-y divide-outline-variant">
            {upcomingPoojas.map((b) => (
              <div key={b.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-label text-label-lg text-on-surface">{b.service_name}</div>
                  <div className="text-body-md text-on-surface-variant">
                    {b.devotee_name} {b.gotra ? `• ${b.gotra} Gotra` : ''} • {b.priest_name}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-mono-md text-on-surface">{b.time_slot}</div>
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded-full text-label-sm ${
                      b.status === 'confirmed'
                        ? 'bg-status-confirmed-bg text-status-confirmed'
                        : 'bg-status-pending-bg text-status-pending'
                    }`}
                  >
                    {b.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Staff Availability & Festivals */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-title text-title-lg text-on-surface">Upcoming Festivals</h2>
              <Link to="/admin/festivals" className="text-label-md text-primary-text hover:underline">
                Manage
              </Link>
            </div>
            <div className="flex flex-col gap-3">
              {upcomingFestivals.map((f) => (
                <div key={f.id} className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  <div className="flex justify-between items-start gap-2">
                    <div className="font-label text-label-lg text-on-surface">{f.title}</div>
                    <span className="font-mono text-label-sm text-primary-text">
                      {new Date(f.festival_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                    </span>
                  </div>
                  <p className="text-body-md text-on-surface-variant mt-1 line-clamp-2">{f.description}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-5">
            <h2 className="font-title text-title-lg text-on-surface mb-3">Staff &amp; Priests On Duty</h2>
            <div className="flex flex-col gap-2.5">
              {staff.map((s) => (
                <div key={s.id} className="flex items-center justify-between text-body-md">
                  <div>
                    <div className="font-medium text-on-surface">{s.full_name}</div>
                    <div className="text-label-sm text-on-surface-variant capitalize">{s.role.replace('_', ' ')}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-status-confirmed-bg text-status-confirmed text-label-sm">
                    Active
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Recent Transactions */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
          <h2 className="font-title text-title-lg text-on-surface">Recent Trust Ledger Entries</h2>
          <Link to="/admin/finance" className="text-label-md text-primary-text hover:underline">
            Full Ledger
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Mode</th>
                <th className="px-5 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {recentLedger.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3 font-mono text-label-md">
                    {new Date(r.entry_date).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-5 py-3">{r.category}</td>
                  <td className="px-5 py-3 text-on-surface-variant">{r.description}</td>
                  <td className="px-5 py-3">{r.payment_mode}</td>
                  <td
                    className={`px-5 py-3 text-right font-mono font-semibold ${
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
    </div>
  );
}
