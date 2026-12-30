import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { AnimatedNumber, Button, EmptyState, KpiCard, StatusBadge } from '../../components/ui';

export default function AccountantHomePage() {
  const { lang } = useI18n();
  const toast = useToast();
  const [home, setHome] = useState(null);
  const [inbox, setInbox] = useState({ unmatched: [], matched: [] });
  const [pack, setPack] = useState(null);
  const [locks, setLocks] = useState([]);
  const [lockMonth, setLockMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [schedEmail, setSchedEmail] = useState('');

  function load() {
    api.get('/finance/accountant-home').then(setHome).catch(() => {});
    api.get('/finance/reconciliation-inbox').then(setInbox).catch(() => {});
    api.get(`/finance/trustee-pack?month=${lockMonth}`).then((res) => {
      setPack(res);
      if (res?.schedule?.email) setSchedEmail(res.schedule.email);
    }).catch(() => {});
    api.get('/finance/period-locks').then(setLocks).catch(() => {});
  }

  useEffect(() => {
    load();
  }, [lockMonth]);

  async function runAutoReconcile() {
    try {
      const res = await api.post('/finance/settlements/auto-reconcile', {});
      toast.push(`Auto-reconciled ${res.matchedCount} of ${res.totalChecked} settlements`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Auto-reconcile failed', { tone: 'error' });
    }
  }

  async function matchSettlement(settlementId, ledgerId) {
    try {
      await api.post(`/finance/settlements/${settlementId}/match`, { ledger_id: ledgerId });
      toast.push('Settlement matched to Trust Ledger', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Match failed', { tone: 'error' });
    }
  }

  async function approveEntry(id) {
    try {
      await api.post(`/finance/ledger/${id}/approve`, {});
      toast.push('Ledger entry approved & reconciled', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Approval failed', { tone: 'error' });
    }
  }

  async function lockPeriod() {
    try {
      await api.post('/finance/period-locks', { period_month: lockMonth });
      toast.push(`Period ${lockMonth} locked`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Lock failed', { tone: 'error' });
    }
  }

  async function scheduleTrusteePack(e) {
    e.preventDefault();
    try {
      await api.post('/finance/trustee-pack/schedule', { enabled: true, email: schedEmail, frequency: 'monthly' });
      toast.push('Trustee Pack email schedule saved', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Schedule failed', { tone: 'error' });
    }
  }

  function exportTrusteePackCsv() {
    if (!pack) return;
    const rows = [
      'Section,Metric,Value',
      `Monthly Summary,Income,${pack.monthlySummary.income}`,
      `Monthly Summary,Expense,${pack.monthlySummary.expense}`,
      `Monthly Summary,Net Surplus,${pack.monthlySummary.netSurplus}`,
      `80G Donations,Count,${pack.donations80g.count}`,
      `80G Donations,Total,${pack.donations80g.total}`,
      ...(pack.budgetVsActual || []).map((c) => `Category (${c.entry_type}),${c.category},${c.actual}`),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trustee-pack-${pack.month}.csv`;
    a.click();
  }

  if (!home) {
    return <div className="p-8 text-text-secondary">Loading Trust Treasury &amp; Accountant Desk…</div>;
  }

  return (
    <div className="flex flex-col gap-6 animate-page-enter">
      {/* Header & Template Morning Briefing */}
      <section className="rounded-md bg-surface border border-primary/25 p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="font-serif text-subheading-accent text-accent-text">
              {lang === 'ta' ? 'கருவூலம் & கணக்கியல் முகப்பு' : 'Trust Treasury & Accountant Desk'}
            </p>
            <h1 className="font-display text-heading-lg text-ink mt-0.5">
              {lang === 'ta' ? 'காலை கருவூல அறிக்கை' : 'Morning Treasury Briefing'}
            </h1>
            <p className="text-body-md text-muted mt-1.5">
              {lang === 'ta' ? home.briefing.ta : home.briefing.en}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/finance" className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-pill border border-border bg-surface text-ink text-label-md font-label hover:bg-canvas transition-colors">
              Full Trust Ledger
            </Link>
            <Button variant="primary" size="md" icon="auto_fix_high" onClick={runAutoReconcile} className="rounded-pill">
              Auto-Reconcile Exact Matches
            </Button>
          </div>
        </div>
      </section>

      {/* Clean KPI strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-stagger">
        <KpiCard label="Today's Posted Collection" value={<AnimatedNumber value={home.totals.todayTotal} formatter={formatINR} />} icon="today" to="/admin/finance?date=today" />
        <KpiCard label="Total Trust Income" value={<AnimatedNumber value={home.totals.totalIncome} formatter={formatINR} />} icon="trending_up" to="/admin/finance" />
        <KpiCard label="Net Trust Balance" value={<AnimatedNumber value={home.totals.netBalance} formatter={formatINR} />} icon="account_balance" to="/admin/finance" />
        <KpiCard label="Unmatched Settlements" value={home.unmatchedCount} subtext={home.unmatchedCount > 0 ? `Pending: ${formatINR(home.unmatchedTotal)}` : 'All settlements matched'} icon="sync_problem" accent={home.unmatchedCount > 0 ? 'warning' : 'default'} />
      </section>

      {/* Daily Collection Story + Rule-Based Anomaly Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-surface border border-border rounded-md p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-title text-title-lg">Daily Collection Story (Drill-Through)</h2>
            <Link to="/admin/bookings?date=today" className="inline-flex items-center min-h-[44px] sm:min-h-[36px] text-label-sm text-primary-text hover:underline">Drill to Bookings →</Link>
          </div>
          {home.dailyStory.length === 0 ? (
            <EmptyState
              title="No posted income yet today"
              titleTa=""
              description="Counter and online collections will appear here once they are posted to the Trust Ledger."
              icon="receipt_long"
            />
          ) : (
            <div className="flex flex-col gap-2">
              {home.dailyStory.map((s) => (
                <Link key={s.payment_mode} to="/admin/finance" className="min-h-[44px] p-3 rounded-sm bg-canvas border border-border flex items-center justify-between gap-2 hover:border-primary">
                  <div>
                    <div className="font-medium">{s.payment_mode || 'Manual'}</div>
                    <div className="text-label-sm text-muted tabular-nums">{s.count} transactions today</div>
                  </div>
                  <span className="font-bold text-status-confirmed tabular-nums whitespace-nowrap">{formatINR(s.total)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-surface border border-border rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Rule-Based Anomaly Alerts ({home.anomalies.length})</h2>
          {home.anomalies.length === 0 ? (
            <div role="status" className="p-3 rounded bg-status-confirmed-bg/40 text-status-confirmed text-body-md">
              All clear — no cash variances, duplicate postings, or high-value refunds detected.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {home.anomalies.map((a) => (
                <Link key={a.id} to={a.to} className="min-h-[44px] p-3 rounded-sm bg-status-pending-bg/40 border border-status-pending/40 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-label-md text-ink">{a.type}</div>
                    <div className="text-label-sm text-muted">{a.message}</div>
                  </div>
                  <StatusBadge status={a.severity === 'high' ? 'cancelled' : 'pending'} label={a.severity} />
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Reconciliation Inbox + Approval Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-surface border border-border rounded-md p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-title text-title-lg">Reconciliation Inbox ({inbox.unmatched.length} Unmatched)</h2>
            <Button variant="outline" size="sm" onClick={runAutoReconcile}>Exact Auto-Match</Button>
          </div>
          {inbox.unmatched.length === 0 ? (
            <EmptyState
              title="All settlements reconciled"
              titleTa=""
              description={`${inbox.matched.length} gateway settlement(s) matched to the Trust Ledger. New unmatched settlements will appear here.`}
              icon="task_alt"
            />
          ) : (
            <div className="flex flex-col gap-3">
              {inbox.unmatched.map((s) => (
                <div key={s.id} className="p-3.5 rounded-md border border-border bg-canvas flex flex-col gap-2">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div className="font-semibold flex flex-wrap items-center gap-x-1.5">
                      <span className="font-mono">{s.utr_ref}</span>
                      <span aria-hidden="true">•</span>
                      <span className="tabular-nums">{formatINR(s.amount)}</span>
                    </div>
                    <span className="text-label-sm text-muted tabular-nums whitespace-nowrap">{String(s.settlement_date).slice(0, 10)} ({s.mode})</span>
                  </div>
                  {s.suggestions?.length > 0 && (
                    <div className="flex flex-col gap-1.5 pt-2 border-t border-border">
                      <div className="text-label-sm text-primary-text font-semibold">Near-Match Suggestions (Rule-Based):</div>
                      {s.suggestions.map((sug) => (
                        <div key={sug.id} className="flex flex-wrap items-center justify-between gap-2 text-label-sm bg-surface p-2 rounded border border-border">
                          <span className="tabular-nums min-w-0">#{sug.id} {sug.description} • {formatINR(sug.amount)} ({sug.reasons.join(', ')})</span>
                          <Button variant="primary" size="sm" onClick={() => matchSettlement(s.id, sug.id)}>Match</Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-surface border border-border rounded-md p-5 shadow-card flex flex-col gap-4">
          <div>
            <h2 className="font-title text-title-lg mb-2">Approval Queue ({home.approvalQueue.length})</h2>
            {home.approvalQueue.length === 0 ? (
              <EmptyState
                title="No pending approvals"
                titleTa=""
                description="Ledger entries submitted for checker approval will appear here."
                icon="fact_check"
              />
            ) : (
              <div className="flex flex-col gap-2">
                {home.approvalQueue.map((e) => (
                  <div key={e.id} className="min-h-[44px] p-3 rounded bg-canvas border border-border flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium tabular-nums">{e.category} — {formatINR(e.amount)}</div>
                      <div className="text-label-sm text-muted">{e.description}</div>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => approveEntry(e.id)}>Approve</Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-border">
            <h3 className="font-title text-title-md mb-2">Period Lock (Month Close)</h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="month"
                aria-label="Period lock month"
                value={lockMonth}
                onChange={(e) => setLockMonth(e.target.value)}
                className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-sm border border-border bg-surface text-ink tabular-nums"
              />
              <Button variant="outline" size="sm" icon="lock" onClick={lockPeriod}>Lock Period</Button>
            </div>
            {locks.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {locks.map((l) => (
                  <span key={l.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill bg-surface-sandstone border border-border text-label-sm tabular-nums whitespace-nowrap">
                    <span className="material-symbols-outlined text-[13px] text-primary" aria-hidden="true">lock</span>
                    {l.period_month}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* One-Click Trustee Report Pack */}
      {pack && (
        <section className="bg-surface border border-border rounded-md p-5 shadow-card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-title text-title-lg">One-Click Trustee Report Pack ({pack.month})</h2>
              <p className="text-label-sm text-muted">Monthly Statement, 80G Summary, Festival P&amp;L &amp; Budget vs Actual — reconciled to Trust Ledger</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon="download" onClick={exportTrusteePackCsv}>Export Excel/CSV</Button>
              <Button variant="primary" size="sm" icon="print" onClick={() => window.print()}>Print / PDF Pack</Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded bg-canvas border border-border">
              <div className="text-label-sm text-muted">Monthly Income</div>
              <div className="text-title-md font-bold text-status-confirmed tabular-nums">{formatINR(pack.monthlySummary.income)}</div>
            </div>
            <div className="p-3 rounded bg-canvas border border-border">
              <div className="text-label-sm text-muted">Monthly Expense</div>
              <div className="text-title-md font-bold text-status-cancelled tabular-nums">{formatINR(pack.monthlySummary.expense)}</div>
            </div>
            <div className="p-3 rounded bg-canvas border border-border">
              <div className="text-label-sm text-muted">Net Surplus</div>
              <div className="text-title-md font-bold tabular-nums">{formatINR(pack.monthlySummary.netSurplus)}</div>
            </div>
            <div className="p-3 rounded bg-canvas border border-border">
              <div className="text-label-sm text-muted tabular-nums">80G Donations ({pack.donations80g.count})</div>
              <div className="text-title-md font-bold text-primary-text tabular-nums">{formatINR(pack.donations80g.total)}</div>
            </div>
          </div>

          <form onSubmit={scheduleTrusteePack} className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
            <label htmlFor="trustee-email" className="text-label-md font-label">Scheduled Monthly Email:</label>
            <input
              id="trustee-email"
              type="email"
              placeholder="trustee@temple.org"
              value={schedEmail}
              onChange={(e) => setSchedEmail(e.target.value)}
              className="w-full sm:w-64 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-sm border border-border bg-surface text-ink"
              required
            />
            <Button type="submit" variant="outline" size="sm" icon="schedule_send">Save Schedule</Button>
          </form>
        </section>
      )}
    </div>
  );
}
