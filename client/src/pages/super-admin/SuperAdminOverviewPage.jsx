import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';

export default function SuperAdminOverviewPage() {
  const { user } = useAuth();
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState(null);

  function load() {
    api.get(`/super/dashboard?from=${from}&to=${to}`).then(setData).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  if (!data) return <div className="p-8 text-on-surface-variant">Loading Platform Action Centre...</div>;

  const { kpis, definitions, actionQueue, charts, health } = data;
  const maxReg = Math.max(...(charts.registrationsSeries || []).map((r) => r.count), 1);
  const maxColl = Math.max(...(charts.collectionsSeries || []).map((c) => c.total), 1);
  const maxPlan = Math.max(...(charts.planDistribution || []).map((p) => p.count), 1);
  const maxCountry = Math.max(...(charts.countryDistribution || []).map((c) => c.count), 1);

  function exportSummaryCsv() {
    const lines = [
      'Metric,Value,Definition',
      `Total Temples,${kpis.totalTemples},"${definitions.totalTemples}"`,
      `Active Temples,${kpis.activeTemples},"${definitions.activeTemples}"`,
      `Inactive/Suspended Temples,${kpis.inactiveTemples},"${definitions.inactiveTemples}"`,
      `Pending Verifications,${kpis.pendingVerifications},"Oldest waiting: ${kpis.oldestPendingHours}h"`,
      `MRR,${kpis.mrr},"${definitions.mrr}"`,
      `Collections This Month,${kpis.collectionsThisMonth},"${definitions.collectionsThisMonth}"`,
      `Active Subscriptions,${kpis.subscriptionsByStatus.active},""`,
      `Trial Subscriptions,${kpis.subscriptionsByStatus.trial},""`,
      `Grace Subscriptions,${kpis.subscriptionsByStatus.grace},""`,
      `Expired Subscriptions,${kpis.subscriptionsByStatus.expired},""`,
      `Open Tickets,${kpis.openTickets},"SLA Breached: ${kpis.slaBreachedTickets}"`,
      `Churned Subscriptions,${charts.churnCount},""`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `templeos-platform-summary-${from}-to-${to}.csv`;
    a.click();
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header Strip */}
      <section className="relative overflow-hidden rounded-md bg-surface-container-lowest border border-outline-variant px-6 py-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-label-sm font-label text-primary-text uppercase tracking-wider">Global Trust Network</div>
          <h1 className="font-display text-headline-lg text-on-surface mt-0.5">
            Namaste, {user?.full_name || 'Platform Admin'} — Action Centre
          </h1>
          <p className="text-body-md text-on-surface-variant">
            Real-time platform health, SLA alerts, subscription lifecycle &amp; revenue analytics
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md" />
          <button onClick={load} className="px-3 py-1.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
            Apply
          </button>
          <button onClick={exportSummaryCsv} className="px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md">
            Export CSV
          </button>
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md">
            Print / PDF
          </button>
        </div>
      </section>

      {/* KPI Row with Exact Definitions + Drill-Through */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/super/temples" className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm hover:border-primary transition">
          <div className="text-label-md text-on-surface-variant">Temples (Total / Active / Inactive)</div>
          <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">
            {kpis.totalTemples} <span className="text-body-md text-status-confirmed">({kpis.activeTemples} active</span> / <span className="text-body-md text-error">{kpis.inactiveTemples} inactive)</span>
          </div>
          <div className="text-label-sm text-on-surface-variant mt-1">{definitions.totalTemples}</div>
        </Link>

        <Link to="/super/verification" className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm hover:border-primary transition">
          <div className="text-label-md text-on-surface-variant">Pending Verifications</div>
          <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">
            {kpis.pendingVerifications}
            <span className="text-label-md text-status-pending ml-2">
              {kpis.pendingVerifications > 0 ? `(Oldest: ${kpis.oldestPendingHours}h)` : '(None waiting)'}
            </span>
          </div>
          <div className="text-label-sm text-on-surface-variant mt-1">{definitions.pendingVerifications}</div>
        </Link>

        <Link to="/super/revenue" className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm hover:border-primary transition">
          <div className="text-label-md text-on-surface-variant">MRR &amp; Collections (This Month)</div>
          <div className="font-display text-headline-md text-primary-text mt-1 tabular-nums">
            {formatINR(kpis.mrr)} <span className="text-label-md text-on-surface-variant">/ mo</span>
          </div>
          <div className="text-label-sm text-on-surface-variant mt-1">
            Collected: <strong>{formatINR(kpis.collectionsThisMonth)}</strong>
          </div>
        </Link>

        <Link to="/super/tickets" className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm hover:border-primary transition">
          <div className="text-label-md text-on-surface-variant">Open Tickets &amp; Subscriptions</div>
          <div className="font-display text-headline-md text-on-surface mt-1 tabular-nums">
            {kpis.openTickets} open{' '}
            <span className={`text-label-md ${kpis.slaBreachedTickets > 0 ? 'text-error font-semibold' : 'text-status-confirmed'}`}>
              ({kpis.slaBreachedTickets} SLA breached)
            </span>
          </div>
          <div className="text-label-sm text-on-surface-variant mt-1">
            Subs: {kpis.subscriptionsByStatus.active} active • {kpis.subscriptionsByStatus.trial} trial • {kpis.subscriptionsByStatus.grace} grace • {kpis.subscriptionsByStatus.expired} exp
          </div>
        </Link>
      </section>

      {/* Action Required Queue */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
        <h2 className="font-title text-title-lg text-on-surface mb-3">Action Required Queue</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {actionQueue.map((item) => (
            <Link
              key={item.key}
              to={item.link}
              className={`p-3.5 rounded-DEFAULT border transition ${
                item.count > 0 ? 'border-status-pending/40 bg-status-pending-bg/30 hover:border-primary' : 'border-outline-variant bg-surface-container-low'
              }`}
            >
              <div className="font-display text-headline-md tabular-nums">{item.count}</div>
              <div className="text-label-sm text-on-surface-variant mt-1">{item.label}</div>
            </Link>
          ))}
        </div>
      </section>

      {/* Real Data Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Daily Registrations ({from} to {to})</h3>
          {charts.registrationsSeries.length === 0 ? (
            <div className="text-body-md text-on-surface-variant">0 registrations in selected date range.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {charts.registrationsSeries.map((r) => (
                <div key={r.day} className="flex items-center gap-2 text-label-sm">
                  <span className="w-24 font-mono text-on-surface-variant">{String(r.day).slice(0, 10)}</span>
                  <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                    <div className="bg-primary h-full rounded-full" style={{ width: `${Math.max((r.count / maxReg) * 100, 6)}%` }} />
                  </div>
                  <span className="w-8 text-right font-mono">{r.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Monthly Collections &amp; Churn ({charts.churnCount} churned)</h3>
          {charts.collectionsSeries.length === 0 ? (
            <div className="text-body-md text-on-surface-variant">0 paid invoices recorded yet.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {charts.collectionsSeries.map((c) => (
                <div key={c.month} className="flex items-center gap-2 text-label-sm">
                  <span className="w-20 font-mono text-on-surface-variant">{c.month}</span>
                  <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                    <div className="bg-secondary h-full rounded-full" style={{ width: `${Math.max((c.total / maxColl) * 100, 6)}%` }} />
                  </div>
                  <span className="w-24 text-right font-mono">{formatINR(c.total)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Plan Distribution</h3>
          <div className="flex flex-col gap-2">
            {charts.planDistribution.map((p) => (
              <div key={p.plan_name} className="flex items-center gap-2 text-label-sm">
                <span className="w-28 truncate">{p.plan_name}</span>
                <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                  <div className="bg-primary h-full rounded-full" style={{ width: `${Math.max((p.count / maxPlan) * 100, 6)}%` }} />
                </div>
                <span className="w-8 text-right font-mono">{p.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Country-Wise Temples</h3>
          <div className="flex flex-col gap-2">
            {charts.countryDistribution.map((c) => (
              <div key={c.country} className="flex items-center gap-2 text-label-sm">
                <span className="w-28 truncate">{c.country}</span>
                <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                  <div className="bg-tertiary h-full rounded-full" style={{ width: `${Math.max((c.count / maxCountry) * 100, 6)}%` }} />
                </div>
                <span className="w-8 text-right font-mono">{c.count}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Temple Health Lists */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Top Active Temples</h3>
          <div className="divide-y divide-outline-variant text-body-md">
            {health.topActiveTemples.map((t) => (
              <div key={t.id} className="py-2 flex justify-between">
                <Link to={`/super/temples/${t.id}`} className="text-primary-text hover:underline">{t.name}</Link>
                <span className="font-mono text-label-sm">{t.bookings_count} bookings</span>
              </div>
            ))}
            {health.topActiveTemples.length === 0 && <div className="text-on-surface-variant">No data yet.</div>}
          </div>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Dormant Temples (30+ days)</h3>
          <div className="divide-y divide-outline-variant text-body-md">
            {health.dormantTemples.map((t) => (
              <div key={t.id} className="py-2 flex justify-between">
                <Link to={`/super/temples/${t.id}`} className="text-primary-text hover:underline">{t.name}</Link>
                <span className="text-label-sm text-on-surface-variant">{t.city}</span>
              </div>
            ))}
            {health.dormantTemples.length === 0 && <div className="text-on-surface-variant">No dormant temples.</div>}
          </div>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h3 className="font-title text-title-lg mb-3">Nearing Quota Cap (Upsell)</h3>
          <div className="divide-y divide-outline-variant text-body-md">
            {health.nearingCapTemples.map((t) => (
              <div key={t.id} className="py-2 flex justify-between">
                <Link to={`/super/temples/${t.id}?tab=customization`} className="text-primary-text hover:underline">{t.name}</Link>
                <span className="px-2 py-0.5 rounded bg-status-pending-bg text-status-pending font-mono text-label-sm">
                  {t.maxPct}% ({t.devotees})
                </span>
              </div>
            ))}
            {health.nearingCapTemples.length === 0 && <div className="text-on-surface-variant">No temples ≥80% cap.</div>}
          </div>
        </div>
      </section>
    </div>
  );
}
