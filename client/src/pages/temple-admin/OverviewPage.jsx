import React, { useEffect, useState, useCallback } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { AnimatedNumber, Button, DataTable, FormField, KpiCard, PanchangamCard, SkeletonCard, StatusBadge } from '../../components/ui';

const ACTION_QUEUE_LABELS = {
  pendingPayments: { label: 'Pending Payment Confirmations', icon: 'payments' },
  unassignedPoojas: { label: "Today's Unassigned Poojas", icon: 'person_off' },
  lowInventory: { label: 'Low Inventory Items', icon: 'inventory_2' },
  expiringFestivals: { label: 'Upcoming Festivals (Next 7d)', icon: 'celebration' },
  overdueQueries: { label: 'Unanswered Queries (>4h)', icon: 'schedule_send' },
  failedNotifications: { label: 'Failed Notifications', icon: 'sms_failed' },
};

const AARTI_TIMELINE = [
  { time: '06:00 AM', en: 'Suprabhatham', ta: 'சுப்ரபாதம்' },
  { time: '08:30 AM', en: 'Kalasandhi', ta: 'காலசந்தி' },
  { time: '12:00 PM', en: 'Uchikalam', ta: 'உச்சிகாலம்' },
  { time: '06:30 PM', en: 'Sayarakshai', ta: 'சாயரக்ஷை' },
  { time: '08:45 PM', en: 'Arthajamam', ta: 'அர்த்தஜாமம்' },
];

export default function OverviewPage({ onDarshanUpdated }) {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();

  if (user?.role === 'counter_staff') return <Navigate to="/admin/counter-home" replace />;
  if (user?.role === 'priest') return <Navigate to="/admin/priest-home" replace />;
  if (user?.role === 'accountant') return <Navigate to="/admin/accountant-home" replace />;

  const [data, setData] = useState(null);
  const [extras, setExtras] = useState({ bookingsByHour: [], devoteeGrowth: [], annadhanamToday: { served: 0, planned: 0 }, virtualQueueWaiting: 0 });
  const [panchangam, setPanchangam] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [festivalMode, setFestivalMode] = useState(false);
  const [darshanForm, setDarshanForm] = useState({
    darshan_status: 'Sarva Darshan Open',
    queue_wait_mins: 15,
    advisory_note: '',
  });
  const [posterForm, setPosterForm] = useState({
    title: 'Special Darshan & Annadhanam Open',
    body: 'East Gopuram queue is moving smoothly. Prasadam available at Annadhanam Hall.',
    language: 'en',
  });
  const [publishingDarshan, setPublishingDarshan] = useState(false);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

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
    api.get('/admin/command-extras').then(setExtras).catch(() => {});
    api.get('/panchangam').then(setPanchangam).catch(() => {});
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
      loadOverview();
    } catch (err) {
      toast.push(err.message || 'Failed to update Live Darshan', { tone: 'error' });
    } finally {
      setPublishingDarshan(false);
    }
  }

  async function handleSendPosterBroadcast(e) {
    e.preventDefault();
    setSendingBroadcast(true);
    try {
      const res = await api.post('/communications/announcements', {
        title: posterForm.title,
        body: posterForm.body,
        language: posterForm.language,
        priority: 'festival',
        channel: 'WhatsApp',
      });
      toast.push(`Broadcast sent to ${res.recipientsCount ?? 0} devotees!`, { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Broadcast failed', { tone: 'error' });
    } finally {
      setSendingBroadcast(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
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

  const { kpis, definitions = {}, computed_at, demo_mode_enabled, actionQueue = [], scheduleTimeline = [], upcomingFestivals = [], recentLedger = [] } = data;
  const bookingsDelta = kpis.bookingsDelta ?? 0;
  const urgentItems = actionQueue.filter((a) => a.count > 0);
  const nextFest = upcomingFestivals[0] || null;
  const festDaysLeft = nextFest ? Math.max(0, Math.ceil((new Date(nextFest.festival_date).getTime() - Date.now()) / 86400000)) : null;
  const maxHourCount = Math.max(...(extras.bookingsByHour || []).map((b) => b.bookings), 1);
  const maxGrowthCount = Math.max(...(extras.devoteeGrowth || []).map((g) => g.count), 1);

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
    <div className="flex flex-col gap-6 animate-page-enter">
      {/* Page Header */}
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-headline-lg text-on-surface leading-tight break-words">
              {festivalMode ? 'Festival Command Mode' : t('overview.title')}
            </h1>
            {demo_mode_enabled && (
              <span className="px-2 py-0.5 rounded-full bg-status-pending-bg text-status-pending text-label-sm font-label border border-status-pending/30">
                Seed / Demo Data
              </span>
            )}
            {computed_at && (
              <span className="px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-label-sm font-mono">
                Live Truth • {new Date(computed_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
          <p className="text-body-md text-on-surface-variant mt-1 break-words">{t('overview.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant={festivalMode ? 'secondary' : 'outline'}
            size="md"
            icon="celebration"
            onClick={() => setFestivalMode((v) => !v)}
          >
            {festivalMode ? 'Exit Festival Mode' : 'Festival Command Mode'}
          </Button>
          <Button variant="primary" size="md" icon="point_of_sale" onClick={() => navigate('/admin/counter')}>
            {t('overview.primary_cta')}
          </Button>
        </div>
      </div>

<<<<<<< HEAD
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
=======
      {/* Morning Briefing Card ("What needs me now" in 10s) */}
      <section className="rounded-md border border-tertiary/40 bg-gradient-to-r from-surface-container-lowest to-tertiary-container/30 p-5 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-3xl">
          <div className="text-label-sm uppercase tracking-wider text-primary-text font-semibold">
            {lang === 'ta' ? 'இன்றைய காலை சுருக்கம் (10 வினாடி)' : 'Morning Temple Briefing — What Needs You Now'}
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
          </div>
          <p className="text-body-lg text-on-surface font-medium mt-1">
            {lang === 'ta'
              ? `இன்று ${kpis.todayBookings} முன்பதிவுகள் (${formatINR(kpis.todayIncome)} வசூல்). ${urgentItems.length} உடனடி கவனிக்க வேண்டியவை, வரிசை காத்திருப்பு ${darshanForm.queue_wait_mins} நிமிடம்.`
              : `Today: ${kpis.todayBookings} bookings (${formatINR(kpis.todayIncome)} posted). Queue wait is ~${darshanForm.queue_wait_mins} mins. ${urgentItems.length} action items need attention.`}
          </p>
          {urgentItems.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2.5">
              {urgentItems.map((u) => (
                <Link
                  key={u.key}
                  to={u.to}
                  className="px-2.5 py-1 rounded-full bg-status-pending-bg text-status-pending text-label-sm font-label border border-status-pending/30 hover:border-primary"
                >
                  {(ACTION_QUEUE_LABELS[u.key]?.label || u.key)}: {u.count}
                </Link>
              ))}
            </div>
          )}
        </div>
        {nextFest && (
          <div className="px-4 py-3 rounded-md bg-primary text-on-primary text-center shrink-0">
            <div className="text-[11px] uppercase opacity-85">Next Festival</div>
            <div className="font-display text-title-md">{nextFest.title}</div>
            <div className="font-mono text-title-lg font-bold mt-0.5">{festDaysLeft} Days Left</div>
          </div>
        )}
      </section>

      {/* FESTIVAL COMMAND MODE (Tablet-Ready One-Screen View) */}
      {festivalMode ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-12 grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Queue Wait" value={`${darshanForm.queue_wait_mins} mins`} subtext={darshanForm.darshan_status} icon="groups" />
            <KpiCard label="Virtual Queue Tokens" value={extras.virtualQueueWaiting} subtext="Waiting in remote queue" icon="confirmation_number" />
            <KpiCard label="Annadhanam Plates Today" value={`${extras.annadhanamToday.served} / ${extras.annadhanamToday.planned || 500}`} icon="restaurant" to="/admin/annadhanam" />
            <KpiCard label="Live Collections Today" value={formatINR(kpis.todayIncome)} subtext={`Bookings: ${kpis.todayBookings}`} icon="payments" accent="success" />
          </div>

          <section className="md:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-title text-title-lg">Crowd, Queue &amp; Advisory Control</h2>
              <StatusBadge status="live" />
            </div>
            <form onSubmit={handlePublishDarshan} className="flex flex-col gap-3">
              <select
                value={darshanForm.darshan_status}
                onChange={(e) => setDarshanForm({ ...darshanForm, darshan_status: e.target.value })}
                className="px-3 py-2 rounded border border-outline bg-surface-container-lowest"
              >
                <option value="Sarva Darshan Open">Sarva Darshan Open</option>
                <option value="Festival Crowd">Festival Crowd</option>
                <option value="Aarti / Deeparadhana">Aarti / Deeparadhana</option>
                <option value="Sanctum Closed">Sanctum Closed</option>
              </select>
              <div>
                <label className="text-label-sm text-on-surface-variant">Queue Wait: {darshanForm.queue_wait_mins} mins</label>
                <input
                  type="range"
                  min="0"
                  max="120"
                  step="5"
                  value={darshanForm.queue_wait_mins}
                  onChange={(e) => setDarshanForm({ ...darshanForm, queue_wait_mins: Number(e.target.value) })}
                  className="w-full accent-primary"
                />
              </div>
              <input
                type="text"
                placeholder="Festival Advisory Note..."
                value={darshanForm.advisory_note}
                onChange={(e) => setDarshanForm({ ...darshanForm, advisory_note: e.target.value })}
                className="px-3 py-2 rounded border border-outline"
              />
              <Button type="submit" variant="primary" size="md" icon="publish" disabled={publishingDarshan}>
                {publishingDarshan ? 'Publishing...' : 'Publish Live Advisory'}
              </Button>
            </form>
          </section>

          <section className="md:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-3">
            <h2 className="font-title text-title-lg">Broadcast Poster Generator (Devotee Preview)</h2>
            <form onSubmit={handleSendPosterBroadcast} className="flex flex-col gap-2.5">
              <input
                type="text"
                value={posterForm.title}
                onChange={(e) => setPosterForm({ ...posterForm, title: e.target.value })}
                className="px-3 py-2 rounded border border-outline font-medium"
                required
              />
              <textarea
                rows={2}
                value={posterForm.body}
                onChange={(e) => setPosterForm({ ...posterForm, body: e.target.value })}
                className="px-3 py-2 rounded border border-outline"
                required
              />
              <div className="p-3.5 rounded-md border-2 border-tertiary bg-gradient-to-br from-primary to-primary/90 text-on-primary">
                <div className="text-[10px] uppercase opacity-80">DEVOTEE MOBILE / WHATSAPP PREVIEW</div>
                <div className="font-display text-title-md mt-0.5">{posterForm.title}</div>
                <div className="text-label-sm opacity-90 mt-1">{posterForm.body}</div>
              </div>
              <Button type="submit" variant="secondary" size="md" icon="campaign" disabled={sendingBroadcast}>
                {sendingBroadcast ? 'Sending...' : 'Send Broadcast to Devotees'}
              </Button>
            </form>
          </section>
        </div>
      ) : (
        <>
          {/* 6-Card KPI Row */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 animate-stagger">
            <KpiCard
              label={t('overview.kpi.bookings')}
              value={<AnimatedNumber value={kpis.todayBookings} />}
              delta={`${bookingsDelta >= 0 ? '+' : ''}${bookingsDelta}`}
              deltaLabel={t('overview.vs_yesterday')}
              deltaDirection={bookingsDelta > 0 ? 'up' : bookingsDelta < 0 ? 'down' : 'neutral'}
              icon="event_available"
              info={definitions.todayBookings}
              to="/admin/bookings?date=today"
            />
            <KpiCard
              label="Today's Income"
              value={<AnimatedNumber value={kpis.todayIncome ?? 0} formatter={formatINR} />}
              delta={formatINR(kpis.yesterdayIncome ?? 0)}
              deltaLabel={t('overview.vs_yesterday')}
              deltaDirection="up"
              icon="payments"
              accent="success"
              info={definitions.todayLedgerIncome}
              to="/admin/finance?date=today&type=income"
            />
            <KpiCard
              label="Donations Today"
              value={formatINR(kpis.donationsToday ?? 0)}
              subtext={`Total: ${formatINR(kpis.totalIncome)}`}
              icon="volunteer_activism"
              info={definitions.donationsToday}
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
              info={definitions.netBalance}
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

          {/* Today's Panchangam */}
          {panchangam && <PanchangamCard panchangam={panchangam} compact />}

          {/* Aarti Timeline + Bookings by Hour + Devotee Growth */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
              <h2 className="font-title text-title-lg mb-3">Aarti Timeline</h2>
              <div className="flex flex-col gap-2">
                {AARTI_TIMELINE.map((a) => (
                  <div key={a.time} className="flex items-center justify-between p-2.5 rounded bg-surface-container-low border border-outline-variant text-label-md">
                    <span className="font-mono font-semibold text-primary-text">{a.time}</span>
                    <span className="font-medium">{lang === 'ta' ? a.ta : a.en}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
              <h2 className="font-title text-title-lg mb-3">Bookings by Hour / Slot</h2>
              {extras.bookingsByHour.length === 0 ? (
                <div className="text-body-md text-on-surface-variant">No bookings recorded today yet.</div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {extras.bookingsByHour.map((b) => (
                    <div key={b.slot} className="flex flex-col gap-1">
                      <div className="flex justify-between text-label-sm">
                        <span className="font-mono">{b.slot}</span>
                        <span className="font-semibold">{b.bookings} bookings ({b.devotees} devotees)</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-surface-container overflow-hidden">
                        <div className="h-full bg-secondary rounded-full" style={{ width: `${Math.round((b.bookings / maxHourCount) * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
              <h2 className="font-title text-title-lg mb-3">Devotee Growth (14 Days)</h2>
              {extras.devoteeGrowth.length === 0 ? (
                <div className="text-body-md text-on-surface-variant">Total Registered: {kpis.totalDevotees} devotees</div>
              ) : (
                <div className="flex flex-col gap-2">
                  {extras.devoteeGrowth.slice(-5).map((g) => (
                    <div key={g.day} className="flex items-center gap-2 text-label-sm">
                      <span className="font-mono w-24 shrink-0">{g.day}</span>
                      <div className="flex-1 h-2.5 rounded-full bg-surface-container overflow-hidden">
                        <div className="h-full bg-primary rounded-full" style={{ width: `${Math.round((g.count / maxGrowthCount) * 100)}%` }} />
                      </div>
                      <span className="font-mono font-semibold w-6 text-right">{g.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Action Required Queue */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-title text-title-lg text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-primary">assignment_late</span>
                <span>Action Required Queue</span>
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                      <span className={`material-symbols-outlined text-[18px] shrink-0 ${hasItems ? 'text-status-pending' : 'text-on-surface-variant'}`}>
                        {meta.icon}
                      </span>
                      <span className="text-label-md font-label text-on-surface truncate">{meta.label}</span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full font-mono text-label-sm font-bold shrink-0 ${hasItems ? 'bg-status-pending text-white' : 'bg-surface-container-high text-on-surface-variant'}`}>
                      {item.count}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Schedule Timeline & Live Darshan Control */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
              <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
                <h2 className="font-title text-title-lg text-on-surface">Today &amp; Tomorrow Schedule Timeline</h2>
                <Link to="/admin/bookings" className="text-label-md font-label text-primary hover:underline shrink-0">
                  {t('overview.view_calendar')}
                </Link>
              </div>
              {scheduleTimeline.length === 0 ? (
                <div className="p-8 text-center text-body-md text-on-surface-variant">No poojas scheduled for today or tomorrow.</div>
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

            <div className="lg:col-span-5 flex flex-col gap-6">
              <section id="darshan-control" className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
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
                      <div key={f.id} className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-label text-label-md text-on-surface">{f.title}</span>
                          <span className="font-mono text-label-sm text-on-surface-variant">{new Date(f.festival_date).toLocaleDateString('en-IN')}</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-surface-container overflow-hidden">
                          <div className="h-full bg-secondary rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* Recent Trust Ledger */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
              <h2 className="font-title text-title-lg text-on-surface">{t('overview.recent_ledger')}</h2>
              <Link to="/admin/finance" className="text-label-md font-label text-primary hover:underline">
                {t('overview.full_ledger')}
              </Link>
            </div>
            <DataTable columns={ledgerColumns} rows={recentLedger} pageSize={6} />
          </section>
        </>
      )}
    </div>
  );
}
