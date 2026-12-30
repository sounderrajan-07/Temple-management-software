import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';

export default function SuperAdminOverviewPage() {
  const { user } = useAuth();
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState(null);
  const [radar, setRadar] = useState(null);
  const [loadError, setLoadError] = useState('');

  function load() {
    setLoadError('');
    api.get(`/super/dashboard?from=${from}&to=${to}`).then(setData).catch((err) => setLoadError(err.message || 'Failed to load Platform Action Centre'));
    api.get('/super/command-radar').then(setRadar).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  if (loadError && !data) {
    return (
      <div className="p-6 rounded-md bg-status-cancelled-bg border border-status-cancelled/30 text-status-cancelled flex items-center justify-between gap-4">
        <span>{loadError}</span>
        <button onClick={load} className="px-3 py-1.5 rounded-DEFAULT border border-current text-label-md">Retry</button>
      </div>
    );
  }

  if (!data) return <div className="p-8 text-text-secondary">Loading Platform Action Centre…</div>;

  const { kpis, definitions, computed_at, actionQueue, charts, health } = data;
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-label-sm font-label text-primary-text uppercase tracking-wider">Global Trust Network</span>
            {computed_at && (
              <span className="text-label-sm text-text-secondary tabular-nums">
                Updated {new Date(computed_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          <h1 className="font-display text-headline-lg text-on-surface mt-0.5">
            Namaste, {user?.full_name || 'Platform Admin'} — Action Centre
          </h1>
          <p className="text-body-md text-on-surface-variant">
            Real-time platform health, SLA alerts, subscription lifecycle &amp; revenue analytics
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Report start date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md tabular-nums" />
          <input type="date" aria-label="Report end date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md tabular-nums" />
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

        <Link to="/super/revenue" title={definitions.mrr} className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm hover:border-primary transition">
          <div className="text-label-md text-on-surface-variant flex items-center gap-1">
            <span>MRR &amp; Collections (This Month)</span>
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant" aria-hidden="true" title={definitions.mrr}>info</span>
          </div>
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
                  <span className="w-24 tabular-nums text-on-surface-variant">{String(r.day).slice(0, 10)}</span>
                  <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                    <div className="bg-primary h-full rounded-full" style={{ width: `${Math.max((r.count / maxReg) * 100, 6)}%` }} />
                  </div>
                  <span className="w-8 text-right tabular-nums">{r.count}</span>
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
                  <span className="w-20 tabular-nums text-on-surface-variant">{c.month}</span>
                  <div className="flex-1 bg-surface-container rounded-full h-3 overflow-hidden">
                    <div className="bg-secondary h-full rounded-full" style={{ width: `${Math.max((c.total / maxColl) * 100, 6)}%` }} />
                  </div>
                  <span className="w-24 text-right tabular-nums">{formatINR(c.total)}</span>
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
                <span className="w-8 text-right tabular-nums">{p.count}</span>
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
                <span className="w-8 text-right tabular-nums">{c.count}</span>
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
                <Link to={`/super/temples/${t.id}`} className="min-h-[44px] inline-flex items-center text-primary-text hover:underline">{t.name}</Link>
                <span className="tabular-nums text-label-sm">{t.bookings_count} bookings</span>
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
                <Link to={`/super/temples/${t.id}`} className="min-h-[44px] inline-flex items-center text-primary-text hover:underline">{t.name}</Link>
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
                <Link to={`/super/temples/${t.id}?tab=customization`} className="min-h-[44px] inline-flex items-center text-primary-text hover:underline">{t.name}</Link>
                <span className="px-2 py-0.5 rounded bg-status-pending-bg text-status-pending tabular-nums text-label-sm">
                  {t.maxPct}% ({t.devotees})
                </span>
              </div>
            ))}
            {health.nearingCapTemples.length === 0 && <div className="text-on-surface-variant">No temples ≥80% cap.</div>}
          </div>
        </div>
      </section>

      {/* Phase 8: Temple Health Radar, Onboarding Concierge, Dunning & Safety Centre */}
      {radar && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Temple Health Radar */}
          <div className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
            <h3 className="font-title text-title-lg mb-3">Temple Health Radar (Active / Dormant / At-Risk)</h3>
            <div className="divide-y divide-outline-variant">
              {radar.healthRadar.map((t) => (
                <div key={t.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link to={`/super/temples/${t.id}`} className="min-h-[44px] inline-flex items-center font-medium text-primary-text hover:underline">{t.name}</Link>
                    <div className="text-label-sm text-on-surface-variant">{t.city} • {t.plan_name} • {t.reason}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-label-sm">Usage {t.usagePct}%</span>
                    {t.upsellFlag && <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm">Upsell</span>}
                    <span className={`px-2 py-0.5 rounded-full text-label-sm font-semibold uppercase ${
                      t.healthStatus === 'active' ? 'bg-status-confirmed-bg text-status-confirmed' :
                      t.healthStatus === 'at_risk' ? 'bg-status-cancelled-bg text-status-cancelled' :
                      'bg-status-pending-bg text-status-pending'
                    }`}>
                      {t.healthStatus.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Safety Centre + Dunning + Onboarding */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-title text-title-lg">Safety Centre &amp; Impersonation Audit</h3>
                <Link to="/super/audit" className="min-h-[44px] inline-flex items-center text-label-sm text-primary-text hover:underline">Full Audit →</Link>
              </div>
              <div className="grid grid-cols-2 gap-2 text-label-sm mb-3">
                <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                  <div className="text-on-surface-variant">Platform 2FA</div>
                  <div className="tabular-nums font-bold text-title-md">
                    {radar.safetyCentre.twoFaStats.with_2fa} / {radar.safetyCentre.twoFaStats.total}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                  <div className="text-on-surface-variant">Secrets Encrypted</div>
                  <div className="tabular-nums font-bold text-title-md">
                    {Object.values(radar.safetyCentre.secretsStatus).filter(Boolean).length} / 4
                  </div>
                </div>
              </div>
              <div className="text-label-sm font-semibold text-on-surface-variant mb-1">
                Recent Impersonations ({radar.safetyCentre.recentImpersonations.length})
              </div>
              {radar.safetyCentre.recentImpersonations.length === 0 ? (
                <div className="text-label-sm text-on-surface-variant p-3 rounded-DEFAULT border border-dashed border-outline-variant bg-surface-container-low/50">No impersonation sessions in this period. Support-grant sessions will be listed here when started.</div>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                  {radar.safetyCentre.recentImpersonations.slice(0, 4).map((imp) => (
                    <div key={imp.id} className="p-2 rounded bg-surface-container-low text-label-sm">
                      <strong>{imp.actor_email}</strong> → {imp.action} ({imp.new_value?.reason || 'Support'})
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
              <h3 className="font-title text-title-lg mb-2">Dunning Queue ({radar.dunningQueue.length})</h3>
              {radar.dunningQueue.length === 0 ? (
                <div className="text-label-sm text-status-confirmed">No failed or grace subscriptions.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {radar.dunningQueue.map((d) => (
                    <div key={d.id} className="p-2 rounded bg-status-cancelled-bg/30 text-label-sm flex justify-between">
                      <span>{d.temple_name} ({d.plan_name})</span>
                      <span className="tabular-nums uppercase">{d.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
              <h3 className="font-title text-title-lg mb-2">Onboarding Concierge ({radar.onboardingChecklist.length})</h3>
              {radar.onboardingChecklist.map((o) => (
                <div key={o.id} className="py-1.5 border-b border-outline-variant last:border-0 text-label-sm flex justify-between">
                  <Link to={`/super/temples/${o.id}`} className="min-h-[44px] inline-flex items-center font-medium text-primary-text hover:underline">{o.name}</Link>
                  <span className="inline-flex items-center gap-3 text-text-secondary">
                    <span className={`inline-flex items-center gap-1 ${o.steps.trustDeed ? 'text-status-confirmed' : 'text-status-pending'}`}>
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">{o.steps.trustDeed ? 'check_circle' : 'schedule'}</span>
                      Docs
                    </span>
                    <span className={`inline-flex items-center gap-1 ${o.steps.planAssigned ? 'text-status-confirmed' : 'text-status-pending'}`}>
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">{o.steps.planAssigned ? 'check_circle' : 'schedule'}</span>
                      Plan
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
