import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function RevenuePage() {
  const [data, setData] = useState(null);
  const [drill, setDrill] = useState('mrr');

  useEffect(() => {
    api.get('/super/revenue').then(setData).catch(() => {});
  }, []);

  if (!data) return <div className="p-8 text-on-surface-variant">Loading revenue analytics...</div>;

  const { definitions, kpis, mrrCalculation, collectionsThisMonthList, renewalsDueList, churnedList, planWise, countryWise, dailyCollections } = data;
  const maxDaily = Math.max(...dailyCollections.map((d) => d.amount), 1);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Platform Revenue &amp; MRR Reports</h1>
        <p className="text-body-md text-on-surface-variant">
          Computed strictly from PostgreSQL active subscriptions &amp; paid invoices — click any metric to drill down
        </p>
      </div>

      {/* KPI Row with Exact Definitions */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { id: 'mrr', label: 'MRR', val: formatINR(kpis.mrr), def: definitions.mrr },
          { id: 'mrr', label: 'ARR', val: formatINR(kpis.arr), def: definitions.arr },
          { id: 'collections', label: 'Collections (This Month)', val: formatINR(kpis.collectionsThisMonth), def: definitions.collectionsThisMonth },
          { id: 'renewals', label: 'Renewals Due (30d)', val: kpis.renewalsDueCount, def: definitions.renewalsDue },
          { id: 'churned', label: 'Churned Temples', val: kpis.churnedCount, def: definitions.churned },
        ].map((k) => (
          <button
            key={k.label}
            onClick={() => setDrill(k.id)}
            className={`text-left bg-surface-container-lowest border rounded-md p-4 shadow-sm transition ${
              drill === k.id ? 'border-primary ring-2 ring-primary/20' : 'border-outline-variant hover:border-primary/50'
            }`}
          >
            <div className="text-label-md text-on-surface-variant">{k.label}</div>
            <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">{k.val}</div>
            <div className="text-label-sm text-on-surface-variant mt-1.5">{k.def}</div>
          </button>
        ))}
      </section>

      {/* Drill-down Panel */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
          <h2 className="font-title text-title-lg">
            {drill === 'mrr' && `MRR Calculation Breakdown (Total: ${formatINR(kpis.mrr)})`}
            {drill === 'collections' && `Collections This Month (${collectionsThisMonthList.length} invoices)`}
            {drill === 'renewals' && `Renewals Due Within 30 Days (${renewalsDueList.length})`}
            {drill === 'churned' && `Churned / Suspended Subscriptions (${churnedList.length})`}
          </h2>
        </div>

        <div className="overflow-x-auto">
          {drill === 'mrr' && (
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Temple</th>
                  <th className="px-5 py-3">Plan</th>
                  <th className="px-5 py-3">Billing Cycle</th>
                  <th className="px-5 py-3 text-right">Billed Amount</th>
                  <th className="px-5 py-3 text-right">Monthly Equivalent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {mrrCalculation.map((r) => (
                  <tr key={r.subscription_id}>
                    <td className="px-5 py-3 font-medium">{r.temple_name}</td>
                    <td className="px-5 py-3">{r.plan_name}</td>
                    <td className="px-5 py-3 capitalize">{r.billing_cycle}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatINR(r.raw_amount)}</td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-primary-text">{formatINR(r.monthly_equivalent)}</td>
                  </tr>
                ))}
                {mrrCalculation.length === 0 && (
                  <tr><td colSpan="5" className="px-5 py-6 text-center text-on-surface-variant">No active non-pilot subscriptions contributing to MRR yet.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {drill === 'collections' && (
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Invoice #</th>
                  <th className="px-5 py-3">Temple</th>
                  <th className="px-5 py-3">Mode</th>
                  <th className="px-5 py-3 text-right">Net Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {collectionsThisMonthList.map((i) => (
                  <tr key={i.id}>
                    <td className="px-5 py-3 font-mono">{i.invoice_no}</td>
                    <td className="px-5 py-3">{i.temple_name}</td>
                    <td className="px-5 py-3">{i.payment_mode || '—'}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatINR(Number(i.amount) - Number(i.refund_amount || 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {drill === 'renewals' && (
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Temple</th>
                  <th className="px-5 py-3">Plan</th>
                  <th className="px-5 py-3">End Date</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {renewalsDueList.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">{r.temple_name}</td>
                    <td className="px-5 py-3">{r.plan_name}</td>
                    <td className="px-5 py-3 tabular-nums">{new Date(r.end_date).toLocaleDateString('en-IN')}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatINR(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {drill === 'churned' && (
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Temple</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {churnedList.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-3">{c.temple_name}</td>
                    <td className="px-5 py-3 capitalize">{c.status}</td>
                    <td className="px-5 py-3 text-on-surface-variant">{c.cancel_reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Daily Collections Chart + Plan & Country Breakups */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Daily Collections</h3>
          {dailyCollections.length === 0 ? (
            <div className="p-4 rounded-DEFAULT border border-dashed border-outline-variant bg-surface-container-low/50 text-body-md text-on-surface-variant">No paid invoices in this period. Collections will appear once a payment is recorded.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {dailyCollections.map((d) => (
                <div key={d.date} className="flex items-center gap-2 text-label-sm">
                  <span className="w-20 tabular-nums text-on-surface-variant">{d.date.slice(5)}</span>
                  <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                    <div className="bg-primary h-full rounded-full" style={{ width: `${Math.max((d.amount / maxDaily) * 100, 4)}%` }} />
                  </div>
                  <span className="w-20 text-right tabular-nums">{formatINR(d.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Plan-Wise Breakup</h3>
          <div className="divide-y divide-outline-variant text-body-md">
            {planWise.map((p) => (
              <div key={p.plan_name} className="py-2 flex justify-between">
                <span>{p.plan_name} ({p.active_subs} active)</span>
                <span className="tabular-nums">MRR {formatINR(p.mrr)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Country-Wise Breakup</h3>
          <div className="divide-y divide-outline-variant text-body-md">
            {countryWise.map((c) => (
              <div key={c.country} className="py-2 flex justify-between">
                <span>{c.country} ({c.invoices} inv)</span>
                <span className="tabular-nums">{formatINR(c.collected)}</span>
              </div>
            ))}
            {countryWise.length === 0 && <div className="py-2 text-on-surface-variant">No collections recorded for this period.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
