import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { getKovilNavItems } from '../../lib/kovilNav';
import {
  formatDisplayDate,
  formatInr,
  formatLocation,
  getTempleDisplayName,
} from '../../lib/kovilFormat';
import {
  DEFAULT_TEMPLE_SLUG,
  buildBookingIcs,
  buildTempleQuery,
} from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import KovilAuthDialog from '../../components/kovil/KovilAuthDialog';
import Icon from '../../components/kovil/Icon';
import { CardSkeleton, StatePanel, StatusBadge, ThemeToggle } from '../../components/kovil/Bits';

export default function KovilTicketPage() {
  const { bookingCode } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { user } = useAuth();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const templeQuery = buildTempleQuery(slugParam);

  const stateBooking = useMemo(() => {
    const candidate = location.state?.booking;
    if (!candidate?.booking_code || !bookingCode) return null;
    return String(candidate.booking_code).trim().toUpperCase() === String(bookingCode).trim().toUpperCase()
      ? candidate
      : null;
  }, [location.state, bookingCode]);

  const [temple, setTemple] = useState(null);
  const [status, setStatus] = useState(user ? 'loading' : stateBooking ? 'prelim' : 'auth_required');
  const [booking, setBooking] = useState(stateBooking);
  const [authOpen, setAuthOpen] = useState(false);
  const [copyNote, setCopyNote] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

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

  const loadTicket = useCallback(
    async (signal) => {
      if (!user) {
        if (stateBooking) {
          setBooking(stateBooking);
          setStatus('prelim');
        } else {
          setStatus('auth_required');
        }
        return;
      }

      setStatus(stateBooking ? 'prelim' : 'loading');
      try {
        const res = await api.get(`/devotee/bookings/${encodeURIComponent(String(bookingCode || '').trim())}`, {
          signal,
        });
        if (signal.aborted) return;
        if (!res?.booking) {
          setBooking(null);
          setStatus('not_found');
          return;
        }
        setBooking(res.booking);
        setStatus('ready');
      } catch (err) {
        if (signal.aborted || err?.name === 'AbortError') return;
        const msg = err?.message || '';
        if (/not found|404/i.test(msg)) {
          setBooking(null);
          setStatus('not_found');
        } else if (/401|unauth|token|session/i.test(msg)) {
          setBooking(stateBooking);
          setStatus(stateBooking ? 'prelim' : 'auth_required');
        } else {
          setStatus('error');
        }
      }
    },
    [user, bookingCode, stateBooking]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadTicket(controller.signal);
    return () => controller.abort();
  }, [loadTicket, reloadNonce]);

  async function handleCopyCode() {
    const code = booking?.booking_code || bookingCode || '';
    try {
      await navigator.clipboard.writeText(code);
      setCopyNote(tk('ticket.copied'));
    } catch {
      setCopyNote(tk('ticket.copy_failed'));
    }
    setTimeout(() => setCopyNote(''), 3500);
  }

  function handleDownloadIcs() {
    if (!booking) return;
    const ics = buildBookingIcs(booking);
    if (!ics) return;
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${booking.booking_code || 'seva-booking'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const effectiveTemple = useMemo(() => {
    if (booking?.temple_name) {
      return {
        name: booking.temple_name,
        name_local: booking.temple_name_local,
        slug: booking.temple_slug || slugParam,
        address: booking.temple_address,
        city: booking.temple_city,
        state: booking.temple_state,
        pincode: booking.temple_pincode,
        timings: booking.temple_timings,
        phone: booking.temple_phone,
      };
    }
    return temple;
  }, [booking, temple, slugParam]);

  const effectiveSlug = effectiveTemple?.slug && effectiveTemple.slug !== DEFAULT_TEMPLE_SLUG
    ? effectiveTemple.slug
    : templeSlug;
  const effectiveQuery = buildTempleQuery(effectiveTemple?.slug || slugParam);
  const navItems = useMemo(() => getKovilNavItems(effectiveSlug), [effectiveSlug]);
  const templeName = getTempleDisplayName(effectiveTemple, lang);
  const locationText = formatLocation(effectiveTemple);

  return (
    <KovilLayout
      temple={effectiveTemple}
      slug={effectiveSlug}
      navItems={navItems}
      bookSevaTo={`/sevas${effectiveQuery}`}
      headerExtra={<ThemeToggle compact className="home-header-theme-toggle" />}
    >
      <div className="page-shell">
        <div className="app-page-head no-print">
          <div>
            <h1 className="app-page-title">{tk('ticket.title')}</h1>
            {templeName && <p className="app-page-lead">{templeName}</p>}
          </div>
        </div>

        {status === 'loading' && (
          <CardSkeleton rows={5} />
        )}

        {status === 'auth_required' && (
          <StatePanel
            variant="empty"
            icon="shield"
            title={tk('ticket.auth_required_title')}
            body={tk('ticket.auth_required_body')}
            actionLabel={tk('common.sign_in')}
            onAction={() => setAuthOpen(true)}
          />
        )}

        {status === 'not_found' && (
          <StatePanel
            variant="empty"
            icon="ticket"
            title={tk('ticket.not_found_title')}
            body={tk('ticket.not_found_body')}
            actionLabel={tk('booking.browse_sevas')}
            actionTo={`/sevas${effectiveQuery}`}
          />
        )}

        {status === 'error' && (
          <StatePanel
            variant="error"
            icon="alert"
            title={tk('ticket.error_title')}
            body={tk('ticket.error_body')}
            actionLabel={tk('common.retry')}
            onAction={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {(status === 'ready' || status === 'prelim') && booking && (
          <>
            {status === 'prelim' && !user && (
              <div className="inline-notice inline-notice-warning no-print" style={{ marginBottom: 16, flexWrap: 'wrap', justifyContent: 'space-between' }} role="status">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: '1 1 220px' }}>
                  <Icon name="info" size={18} />
                  <span>{tk('ticket.prelim_notice')}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-pill"
                  onClick={() => setAuthOpen(true)}
                >
                  {tk('common.sign_in')}
                </button>
              </div>
            )}

            <article className="temple-card kovil-ticket kovil-ticket-print ticket-card-wrap">
              <div className="ticket-stub">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <StatusBadge status={booking.status} />
                  {booking.service_category && (
                    <span className="ticket-stub-category">
                      {booking.service_category}
                    </span>
                  )}
                </div>

                <div>
                  <div className="ticket-code-label">{tk('ticket.code_label')}</div>
                  <div className="ticket-code-value">{booking.booking_code}</div>
                  <button
                    type="button"
                    className="btn btn-sm btn-pill ticket-copy-btn no-print"
                    onClick={handleCopyCode}
                  >
                    <Icon name="check" size={16} />
                    <span>{tk('ticket.copy')}</span>
                  </button>
                </div>

                <div className="ticket-stub-meta">
                  <div className="ticket-stub-temple">{templeName}</div>
                  {locationText && <div>{locationText}</div>}
                  {effectiveTemple?.timings && <div style={{ marginTop: 4 }}>{effectiveTemple.timings}</div>}
                </div>
              </div>

              <div className="ticket-details">
                <div>
                  <h2 className="font-display" style={{ fontSize: '1.45rem', margin: 0, color: 'var(--ink)' }}>
                    {booking.service_name}
                  </h2>
                  {booking.service_duration_mins ? (
                    <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Icon name="clock" size={15} />
                      <span>
                        {tk('ticket.duration')}: {booking.service_duration_mins} {tk('home.sevas.mins')}
                      </span>
                    </p>
                  ) : null}
                </div>

                <dl className="ticket-dl">
                  <div>
                    <dt>{tk('ticket.date')}</dt>
                    <dd>{formatDisplayDate(booking.booking_date, lang)}</dd>
                  </div>
                  <div>
                    <dt>{tk('ticket.slot')}</dt>
                    <dd>{booking.time_slot}</dd>
                  </div>
                  <div>
                    <dt>{tk('ticket.quantity')}</dt>
                    <dd>{booking.quantity || 1}</dd>
                  </div>
                  <div>
                    <dt>{tk('ticket.devotee')}</dt>
                    <dd>{booking.devotee_name}</dd>
                  </div>
                  {booking.gotra && (
                    <div>
                      <dt>{tk('ticket.gotra')}</dt>
                      <dd>{booking.gotra}</dd>
                    </div>
                  )}
                  {booking.nakshatra && (
                    <div>
                      <dt>{tk('ticket.nakshatra')}</dt>
                      <dd>{booking.nakshatra}</dd>
                    </div>
                  )}
                  <div>
                    <dt>{tk('ticket.amount')}</dt>
                    <dd>{formatInr(booking.amount)}</dd>
                  </div>
                  {booking.payment_mode && (
                    <div>
                      <dt>{tk('ticket.payment_mode')}</dt>
                      <dd>{booking.payment_mode}</dd>
                    </div>
                  )}
                </dl>

                {booking.sankalpa_notes && (
                  <div style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
                    <strong style={{ color: 'var(--ink)' }}>{tk('ticket.notes')}:</strong> {booking.sankalpa_notes}
                  </div>
                )}

                <div className="inline-notice" role="status">
                  <Icon name="info" size={18} />
                  <span>{tk('ticket.counter_notice')}</span>
                </div>
              </div>
            </article>

            {copyNote && (
              <div className="inline-notice ticket-toast no-print" role="status" aria-live="polite">
                <Icon name="check" size={16} />
                <span>{copyNote}</span>
              </div>
            )}

            <div className="ticket-actions no-print">
              <button type="button" className="btn btn-primary btn-pill" onClick={() => window.print()}>
                <Icon name="printer" size={18} />
                <span>{tk('ticket.print')}</span>
              </button>
              <button type="button" className="btn btn-secondary btn-pill" onClick={handleDownloadIcs}>
                <Icon name="calendar" size={18} />
                <span>{tk('ticket.add_calendar')}</span>
              </button>
              <Link to={`/bookings${effectiveQuery}`} className="btn btn-secondary btn-pill">
                <Icon name="ticket" size={18} />
                <span>{tk('ticket.my_bookings')}</span>
              </Link>
              <Link to={`/sevas${effectiveQuery}`} className="btn btn-ghost btn-pill">
                <Icon name="flame" size={18} />
                <span>{tk('ticket.book_another')}</span>
              </Link>
            </div>
          </>
        )}
      </div>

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
