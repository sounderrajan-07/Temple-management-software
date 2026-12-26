import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, FormField, KpiCard, StatusBadge } from '../../components/ui';

const ACTION_QUEUE_LABELS = {
  pendingPayments: { label: 'Pending Payment Confirmations', icon: 'payments' },
  unassignedPoojas: { label: "Today's Unassigned Poojas", icon: 'person_off' },
  lowInventory: { label: 'Low Inventory Items', icon: 'inventory_2' },
  expiringFestivals: { label: 'Upcoming Festivals (Next 7d)', icon: 'celebration' },
  overdueQueries: { label: 'Unanswered Queries (>4h)', icon: 'schedule_send' },
  failedNotifications: { label: 'Failed Notifications', icon: 'sms_failed' },
};

export default function OverviewPage({ onDarshanUpdated }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [darshanForm, setDarshanForm] = useState({
    darshan_status: 'Sarva Darshan Open',
    queue_wait_mins: 15,
    advisory_note: '',
  });
  const [publishingDarshan, setPublishingDarshan] = useState(false);

  const loadOverview = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/admin/overview')
      .then((res) => {
        setData(res);
        if (res.darshan) {
          setDarshanForm({
            darshan_status: res.darshan.darshan_status || 'Sarva Darshan Open',
            queue_wait_mins: res.darshan.queue_wait_mins ?? 15,
            advisory_note: res.darshan.advisory_note || '',
          });
        }
      })
      .catch((err) => setError(err.message || 'Failed to load overview'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handlePublishDarshan(e) {
    e.preventDefault();
    setPublishingDarshan(true);
    try {
      const updated = await api.put('/communications/darshan', {
        ...data?.darshan,
        darshan_status: darshanForm.darshan_status,
        queue_wait_mins: Number(darshanForm.queue_wait_mins) || 0,
        advisory_note: darshanForm.advisory_note,
      });
      if (onDarshanUpdated) onDarshanUpdated(updated);
      toast.push('Live Darshan status published to Website & Mobile', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Failed to update Live Darshan', { tone: 'error' });
    } finally {
      setPublishingDarshan(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-on-surface-variant flex flex-col items-center gap-2">
        <span className="material-symbols-outlined text-[28px] animate-spin text-primary">progress_activity</span>
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-6 rounded-md bg-status-cancelled-bg border border-status-cancelled/30 text-status-cancelled flex items-center justify-between gap-4">
        <span>{error}</span>
        <Button variant="outline" size="sm" onClick={loadOverview} icon="refresh">
          {t('common.refresh')}
        </Button>
      </div>
    );
  }

  if (!data) return null;

  const { kpis, actionQueue = [], scheduleTimeline = [], upcomingFestivals = [], recentLedger = [] } = data;
  const bookingsDelta = kpis.bookingsDelta ?? 0;

  const ledgerColumns = [
    {
      key: 'entry_date',
      label: t('common.date'),
      className: 'font-mono whitespace-nowrap',
      render: (r) => new Date(r.entry_date).toLocaleDateString('en-IN'),
    },
    { key: 'category', label: 'Category', className: 'font-medium' },
    { key: 'description', label: 'Description', className: 'text-on-surface-variant' },
    { key: 'payment_mode', label: 'Mode', className: 'whitespace-nowrap' },
    {
      key: 'amount',
      label: t('common.amount'),
      align: 'right',
      className: 'font-mono font-semibold whitespace-nowrap',
      render: (r) => (
        <span className={r.entry_type === 'income' ? 'text-status-confirmed' : 'text-error'}>
          {r.entry_type === 'income' ? '+' : '-'}
          {formatINR(r.amount)}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header: one clear primary action */}
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-headline-lg text-on-surface leading-tight break-words">
            {t('overview.title')}
          </h1>
          <p className="text-body-md text-on-surface-variant mt-1 break-words">{t('overview.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="md" icon="campaign" onClick={() => navigate('/admin/communications')}>
            {t('overview.secondary_cta')}
          </Button>
          <Button variant="primary" size="md" icon="point_of_sale" onClick={() => navigate('/admin/counter')}>
            {t('overview.primary_cta')}
          </Button>
        </div>
      </div>

      {/* 6-Card KPI Row (Every card drills into filtered list) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <KpiCard
          label={t('overview.kpi.bookings')}
          value={kpis.todayBookings}
          delta={`${bookingsDelta >= 0 ? '+' : ''}${bookingsDelta}`}
          deltaLabel={t('overview.vs_yesterday')}
          deltaDirection={bookingsDelta > 0 ? 'up' : bookingsDelta < 0 ? 'down' : 'neutral'}
          icon="event_available"
          to="/admin/bookings?date=today"
        />
        <KpiCard
          label="Today's Income"
          value={formatINR(kpis.todayIncome ?? 0)}
          delta={formatINR(kpis.yesterdayIncome ?? 0)}
          deltaLabel={t('overview.vs_yesterday')}
          deltaDirection="up"
          icon="payments"
          accent="success"
          to="/admin/finance?date=today&type=income"
        />
        <KpiCard
          label="Donations Today"
          value={formatINR(kpis.donationsToday ?? 0)}
          subtext={`Total: ${formatINR(kpis.totalIncome)}`}
          icon="volunteer_activism"
          to="/admin/finance?tab=donations&date=today"
        />
        <KpiCard
          label={t('overview.kpi.devotees')}
          value={kpis.totalDevotees}
          delta={`+${kpis.recentDevotees7d ?? 0}`}
          deltaLabel={t('overview.last_7_days')}
          deltaDirection={(kpis.recentDevotees7d ?? 0) > 0 ? 'up' : 'neutral'}
          icon="diversity_3"
          to="/admin/devotees"
        />
        <KpiCard
          label={t('overview.kpi.balance')}
          value={formatINR(kpis.netBalance)}
          subtext={`Expenses: ${formatINR(kpis.totalExpense)}`}
          icon="account_balance_wallet"
          to="/admin/finance"
        />
        <KpiCard
          label={t('overview.kpi.queries')}
          value={kpis.openMessages}
          delta={kpis.openMessages > 0 ? `${kpis.openMessages} open` : '0 open'}
          deltaDirection={kpis.openMessages > 0 ? 'down' : 'up'}
          icon="forum"
          accent={kpis.openMessages > 0 ? 'primary' : 'default'}
          to="/admin/communications?tab=queries&status=open"
        />
      </section>

      {/* Action Required Queue */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-title text-title-lg text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">assignment_late</span>
            <span>Action Required Queue</span>
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
          {actionQueue.map((item) => {
            const meta = ACTION_QUEUE_LABELS[item.key] || { label: item.key, icon: 'info' };
            const hasItems = item.count > 0;
            return (
              <Link
                key={item.key}
                to={item.to}
                className={`p-3.5 rounded-DEFAULT border flex items-center justify-between gap-3 transition-colors ${
                  hasItems
                    ? 'bg-status-pending-bg/45 border-status-pending/30 hover:bg-status-pending-bg/70'
                    : 'bg-surface-container-low border-outline-variant hover:bg-surface-container'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`material-symbols-outlined text-[18px] shrink-0 ${
                      hasItems ? 'text-status-pending' : 'text-on-surface-variant'
                    }`}
                  >
                    {meta.icon}
                  </span>
                  <span className="text-label-md font-label text-on-surface truncate">{meta.label}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full font-mono text-label-sm font-bold shrink-0 ${
                    hasItems
                      ? 'bg-status-pending text-white'
                      : 'bg-surface-container-high text-on-surface-variant'
                  }`}
                >
                  {item.count}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Today & Tomorrow Schedule Timeline */}
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
            <h2 className="font-title text-title-lg text-on-surface">Today &amp; Tomorrow Schedule Timeline</h2>
            <Link to="/admin/bookings" className="text-label-md font-label text-primary hover:underline shrink-0">
              {t('overview.view_calendar')}
            </Link>
          </div>
          {scheduleTimeline.length === 0 ? (
            <div className="p-8 text-center text-body-md text-on-surface-variant">
              No poojas scheduled for today or tomorrow.
            </div>
          ) : (
            <div className="divide-y divide-outline-variant">
              {scheduleTimeline.map((slot, idx) => {
                const capacity = 10;
                const pct = Math.min(100, Math.round((slot.booked_count / capacity) * 100));
                return (
                  <div key={`${slot.service_name}-${slot.time_slot}-${idx}`} className="px-5 py-3.5 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-label text-label-lg text-on-surface">{slot.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant">
                          {slot.priest_name || 'Unassigned'} • {new Date(slot.booking_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-mono-md text-on-surface">{slot.time_slot}</span>
                        <StatusBadge status="confirmed" label={`${slot.booked_count}/${capacity} slots`} />
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                      <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Darshan Control Card + Upcoming Festivals */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section
            id="darshan-control"
            className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5"
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-title text-title-lg text-on-surface">Live Darshan Control</h2>
              <StatusBadge status="live" />
            </div>
            <form onSubmit={handlePublishDarshan} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Darshan Status">
                  <select
                    value={darshanForm.darshan_status}
                    onChange={(e) => setDarshanForm({ ...darshanForm, darshan_status: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
                  >
                    <option value="Sarva Darshan Open">Sarva Darshan Open</option>
                    <option value="Aarti / Deeparadhana">Aarti / Deeparadhana</option>
                    <option value="Festival Crowd">Festival Crowd</option>
                    <option value="Sanctum Closed">Sanctum Closed</option>
                  </select>
                </FormField>
                <FormField label="Queue Wait (mins)">
                  <input
                    type="number"
                    min="0"
                    value={darshanForm.queue_wait_mins}
                    onChange={(e) => setDarshanForm({ ...darshanForm, queue_wait_mins: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md font-mono"
                  />
                </FormField>
              </div>
              <FormField label="Advisory Note">
                <input
                  type="text"
                  value={darshanForm.advisory_note}
                  onChange={(e) => setDarshanForm({ ...darshanForm, advisory_note: e.target.value })}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
                />
              </FormField>
              <Button type="submit" variant="primary" size="md" icon="publish" disabled={publishingDarshan}>
                {publishingDarshan ? 'Publishing...' : 'Publish to Website & Mobile'}
              </Button>
            </form>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
            <div className="flex items-center justify-between mb-3 gap-2">
              <h2 className="font-title text-title-lg text-on-surface">{t('overview.upcoming_festivals')}</h2>
              <Link to="/admin/festivals" className="text-label-md font-label text-primary hover:underline shrink-0">
                {t('overview.manage')}
              </Link>
            </div>
            <div className="flex flex-col gap-3">
              {upcomingFestivals.map((f) => {
                const budget = Number(f.budget || 0);
                const collected = Number(f.collected || 0);
                const pct = budget > 0 ? Math.min(100, Math.round((collected / budget) * 100)) : 0;
                return (
                  <div key={f.id} className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                    <div className="flex justify-between items-start gap-2">
                      <div className="font-label text-label-lg text-on-surface break-words">{f.title}</div>
                      <span className="font-mono text-label-sm font-semibold text-primary shrink-0">
                        {new Date(f.festival_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                      </span>
                    </div>
                    <div className="mt-2 flex justify-between text-label-sm text-on-surface-variant">
                      <span>Collected: {formatINR(collected)}</span>
                      <span>Budget: {formatINR(budget)}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-surface-container-high mt-1 overflow-hidden">
                      <div className="h-full bg-secondary rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Recent Trust Ledger Entries */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h2 className="font-title text-title-lg text-on-surface">{t('overview.recent_ledger')}</h2>
          <Link to="/admin/finance" className="text-label-md font-label text-primary hover:underline shrink-0">
            {t('overview.full_ledger')}
          </Link>
        </div>
        <DataTable columns={ledgerColumns} rows={recentLedger} emptyMessage={t('common.no_data')} pageSize={6} />
      </section>
    </div>
  );
}
