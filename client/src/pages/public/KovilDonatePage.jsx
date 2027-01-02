import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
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
import { CardSkeleton, StatePanel, StatusBadge, ThemeToggle } from '../../components/kovil/Bits';

const AMOUNT_PRESETS = [251, 501, 1100, 2501];
const PAYMENT_METHODS = ['UPI', 'Card', 'NetBanking', 'Bank Transfer'];

function isValidDonationAmount(raw) {
  const str = String(raw ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) return false;
  const [wholeStr, fracStr = ''] = str.split('.');
  const paise = Number(wholeStr) * 100 + Number(fracStr.padEnd(2, '0'));
  return Number.isSafeInteger(paise) && paise >= 1 && paise <= 1_000_000_000;
}

function formatExpiry(raw, lang) {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  return new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export default function KovilDonatePage() {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const { user } = useAuth();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const templeQuery = buildTempleQuery(slugParam);

  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'not_found' | 'error'
  const [temple, setTemple] = useState(null);
  const [festivals, setFestivals] = useState([]);
  const [donorWall, setDonorWall] = useState([]);
  const [donations, setDonations] = useState([]);
  const [totalDonated, setTotalDonated] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [amount, setAmount] = useState('501');
  const [cause, setCause] = useState('Daily Annadhanam');
  const [festivalId, setFestivalId] = useState('');
  const [sponsorDate, setSponsorDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [message, setMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [showOnWall, setShowOnWall] = useState(true);
  const [amountError, setAmountError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [initiatedDonation, setInitiatedDonation] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authJustCompleted, setAuthJustCompleted] = useState(false);

  const loadPage = useCallback(
    async (signal) => {
      setStatus('loading');
      try {
        const templeData = await api.get(`/temples/by-slug/${encodeURIComponent(slugParam)}`, { signal });
        if (signal.aborted) return;
        setTemple(templeData);

        const tid = templeData.id;
        const [festRes, wallRes] = await Promise.allSettled([
          api.get(`/festivals?templeId=${tid}`, { signal }),
          api.get(`/devotee/donor-wall?templeId=${tid}`, { signal }),
        ]);
        if (signal.aborted) return;

        const today = getTodayIsoLocal();
        const blocked = new Set(['cancelled', 'archived', 'draft']);
        const rawFests = festRes.status === 'fulfilled' && Array.isArray(festRes.value) ? festRes.value : [];
        setFestivals(
          rawFests.filter((f) => {
            if (!f || f.published === false) return false;
            if (blocked.has(String(f.status || '').toLowerCase())) return false;
            const endKey = toDateOnlyKey(f.end_date || f.festival_date);
            return endKey && endKey >= today;
          })
        );
        setDonorWall(wallRes.status === 'fulfilled' && Array.isArray(wallRes.value) ? wallRes.value : []);
        setStatus('ready');
      } catch (err) {
        if (signal.aborted || err?.name === 'AbortError') return;
        setStatus(/not found|404/i.test(err?.message || '') ? 'not_found' : 'error');
      }
    },
    [slugParam]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPage(controller.signal);
    return () => controller.abort();
  }, [loadPage, reloadNonce]);

  const loadHistory = useCallback(
    async (signal) => {
      if (!user) {
        setDonations([]);
        setTotalDonated(0);
        return;
      }
      try {
        const res = await api.get('/devotee/home', { signal });
        if (signal.aborted) return;
        setDonations(Array.isArray(res?.donations) ? res.donations : []);
        setTotalDonated(Number(res?.totalDonated || 0));
      } catch {
        // Keep page usable if history call fails temporarily.
      }
    },
    [user]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadHistory(controller.signal);
    return () => controller.abort();
  }, [loadHistory, reloadNonce]);

  useEffect(() => {
    if (status === 'ready' && hash === '#history') {
      const el = document.getElementById('history');
      el?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }, [status, hash]);

  const isCrossTempleUser = Boolean(
    user && temple?.id && user.temple_id && Number(user.temple_id) !== Number(temple.id)
  );

  function handleToggleAnonymous() {
    setIsAnonymous((prev) => {
      const next = !prev;
      if (next) setShowOnWall(false);
      return next;
    });
  }

  function handleFestivalChange(nextId) {
    setFestivalId(nextId);
    const match = festivals.find((f) => String(f.id) === String(nextId));
    if (match?.festival_date) {
      setSponsorDate(toDateOnlyKey(match.festival_date));
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setAmountError('');
    setSubmitError('');

    if (!isValidDonationAmount(amount)) {
      setAmountError(tk('donate.err_amount'));
      return;
    }

    if (!user) {
      // Never auto-submit inside onAuthenticated using a stale user closure.
      setAuthOpen(true);
      return;
    }
    if (isCrossTempleUser) {
      setSubmitError(tk('donate.cross_temple_error'));
      return;
    }

    const pickedFest = festivals.find((f) => String(f.id) === String(festivalId));
    const finalMessage =
      message.trim() ||
      (pickedFest ? `Festival sponsorship: ${pickedFest.title}` : '');

    setSubmitting(true);
    try {
      const payload = {
        temple_id: temple.id,
        amount: String(amount).trim(),
        cause,
        payment_method: paymentMethod,
        is_anonymous: isAnonymous,
        show_on_donor_wall: !isAnonymous && showOnWall,
      };
      if (sponsorDate) payload.sponsor_date = sponsorDate;
      if (finalMessage) payload.message = finalMessage.slice(0, 500);

      const res = await api.post('/devotee/donations/initiate', payload);
      setInitiatedDonation(res?.donation || null);
      setAuthJustCompleted(false);
      setMessage('');
      setReloadNonce((n) => n + 1);
    } catch (err) {
      const msg = err?.message || '';
      if (/impersonat|support grant|finance/i.test(msg)) {
        setSubmitError(tk('donate.err_finance_locked'));
      } else if (/temple.*assign/i.test(msg)) {
        setSubmitError(tk('donate.err_temple_required'));
      } else if (/401|unauth|token|session/i.test(msg)) {
        setAuthOpen(true);
      } else {
        setSubmitError(msg || tk('donate.error_body'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const navItems = useMemo(() => getKovilNavItems(templeSlug), [templeSlug]);
  const templeName = getTempleDisplayName(temple, lang);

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
            <h1 className="app-page-title">{tk('donate.title')}</h1>
            <p className="app-page-lead">{tk('donate.lead')}</p>
          </div>
        </div>

        {status === 'loading' && (
          <div className="account-grid" aria-busy="true" aria-label={tk('state.loading_title')}>
            <CardSkeleton rows={6} />
            <CardSkeleton rows={4} />
          </div>
        )}

        {status === 'not_found' && (
          <StatePanel
            variant="empty"
            icon="map-pin"
            title={tk('donate.not_found_title')}
            body={tk('donate.not_found_body')}
            actionLabel={tk('sevas.back_home')}
            actionTo="/website"
          />
        )}

        {status === 'error' && (
          <StatePanel
            variant="error"
            icon="alert"
            title={tk('donate.error_title')}
            body={tk('donate.error_body')}
            actionLabel={tk('common.retry')}
            onAction={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {status === 'ready' && (
          <div className="account-stack" style={{ gap: 28 }}>
            {initiatedDonation && (
              <section className="temple-card" role="status" style={{ borderColor: 'var(--warning)' }}>
                <div className="account-record-top">
                  <div>
                    <h2 className="account-section-title" style={{ fontSize: '1.2rem' }}>
                      {tk('donate.initiated_title')}
                    </h2>
                    <p className="account-record-code" style={{ marginTop: 6 }}>
                      {tk('donate.initiated_ref')}: <strong>{initiatedDonation.receipt_no}</strong>
                    </p>
                  </div>
                  <StatusBadge status="pending" />
                </div>
                <p className="account-section-lead" style={{ marginTop: 8 }}>
                  {formatInr(initiatedDonation.amount)} · {initiatedDonation.cause}
                  {initiatedDonation.payment_expires_at
                    ? ` · ${tk('donate.initiated_expires')}: ${formatExpiry(initiatedDonation.payment_expires_at, lang)}`
                    : ''}
                </p>
                <div className="inline-notice inline-notice-warning" style={{ marginTop: 12 }}>
                  <Icon name="info" size={18} />
                  <span>{tk('donate.initiated_note')}</span>
                </div>
              </section>
            )}

            <div className="account-grid">
              {/* Donation Initiation Form */}
              <form className="temple-card account-stack" noValidate onSubmit={handleSubmit}>
                <h2 className="account-section-title">{tk('donate.form_title')}</h2>

                <div className="inline-notice inline-notice-warning" role="status">
                  <Icon name="info" size={18} />
                  <span>{tk('donate.pending_notice')}</span>
                </div>

                {authJustCompleted && !isCrossTempleUser && (
                  <div className="inline-notice" role="status">
                    <Icon name="check" size={18} />
                    <span>{tk('donate.auth_ready_notice')}</span>
                  </div>
                )}

                {user && (
                  <div className="profile-readonly-box">
                    <div>
                      <div className="account-meta-label">{tk('donate.donor_account_label')}</div>
                      <div className="account-meta-val">{user.full_name || user.email}</div>
                    </div>
                    {user.phone && (
                      <div>
                        <div className="account-meta-label">{tk('profile.account_phone')}</div>
                        <div className="account-meta-val tabular-nums">{user.phone}</div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <span className="field-label">{tk('donate.amount_label')}</span>
                  <div className="donate-presets" role="group" aria-label={tk('donate.amount_label')}>
                    {AMOUNT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="donate-preset-btn"
                        aria-pressed={String(amount).trim() === String(preset)}
                        onClick={() => {
                          setAmount(String(preset));
                          setAmountError('');
                        }}
                      >
                        {formatInr(preset)}
                      </button>
                    ))}
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <label htmlFor="donate-amount" className="sr-only">
                      {tk('donate.amount_label')}
                    </label>
                    <input
                      id="donate-amount"
                      type="text"
                      inputMode="decimal"
                      className="field-input tabular-nums"
                      aria-invalid={Boolean(amountError)}
                      aria-describedby={amountError ? 'donate-amount-err donate-amount-hint' : 'donate-amount-hint'}
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        if (amountError) setAmountError('');
                      }}
                    />
                    <p id="donate-amount-hint" className="field-hint">{tk('donate.amount_hint')}</p>
                    {amountError && (
                      <p id="donate-amount-err" className="field-error" role="alert">
                        {amountError}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="donate-cause" className="field-label">
                    <span>{tk('donate.cause_label')}</span>
                  </label>
                  <select
                    id="donate-cause"
                    className="field-input"
                    value={cause}
                    onChange={(e) => setCause(e.target.value)}
                  >
                    <option value="Daily Annadhanam">{tk('donate.cause_annadhanam')}</option>
                    <option value="Goshala & Cow Care">{tk('donate.cause_goshala')}</option>
                    <option value="Gopuram Heritage Restoration">{tk('donate.cause_gopuram')}</option>
                  </select>
                </div>

                {festivals.length > 0 && (
                  <div className="profile-form-grid profile-form-grid-2">
                    <div>
                      <label htmlFor="donate-festival" className="field-label">
                        <span>{tk('donate.festival_label')}</span>
                      </label>
                      <select
                        id="donate-festival"
                        className="field-input"
                        value={festivalId}
                        onChange={(e) => handleFestivalChange(e.target.value)}
                      >
                        <option value="">{tk('donate.festival_none')}</option>
                        {festivals.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.title} ({toDateOnlyKey(f.festival_date)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="donate-sponsor-date" className="field-label">
                        <span>{tk('donate.sponsor_date_label')}</span>
                      </label>
                      <input
                        id="donate-sponsor-date"
                        type="date"
                        className="field-input tabular-nums"
                        value={sponsorDate}
                        onChange={(e) => setSponsorDate(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <span className="field-label">{tk('donate.method_label')}</span>
                  <div className="donate-methods" role="group" aria-label={tk('donate.method_label')}>
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="donate-method-chip"
                        aria-pressed={paymentMethod === m}
                        onClick={() => setPaymentMethod(m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="donate-message" className="field-label">
                    <span>{tk('donate.message_label')}</span>
                  </label>
                  <textarea
                    id="donate-message"
                    rows={2}
                    maxLength={500}
                    className="field-input"
                    placeholder={tk('donate.message_placeholder')}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                  <div className="account-switch-row">
                    <div className="account-switch-copy">
                      <span id="lbl-anon" className="account-switch-label">{tk('donate.anonymous_label')}</span>
                      <span className="account-switch-desc">{tk('donate.anonymous_desc')}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isAnonymous}
                      aria-labelledby="lbl-anon"
                      className="switch"
                      onClick={handleToggleAnonymous}
                    />
                  </div>

                  <div className="account-switch-row">
                    <div className="account-switch-copy">
                      <span id="lbl-wall" className="account-switch-label">{tk('donate.wall_optin_label')}</span>
                      <span className="account-switch-desc">{tk('donate.wall_optin_desc')}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isAnonymous && showOnWall}
                      aria-labelledby="lbl-wall"
                      disabled={isAnonymous}
                      className="switch"
                      onClick={() => setShowOnWall((v) => !v)}
                    />
                  </div>
                </div>

                {isCrossTempleUser && (
                  <div className="inline-error" role="alert">
                    <Icon name="alert" size={18} />
                    <span>{tk('donate.cross_temple_error')}</span>
                  </div>
                )}

                {submitError && !isCrossTempleUser && (
                  <div className="inline-error" role="alert">
                    <Icon name="alert" size={18} />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-primary btn-lg btn-pill"
                  disabled={submitting || isCrossTempleUser}
                >
                  <Icon name="heart" size={18} />
                  <span>{submitting ? tk('donate.submitting') : tk('donate.submit_btn')}</span>
                </button>
              </form>

              {/* My Donation History */}
              <section id="history" className="account-stack" aria-labelledby="donate-history-heading">
                <div className="temple-card">
                  <h2 id="donate-history-heading" className="account-section-title">
                    {tk('donate.history_title')}
                  </h2>
                  {user ? (
                    <>
                      <div style={{ marginTop: 12 }}>
                        <div className="account-meta-label">{tk('donate.total_completed')}</div>
                        <div className="account-summary-stat">{formatInr(totalDonated)}</div>
                        <p className="field-hint" style={{ margin: 0 }}>
                          {tk('donate.total_completed_note')}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
                      <p className="account-section-lead" style={{ margin: 0 }}>
                        {tk('donate.history_signed_out')}
                      </p>
                      <button type="button" className="btn btn-secondary btn-pill" onClick={() => setAuthOpen(true)}>
                        {tk('common.sign_in')}
                      </button>
                    </div>
                  )}
                </div>

                {user && donations.length === 0 && (
                  <StatePanel
                    variant="empty"
                    icon="heart"
                    title={tk('donate.history_empty_title')}
                    body={tk('donate.history_empty_body')}
                  />
                )}

                {user &&
                  donations.map((d) => {
                    const st = String(d.status || '').toLowerCase();
                    const isExpired =
                      st === 'pending' &&
                      Boolean(d.payment_expires_at) &&
                      new Date(d.payment_expires_at).getTime() < Date.now();
                    const isCompleted = st === 'completed';

                    return (
                      <article key={d.id} className="temple-card account-record-card">
                        <div className="account-record-top">
                          <div style={{ minWidth: 0 }}>
                            <h3 className="account-record-title">{d.cause}</h3>
                            <p className="account-record-code">
                              {isCompleted ? tk('donate.receipt_label') : tk('donate.ref_label')}: {d.receipt_no}
                            </p>
                          </div>
                          <StatusBadge
                            status={st}
                            label={isExpired ? tk('donate.status_pending_expired') : undefined}
                          />
                        </div>

                        <div className="account-record-meta donation-meta">
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_amount')}</div>
                            <div className="account-meta-val">{formatInr(d.amount)}</div>
                          </div>
                          <div>
                            <div className="account-meta-label">{tk('bookings.meta_date')}</div>
                            <div className="account-meta-val">{formatDisplayDate(d.created_at, lang)}</div>
                          </div>
                          <div>
                            <div className="account-meta-label">{tk('ticket.payment_mode')}</div>
                            <div className="account-meta-val">{d.payment_method || '—'}</div>
                          </div>
                          {d.payment_reference && (
                            <div>
                              <div className="account-meta-label">{tk('donate.payment_ref_label')}</div>
                              <div className="account-meta-val">{d.payment_reference}</div>
                            </div>
                          )}
                        </div>

                        {isExpired && (
                          <p className="inline-notice inline-notice-warning" style={{ margin: 0, fontSize: '0.84rem' }}>
                            <Icon name="clock" size={16} />
                            <span>{tk('donate.expired_note')}</span>
                          </p>
                        )}
                      </article>
                    );
                  })}
              </section>
            </div>

            {/* Public Donor Wall */}
            <section aria-labelledby="donor-wall-heading" className="account-stack">
              <div>
                <h2 id="donor-wall-heading" className="account-section-title">
                  {tk('donate.wall_title')}
                </h2>
                <p className="account-section-lead">{tk('donate.wall_lead')}</p>
              </div>

              {donorWall.length === 0 ? (
                <StatePanel
                  variant="empty"
                  icon="sparkles"
                  title={tk('donate.wall_empty_title')}
                  body={tk('donate.wall_empty_body')}
                />
              ) : (
                <div className="donor-wall-grid">
                  {donorWall.map((entry) => (
                    <article key={entry.id} className="temple-card donor-wall-card">
                      <div style={{ minWidth: 0 }}>
                        <h3 className="account-record-title" style={{ fontSize: '1.05rem' }}>
                          {entry.donor_name}
                        </h3>
                        <p className="field-hint" style={{ margin: '4px 0 0' }}>
                          {entry.cause} · {formatDisplayDate(entry.created_at, lang)}
                        </p>
                      </div>
                      <div className="donor-wall-amount">{formatInr(entry.amount)}</div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      <KovilAuthDialog
        open={authOpen}
        templeId={temple?.id}
        templeSlug={slugParam}
        templeName={templeName}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => {
          setSubmitError('');
          setAuthJustCompleted(true);
          setReloadNonce((n) => n + 1);
        }}
      />
    </KovilLayout>
  );
}
