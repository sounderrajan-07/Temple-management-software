import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { getKovilNavItems } from '../../lib/kovilNav';
import {
  formatDisplayDate,
  formatInr,
  getTempleDisplayName,
  getTodayIsoLocal,
  toDateOnlyKey,
} from '../../lib/kovilFormat';
import { DEFAULT_TEMPLE_SLUG, buildTempleQuery } from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import KovilAuthDialog from '../../components/kovil/KovilAuthDialog';
import Icon from '../../components/kovil/Icon';
import {
  CardSkeleton,
  ConfirmDialog,
  StatePanel,
  StatusBadge,
  ThemeToggle,
} from '../../components/kovil/Bits';

export default function KovilMyBookingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { lang } = useI18n();
  const toast = useToast();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const templeQuery = buildTempleQuery(slugParam);
  const demoError = searchParams.get('demo') === 'error';

  const [temple, setTemple] = useState(null);
  const [status, setStatus] = useState(user ? 'loading' : 'signed_out');
  const [homeData, setHomeData] = useState(null);
  const [activeTab, setActiveTab] = useState('upcoming'); // 'upcoming' | 'past'
  const [reloadNonce, setReloadNonce] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const [repeatingId, setRepeatingId] = useState(null);
  const [rowError, setRowError] = useState(null); // { bookingId, message, serviceId? }

  useEffect(() => {
    const controller = new AbortController();
    api
      .get(`/temples/by-slug/${encodeURIComponent(slugParam)}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setTemple(res);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [slugParam]);

  const isCrossTempleUser = Boolean(
    user && temple?.id && user.temple_id && Number(user.temple_id) !== Number(temple.id)
  );

  const loadBookings = useCallback(
    async (signal) => {
      if (!user) {
        setHomeData(null);
        setStatus('signed_out');
        return;
      }
      if (demoError) {
        setStatus('error');
        return;
      }
      setStatus('loading');
      try {
        const res = await api.get('/devotee/home', { signal });
        if (signal.aborted) return;
        setHomeData(res);
        setStatus('ready');
      } catch (err) {
        if (signal.aborted || err?.name === 'AbortError') return;
        if (/401|unauth|token|session/i.test(err?.message || '')) {
          setStatus('signed_out');
        } else {
          setStatus('error');
        }
      }
    },
    [user, demoError]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadBookings(controller.signal);
    return () => controller.abort();
  }, [loadBookings, reloadNonce]);

  const todayIso = getTodayIsoLocal();

  const { upcomingBookings, pastBookings } = useMemo(() => {
    const all = Array.isArray(homeData?.bookings) ? homeData.bookings : [];
    const pastStatuses = new Set(['cancelled', 'completed', 'no_show', 'failed', 'refunded']);
    const upcoming = [];
    const past = [];
    for (const bk of all) {
      const dateKey = toDateOnlyKey(bk.booking_date);
      const st = String(bk.status || '').toLowerCase();
      if (pastStatuses.has(st) || (dateKey && dateKey < todayIso)) {
        past.push(bk);
      } else {
        upcoming.push(bk);
      }
    }
    return { upcomingBookings: upcoming, pastBookings: past };
  }, [homeData?.bookings, todayIso]);

  const visibleBookings = activeTab === 'upcoming' ? upcomingBookings : pastBookings;

  function canSelfCancel(bk) {
    const st = String(bk?.status || '').toLowerCase();
    const dateKey = toDateOnlyKey(bk?.booking_date);
    return (st === 'pending' || st === 'waitlist') && (!dateKey || dateKey >= todayIso);
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setCancelError('');
    try {
      const payload = cancelReason.trim() ? { reason: cancelReason.trim().slice(0, 240) } : {};
      const res = await api.post(`/devotee/bookings/${cancelTarget.id}/cancel`, payload);
      const updated = res?.booking;
      setHomeData((prev) => {
        if (!prev || !Array.isArray(prev.bookings)) return prev;
        return {
          ...prev,
          bookings: prev.bookings.map((b) =>
            b.id === cancelTarget.id ? { ...b, ...(updated || {}), status: 'cancelled' } : b
          ),
        };
      });
      toast.push(
        res?.slotReleased ? tk('bookings.cancel_success_released') : tk('bookings.cancel_success'),
        { tone: 'success' }
      );
      setCancelTarget(null);
      setCancelReason('');
      setActiveTab('past');
    } catch (err) {
      const msg = err?.message || '';
      if (/counter|refund|confirmed|ledger|paid/i.test(msg)) {
        setCancelError(tk('bookings.cancel_counter_err'));
        setRowError({ bookingId: cancelTarget.id, message: tk('bookings.cancel_counter_err') });
      } else {
        setCancelError(msg || tk('bookings.error_body'));
      }
    } finally {
      setCancelling(false);
    }
  }

  async function handleRepeatBooking(bk) {
    setRepeatingId(bk.id);
    setRowError(null);
    try {
      const res = await api.post(`/devotee/repeat-booking/${bk.id}`, {});
      const created = res?.booking;
      if (created?.booking_code) {
        toast.push(tk('bookings.repeat_success'), { tone: 'success' });
        navigate(`/booking/${encodeURIComponent(created.booking_code)}${templeQuery}`, {
          state: { booking: created },
        });
        return;
      }
      setReloadNonce((n) => n + 1);
    } catch (err) {
      const msg = err?.message || '';
      if (/capacity|slot.*full/i.test(msg)) {
        setRowError({
          bookingId: bk.id,
          message: tk('bookings.repeat_slot_full'),
          serviceId: bk.service_id,
        });
      } else {
        setRowError({
          bookingId: bk.id,
          message: msg || tk('bookings.error_body'),
        });
      }
    } finally {
      setRepeatingId(null);
    }
  }

  function handleTabKeyDown(e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab((prev) => (prev === 'upcoming' ? 'past' : 'upcoming'));
    }
  }

  const navItems = useMemo(() => getKovilNavItems(templeSlug), [templeSlug]);
  const templeName = getTempleDisplayName(temple, lang);
  const queueToken = homeData?.remoteQueueEnabled ? homeData?.queueToken : null;

  return (
    <KovilLayout
      temple={temple}
      slug={templeSlug}
      navItems={navItems}
      bookSevaTo={`/sevas${templeQuery}`}
      headerExtra={<ThemeToggle compact className="home-header-theme-toggle" />}
    >
      <div className="page-shell">
        <div className="app-page-head">
          <div>
            <h1 className="app-page-title">{tk('bookings.title')}</h1>
            <p className="app-page-lead">{tk('bookings.lead')}</p>
          </div>
        </div>

        {isCrossTempleUser && (
          <div
            className="inline-notice inline-notice-warning"
            style={{ marginBottom: 18, flexWrap: 'wrap', justifyContent: 'space-between' }}
            role="status"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: '1 1 240px' }}>
              <Icon name="alert" size={18} />
              <span>{tk('bookings.cross_temple_notice')}</span>
            </span>
            {searchParams.has('temple') && (
              <button
                type="button"
                className="btn btn-secondary btn-sm btn-pill"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('temple');
                  setSearchParams(next, { replace: true });
                }}
              >
                {tk('bookings.switch_temple')}
              </button>
            )}
          </div>
        )}

        {status === 'signed_out' && (
          <StatePanel
            variant="empty"
            icon="ticket"
            title={tk('bookings.signed_out_title')}
            body={tk('bookings.signed_out_body')}
            actionLabel={tk('common.sign_in')}
            onAction={() => setAuthOpen(true)}
          />
        )}

        {status === 'loading' && (
          <div className="account-grid" aria-busy="true" aria-label={tk('state.loading_title')}>
            <div className="account-stack">
              <CardSkeleton rows={4} />
              <CardSkeleton rows={4} />
            </div>
            <CardSkeleton rows={3} />
          </div>
        )}

        {status === 'error' && (
          <StatePanel
            variant="error"
            icon="alert"
            title={tk('bookings.error_title')}
            body={tk('bookings.error_body')}
            actionLabel={tk('common.retry')}
            onAction={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {status === 'ready' && (
          <div className="account-grid">
            <div>
              <div
                className="account-tabs"
                role="tablist"
                aria-label={tk('bookings.tabs_label')}
                onKeyDown={handleTabKeyDown}
              >
                <button
                  id="tab-upcoming"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'upcoming'}
                  aria-controls="panel-bookings"
                  className="account-tab"
                  onClick={() => setActiveTab('upcoming')}
                >
                  <span>{tk('bookings.tab_upcoming')}</span>
                  <span className="account-tab-count">{upcomingBookings.length}</span>
                </button>
                <button
                  id="tab-past"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'past'}
                  aria-controls="panel-bookings"
                  className="account-tab"
                  onClick={() => setActiveTab('past')}
                >
                  <span>{tk('bookings.tab_past')}</span>
                  <span className="account-tab-count">{pastBookings.length}</span>
                </button>
              </div>

              <div
                id="panel-bookings"
                role="tabpanel"
                aria-labelledby={activeTab === 'upcoming' ? 'tab-upcoming' : 'tab-past'}
                className="account-stack"
              >
                {visibleBookings.length === 0 ? (
                  <StatePanel
                    variant="empty"
                    icon="ticket"
                    title={
                      activeTab === 'upcoming'
                        ? tk('bookings.empty_upcoming_title')
                        : tk('bookings.empty_past_title')
                    }
                    body={
                      activeTab === 'upcoming'
                        ? tk('bookings.empty_upcoming_body')
                        : tk('bookings.empty_past_body')
                    }
                    actionLabel={activeTab === 'upcoming' ? tk('bookings.browse_sevas') : undefined}
                    actionTo={activeTab === 'upcoming' ? `/sevas${templeQuery}` : undefined}
                  />
                ) : (
                  visibleBookings.map((bk) => {
                    const st = String(bk.status || '').toLowerCase();
                    const allowCancel = canSelfCancel(bk);
                    const isConfirmedUpcoming = activeTab === 'upcoming' && st === 'confirmed';
                    const hasRowError = rowError && rowError.bookingId === bk.id;

                    return (
                      <article key={bk.id} className="temple-card account-record-card">
                        <div className="account-record-top">
                          <div style={{ minWidth: 0 }}>
                            <h2 className="account-record-title">{bk.service_name}</h2>
                            <p className="account-record-code">{bk.booking_code}</p>
                          </div>
                          <StatusBadge status={bk.status} />
                        </div>

                        <div className="account-record-meta">
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_date')}</div>
                            <div className="account-meta-val">{formatDisplayDate(bk.booking_date, lang)}</div>
                          </div>
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_slot')}</div>
                            <div className="account-meta-val">{bk.time_slot || '—'}</div>
                          </div>
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_qty')}</div>
                            <div className="account-meta-val">{bk.quantity || 1}</div>
                          </div>
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_amount')}</div>
                            <div className="account-meta-val">{formatInr(bk.amount)}</div>
                          </div>
                        </div>

                        {isConfirmedUpcoming && (
                          <p className="inline-notice" style={{ margin: 0, fontSize: '0.86rem' }}>
                            <Icon name="info" size={16} />
                            <span>{tk('bookings.counter_cancel_note')}</span>
                          </p>
                        )}

                        {hasRowError && (
                          <div className="inline-error" role="alert" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: '1 1 200px' }}>
                              <Icon name="alert" size={18} />
                              <span>{rowError.message}</span>
                            </span>
                            {rowError.serviceId && (
                              <Link
                                to={`/book/${rowError.serviceId}${templeQuery}`}
                                className="btn btn-secondary btn-sm btn-pill"
                              >
                                {tk('bookings.choose_slot_link')}
                              </Link>
                            )}
                          </div>
                        )}

                        <div className="account-record-actions">
                          <Link
                            to={`/booking/${encodeURIComponent(bk.booking_code)}${templeQuery}`}
                            className="btn btn-primary btn-sm btn-pill"
                          >
                            <Icon name="ticket" size={16} />
                            <span>{tk('bookings.view_ticket')}</span>
                          </Link>

                          <button
                            type="button"
                            className="btn btn-secondary btn-sm btn-pill"
                            disabled={repeatingId === bk.id}
                            onClick={() => handleRepeatBooking(bk)}
                          >
                            <Icon name="refresh" size={16} />
                            <span>
                              {repeatingId === bk.id ? tk('bookings.repeating') : tk('bookings.repeat_btn')}
                            </span>
                          </button>

                          {allowCancel && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm btn-pill"
                              onClick={() => {
                                setCancelTarget(bk);
                                setCancelReason('');
                                setCancelError('');
                                setRowError(null);
                              }}
                            >
                              <Icon name="x" size={16} />
                              <span>{tk('bookings.cancel_btn')}</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>

            <aside className="account-stack">
              <section className="temple-card" aria-labelledby="recent-donations-heading">
                <h2 id="recent-donations-heading" className="account-section-title" style={{ fontSize: '1.15rem' }}>
                  {tk('bookings.recent_donations_title')}
                </h2>
                <div className="account-summary-stat">{formatInr(homeData?.totalDonated || 0)}</div>
                <p className="field-hint" style={{ margin: '0 0 14px' }}>
                  {tk('bookings.recent_donations_note')}
                </p>
                <Link to={`/donate${templeQuery}#history`} className="btn btn-secondary btn-pill">
                  <Icon name="heart" size={16} />
                  <span>{tk('bookings.view_donations')}</span>
                </Link>
              </section>

              {queueToken && (
                <section className="temple-card" aria-labelledby="queue-token-heading">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <h2 id="queue-token-heading" className="account-section-title" style={{ fontSize: '1.15rem' }}>
                      {tk('bookings.queue_title')}
                    </h2>
                    <StatusBadge
                      status={queueToken.status === 'called' ? 'confirmed' : 'pending'}
                      label={
                        queueToken.status === 'called'
                          ? tk('bookings.queue_called')
                          : tk('bookings.queue_waiting')
                      }
                    />
                  </div>
                  <div className="account-queue-token" style={{ marginTop: 8 }}>{queueToken.token_code}</div>
                  <p className="field-hint tabular-nums" style={{ margin: '6px 0 0' }}>
                    {tk('bookings.queue_position')}: #{queueToken.position_number} · {tk('bookings.queue_wait')}: ~{queueToken.estimated_wait_mins} {tk('bookings.mins')}
                  </p>
                </section>
              )}
            </aside>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={tk('bookings.cancel_dialog_title')}
        body={
          cancelTarget
            ? `${cancelTarget.service_name} (${cancelTarget.booking_code}) — ${tk('bookings.cancel_dialog_body')}`
            : tk('bookings.cancel_dialog_body')
        }
        cancelLabel={tk('bookings.cancel_keep')}
        confirmLabel={tk('bookings.cancel_confirm')}
        tone="danger"
        icon="alert"
        loading={cancelling}
        onCancel={() => {
          if (!cancelling) {
            setCancelTarget(null);
            setCancelReason('');
            setCancelError('');
          }
        }}
        onConfirm={handleConfirmCancel}
      >
        <div>
          <label htmlFor="cancel-booking-reason" className="field-label">
            <span>{tk('bookings.cancel_reason_label')}</span>
          </label>
          <textarea
            id="cancel-booking-reason"
            rows={2}
            maxLength={240}
            className="field-input"
            placeholder={tk('bookings.cancel_reason_placeholder')}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
        {cancelError && (
          <div className="inline-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{cancelError}</span>
          </div>
        )}
      </ConfirmDialog>

      <KovilAuthDialog
        open={authOpen}
        templeId={temple?.id}
        templeSlug={slugParam}
        templeName={templeName}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => setReloadNonce((n) => n + 1)}
      />
    </KovilLayout>
  );
}
