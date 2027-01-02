import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
} from '../../lib/kovilFormat';
import {
  DEFAULT_TEMPLE_SLUG,
  buildTempleQuery,
  formatDateChipParts,
  isValidIndianMobile,
  normalizeIndianMobile,
} from '../../lib/kovilBooking';
import KovilLayout from '../../components/kovil/KovilLayout';
import KovilAuthDialog from '../../components/kovil/KovilAuthDialog';
import Icon from '../../components/kovil/Icon';
import { CardSkeleton, Skeleton, StatePanel, ThemeToggle } from '../../components/kovil/Bits';

export default function KovilBookingFlowPage() {
  const { serviceId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);

  const slugParam = searchParams.get('temple') || DEFAULT_TEMPLE_SLUG;
  const templeSlug = slugParam === DEFAULT_TEMPLE_SLUG ? null : slugParam;
  const templeQuery = buildTempleQuery(slugParam);
  const demoSlotsError = searchParams.get('demo') === 'slots';
  const parsedServiceId = Number(serviceId);

  const [loadStatus, setLoadStatus] = useState('loading'); // 'loading' | 'ready' | 'invalid' | 'error'
  const [temple, setTemple] = useState(null);
  const [service, setService] = useState(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [slotsStatus, setSlotsStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [dates, setDates] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [slotReloadNonce, setSlotReloadNonce] = useState(0);

  const [step, setStep] = useState(1); // 1 | 2 | 3
  const [form, setForm] = useState({
    devotee_name: '',
    devotee_phone: '',
    quantity: '1',
    gotra: '',
    nakshatra: '',
    sankalpa_notes: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [slotFullHit, setSlotFullHit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authJustCompleted, setAuthJustCompleted] = useState(false);

  const nameRef = useRef(null);
  const phoneRef = useRef(null);
  const qtyRef = useRef(null);
  const prefilledUserIdRef = useRef(null);

  // Load temple + target active service.
  useEffect(() => {
    if (!Number.isInteger(parsedServiceId) || parsedServiceId <= 0) {
      setLoadStatus('invalid');
      return undefined;
    }

    const controller = new AbortController();
    setLoadStatus('loading');
    api
      .get(`/temples/by-slug/${encodeURIComponent(slugParam)}`, { signal: controller.signal })
      .then(async (templeData) => {
        if (controller.signal.aborted) return;
        setTemple(templeData);
        const list = await api.get(`/services?templeId=${templeData.id}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const found = Array.isArray(list)
          ? list.find((s) => Number(s.id) === parsedServiceId && s.is_active !== false)
          : null;
        if (!found) {
          setService(null);
          setLoadStatus('invalid');
          return;
        }
        setService(found);
        setLoadStatus('ready');
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setLoadStatus(/not found|404/i.test(err?.message || '') ? 'invalid' : 'error');
      });

    return () => controller.abort();
  }, [slugParam, parsedServiceId, reloadNonce]);

  // Single 7-day slot-availability call.
  const loadSlots = useCallback(
    async (signal) => {
      if (!temple?.id || !service?.id) return;
      if (demoSlotsError) {
        setSlotsStatus('error');
        return;
      }

      setSlotsStatus('loading');
      try {
        const today = getTodayIsoLocal();
        const res = await api.get(
          `/services/slot-availability?templeId=${temple.id}&serviceId=${service.id}&date=${today}&days=7`,
          { signal }
        );
        if (signal.aborted) return;
        const list = Array.isArray(res?.dates) ? res.dates : [];
        setDates(list);
        setSelectedDate((prev) => {
          if (prev && list.some((d) => d.date === prev)) return prev;
          const firstOpen = list.find((d) => d.slots?.some((s) => !s.sold_out));
          return (firstOpen || list[0])?.date || '';
        });
        setSlotsStatus('ready');
      } catch (err) {
        if (signal.aborted || err?.name === 'AbortError') return;
        setSlotsStatus('error');
      }
    },
    [temple?.id, service?.id, demoSlotsError]
  );

  useEffect(() => {
    if (loadStatus !== 'ready') return undefined;
    const controller = new AbortController();
    loadSlots(controller.signal);
    return () => controller.abort();
  }, [loadStatus, loadSlots, slotReloadNonce]);

  // Prefill Step 2 from signed-in user + /devotee/home (never overwrites user-typed text).
  useEffect(() => {
    if (!user?.id || prefilledUserIdRef.current === user.id) return undefined;
    prefilledUserIdRef.current = user.id;

    setForm((prev) => ({
      ...prev,
      devotee_name: prev.devotee_name || user.full_name || '',
      devotee_phone: prev.devotee_phone || normalizeIndianMobile(user.phone || ''),
    }));

    const controller = new AbortController();
    api
      .get('/devotee/home', { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const prof = res?.profile || {};
        const usr = res?.user || {};
        setForm((prev) => ({
          ...prev,
          devotee_name: prev.devotee_name || usr.full_name || '',
          devotee_phone: prev.devotee_phone || normalizeIndianMobile(usr.phone || ''),
          gotra: prev.gotra || prof.gotra || '',
          nakshatra: prev.nakshatra || prof.nakshatra || '',
        }));
      })
      .catch(() => {});

    return () => controller.abort();
  }, [user?.id, user?.full_name, user?.phone]);

  const activeDateObj = useMemo(
    () => dates.find((d) => d.date === selectedDate) || null,
    [dates, selectedDate]
  );
  const activeSlots = useMemo(
    () => (Array.isArray(activeDateObj?.slots) ? activeDateObj.slots : []),
    [activeDateObj]
  );
  const selectedSlotObj = useMemo(
    () => activeSlots.find((s) => s.slot_label === selectedSlot) || null,
    [activeSlots, selectedSlot]
  );

  // If refreshed slots mark the current slot sold out, clear selection cleanly.
  useEffect(() => {
    if (selectedSlot && activeSlots.length > 0) {
      const match = activeSlots.find((s) => s.slot_label === selectedSlot);
      if (!match || match.sold_out) {
        setSelectedSlot('');
      }
    }
  }, [activeSlots, selectedSlot]);

  function handleSelectDate(dateStr) {
    setSelectedDate(dateStr);
    setSelectedSlot('');
    setSlotFullHit(false);
    setSubmitError('');
  }

  function validateStep2() {
    const errs = {};
    if (!form.devotee_name.trim()) {
      errs.devotee_name = tk('booking.err_name');
    }
    if (!isValidIndianMobile(form.devotee_phone)) {
      errs.devotee_phone = tk('booking.err_mobile');
    }
    const qtyNum = Number(form.quantity);
    if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > 100) {
      errs.quantity = tk('booking.err_quantity');
    } else if (selectedSlotObj && qtyNum > Number(selectedSlotObj.remaining)) {
      errs.quantity = tk('booking.err_quantity_slot').replace('{remaining}', String(selectedSlotObj.remaining));
    }

    setFieldErrors(errs);
    if (errs.devotee_name) {
      nameRef.current?.focus();
      return false;
    }
    if (errs.devotee_phone) {
      phoneRef.current?.focus();
      return false;
    }
    if (errs.quantity) {
      qtyRef.current?.focus();
      return false;
    }
    return true;
  }

  function goToStep(nextStep) {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function handleContinueFromStep2(e) {
    e.preventDefault();
    if (validateStep2()) {
      setSubmitError('');
      setAuthJustCompleted(false);
      goToStep(3);
    }
  }

  const isCrossTempleUser = Boolean(
    user && temple?.id && user.temple_id && Number(user.temple_id) !== Number(temple.id)
  );

  async function handleConfirmSubmit() {
    setSubmitError('');
    setSlotFullHit(false);

    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (isCrossTempleUser) {
      setSubmitError(tk('booking.cross_temple_error'));
      return;
    }
    if (!selectedDate || !selectedSlot) {
      setStep(1);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        temple_id: temple.id,
        service_id: service.id,
        service_name: service.name,
        devotee_name: form.devotee_name.trim(),
        devotee_phone: normalizeIndianMobile(form.devotee_phone),
        booking_date: selectedDate,
        time_slot: selectedSlot,
        quantity: Number(form.quantity),
        channel: 'online',
      };
      if (form.gotra.trim()) payload.gotra = form.gotra.trim();
      if (form.nakshatra.trim()) payload.nakshatra = form.nakshatra.trim();
      if (form.sankalpa_notes.trim()) payload.sankalpa_notes = form.sankalpa_notes.trim();

      const res = await api.post('/bookings', payload);
      const created = res?.booking;
      if (!created?.booking_code) {
        setSubmitError(tk('booking.err_submit'));
        return;
      }

      navigate(`/booking/${encodeURIComponent(created.booking_code)}${templeQuery}`, {
        state: {
          booking: {
            ...created,
            service_category: service.category,
            service_duration_mins: service.duration_mins,
            temple_name: temple.name,
            temple_name_local: temple.name_local,
            temple_address: temple.address,
            temple_city: temple.city,
            temple_state: temple.state,
            temple_pincode: temple.pincode,
            temple_timings: temple.timings,
            temple_phone: temple.phone,
          },
        },
      });
    } catch (err) {
      const msg = err?.message || '';
      if (/slot capacity reached|capacity|slot.*full/i.test(msg)) {
        setSlotFullHit(true);
        setSubmitError(tk('booking.err_slot_full'));
        setSlotReloadNonce((n) => n + 1);
      } else if (/impersonat|support grant|finance/i.test(msg)) {
        setSubmitError(tk('booking.err_finance_locked'));
      } else if (/temple.*assign/i.test(msg)) {
        setSubmitError(tk('booking.err_temple_required'));
      } else if (/401|unauth|token|session/i.test(msg)) {
        setAuthOpen(true);
      } else {
        setSubmitError(msg || tk('booking.err_submit'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const navItems = useMemo(() => getKovilNavItems(templeSlug), [templeSlug]);
  const templeName = getTempleDisplayName(temple, lang);
  const qtyNum = Math.max(1, Number(form.quantity) || 1);
  const estimatedTotal = service ? Number(service.price) * qtyNum : 0;

  const stepLabels = [
    { num: 1, label: tk('booking.step_1') },
    { num: 2, label: tk('booking.step_2') },
    { num: 3, label: tk('booking.step_3') },
  ];

  return (
    <KovilLayout
      temple={temple}
      slug={templeSlug}
      navItems={navItems}
      bookSevaTo={`/sevas${templeQuery}`}
      headerExtra={<ThemeToggle compact className="home-header-theme-toggle" />}
    >
      <div className="page-shell">
        <div style={{ marginBottom: 10 }}>
          <Link to={`/sevas${templeQuery}`} className="text-link">
            <Icon name="arrow-left" size={16} />
            <span>{tk('booking.back_to_sevas')}</span>
          </Link>
        </div>

        <div className="app-page-head">
          <div>
            <h1 className="app-page-title">{service?.name || tk('booking.title')}</h1>
            {templeName && <p className="app-page-lead">{templeName}</p>}
          </div>
        </div>

        {loadStatus === 'loading' && (
          <div aria-busy="true" aria-label={tk('state.loading_title')}>
            <Skeleton width="100%" height={52} radius={12} style={{ marginBottom: 20 }} />
            <div className="booking-layout">
              <CardSkeleton rows={5} />
              <CardSkeleton rows={4} />
            </div>
          </div>
        )}

        {loadStatus === 'invalid' && (
          <StatePanel
            variant="empty"
            icon="sparkles"
            title={tk('booking.invalid_service_title')}
            body={tk('booking.invalid_service_body')}
            actionLabel={tk('booking.browse_sevas')}
            actionTo={`/sevas${templeQuery}`}
          />
        )}

        {loadStatus === 'error' && (
          <StatePanel
            variant="error"
            icon="alert"
            title={tk('sevas.error_title')}
            body={tk('sevas.error_body')}
            actionLabel={tk('common.retry')}
            onAction={() => setReloadNonce((n) => n + 1)}
          />
        )}

        {loadStatus === 'ready' && service && (
          <>
            <ol className="booking-stepper-list" aria-label={tk('booking.stepper_label')}>
              {stepLabels.map((item) => {
                const isDone = step > item.num;
                const isCurrent = step === item.num;
                return (
                  <li
                    key={item.num}
                    className={`booking-step-item${isCurrent ? ' is-current' : ''}${isDone ? ' is-done' : ''}`}
                    aria-current={isCurrent ? 'step' : undefined}
                  >
                    <span className="booking-step-badge" aria-hidden="true">
                      {isDone ? <Icon name="check" size={14} strokeWidth={2.5} /> : `0${item.num}`}
                    </span>
                    <span>{item.label}</span>
                  </li>
                );
              })}
            </ol>

            <div className="booking-layout">
              <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {/* ---- Step 1: Date & Slot ---- */}
                {step === 1 && (
                  <>
                    {slotsStatus === 'loading' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-busy="true">
                        <Skeleton width="38%" height={20} />
                        <Skeleton width="100%" height={78} radius={12} />
                        <Skeleton width="100%" height={56} radius={12} />
                      </div>
                    )}

                    {slotsStatus === 'error' && (
                      <StatePanel
                        variant="error"
                        icon="alert"
                        title={tk('booking.slots_error_title')}
                        body={tk('booking.slots_error_body')}
                        actionLabel={tk('common.retry')}
                        onAction={() => setSlotReloadNonce((n) => n + 1)}
                      />
                    )}

                    {slotsStatus === 'ready' && (
                      <>
                        <div>
                          <h2 className="font-display" style={{ fontSize: '1.2rem', margin: '0 0 10px', color: 'var(--ink)' }}>
                            {tk('booking.choose_date')}
                          </h2>
                          <div className="booking-date-strip" role="group" aria-label={tk('booking.choose_date')}>
                            {dates.map((d) => {
                              const parts = formatDateChipParts(d.date, lang);
                              const allFull =
                                Array.isArray(d.slots) &&
                                d.slots.length > 0 &&
                                d.slots.every((s) => s.sold_out || Number(s.remaining) === 0);
                              return (
                                <button
                                  key={d.date}
                                  type="button"
                                  className="date-chip"
                                  aria-pressed={selectedDate === d.date}
                                  onClick={() => handleSelectDate(d.date)}
                                >
                                  <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>{parts.weekday}</span>
                                  <span className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 700, lineHeight: 1.1 }}>
                                    {parts.day}
                                  </span>
                                  <span style={{ fontSize: '0.72rem' }}>{parts.month}</span>
                                  <span className={`date-chip-status${allFull ? ' is-full' : ''}`}>
                                    {allFull ? tk('booking.day_full') : tk('booking.day_open')}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <h2 className="font-display" style={{ fontSize: '1.2rem', margin: '0 0 10px', color: 'var(--ink)' }}>
                            {tk('booking.choose_slot')}
                          </h2>
                          <div className="booking-slot-grid" role="group" aria-label={tk('booking.choose_slot')}>
                            {activeSlots.map((slot) => {
                              const isSelected = selectedSlot === slot.slot_label;
                              return (
                                <button
                                  key={slot.slot_label}
                                  type="button"
                                  className="slot-button"
                                  aria-pressed={isSelected}
                                  disabled={slot.sold_out || Number(slot.remaining) === 0}
                                  onClick={() => setSelectedSlot(slot.slot_label)}
                                >
                                  <span>{slot.slot_label}</span>
                                  <span className="booking-slot-meta">
                                    {slot.sold_out || Number(slot.remaining) === 0
                                      ? tk('booking.sold_out_label')
                                      : `${slot.remaining} ${tk('booking.remaining_of')} ${slot.capacity}`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {!selectedSlot && (
                            <p className="field-hint" style={{ marginTop: 10 }}>
                              {tk('booking.select_slot_hint')}
                            </p>
                          )}
                        </div>

                        <div className="booking-actions">
                          <Link to={`/sevas${templeQuery}`} className="btn btn-secondary">
                            {tk('common.cancel')}
                          </Link>
                          <button
                            type="button"
                            className="btn btn-primary btn-pill"
                            disabled={!selectedDate || !selectedSlot}
                            onClick={() => goToStep(2)}
                          >
                            <span>{tk('booking.continue')}</span>
                            <Icon name="chevron-right" size={18} />
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}

                {/* ---- Step 2: Devotee Details ---- */}
                {step === 2 && (
                  <form noValidate onSubmit={handleContinueFromStep2} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h2 className="font-display" style={{ fontSize: '1.25rem', margin: 0, color: 'var(--ink)' }}>
                      {tk('booking.details_title')}
                    </h2>

                    {user ? (
                      <div className="inline-notice" role="status">
                        <Icon name="user" size={18} />
                        <span>
                          {tk('booking.signed_in_as')}: <strong>{user.full_name || user.email}</strong>
                        </span>
                      </div>
                    ) : (
                      <div className="inline-notice" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: '1 1 220px' }}>
                          <Icon name="info" size={18} />
                          <span>{tk('booking.guest_signin_notice')}</span>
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

                    <div className="booking-form-grid booking-form-grid-2">
                      <div>
                        <label htmlFor="bk-name" className="field-label">
                          <span>{tk('booking.full_name')}</span>
                          <span className="field-required" aria-hidden="true">*</span>
                        </label>
                        <input
                          ref={nameRef}
                          id="bk-name"
                          type="text"
                          autoComplete="name"
                          className="field-input"
                          aria-invalid={Boolean(fieldErrors.devotee_name)}
                          aria-describedby={fieldErrors.devotee_name ? 'bk-name-err' : undefined}
                          value={form.devotee_name}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, devotee_name: e.target.value }));
                            if (fieldErrors.devotee_name) setFieldErrors((er) => ({ ...er, devotee_name: '' }));
                          }}
                          required
                        />
                        {fieldErrors.devotee_name && (
                          <p id="bk-name-err" className="field-error" role="alert">
                            {fieldErrors.devotee_name}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="bk-phone" className="field-label">
                          <span>{tk('booking.mobile')}</span>
                          <span className="field-required" aria-hidden="true">*</span>
                        </label>
                        <div className="phone-field" aria-invalid={Boolean(fieldErrors.devotee_phone) || undefined}>
                          <span className="phone-prefix" aria-hidden="true">+91</span>
                          <input
                            ref={phoneRef}
                            id="bk-phone"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            className="phone-input tabular-nums"
                            aria-invalid={Boolean(fieldErrors.devotee_phone)}
                            aria-describedby={fieldErrors.devotee_phone ? 'bk-phone-err bk-phone-hint' : 'bk-phone-hint'}
                            value={form.devotee_phone}
                            onChange={(e) => {
                              setForm((f) => ({ ...f, devotee_phone: e.target.value }));
                              if (fieldErrors.devotee_phone) setFieldErrors((er) => ({ ...er, devotee_phone: '' }));
                            }}
                            required
                          />
                        </div>
                        <p id="bk-phone-hint" className="field-hint">{tk('booking.mobile_hint')}</p>
                        {fieldErrors.devotee_phone && (
                          <p id="bk-phone-err" className="field-error" role="alert">
                            {fieldErrors.devotee_phone}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="booking-form-grid booking-form-grid-2">
                      <div>
                        <label htmlFor="bk-qty" className="field-label">
                          <span>{tk('booking.quantity')}</span>
                          <span className="field-required" aria-hidden="true">*</span>
                        </label>
                        <input
                          ref={qtyRef}
                          id="bk-qty"
                          type="number"
                          min={1}
                          max={selectedSlotObj ? Math.min(100, Number(selectedSlotObj.remaining)) : 100}
                          step={1}
                          className="field-input tabular-nums"
                          aria-invalid={Boolean(fieldErrors.quantity)}
                          aria-describedby={fieldErrors.quantity ? 'bk-qty-err bk-qty-hint' : 'bk-qty-hint'}
                          value={form.quantity}
                          onChange={(e) => {
                            setForm((f) => ({ ...f, quantity: e.target.value }));
                            if (fieldErrors.quantity) setFieldErrors((er) => ({ ...er, quantity: '' }));
                          }}
                          required
                        />
                        <p id="bk-qty-hint" className="field-hint">{tk('booking.quantity_hint')}</p>
                        {fieldErrors.quantity && (
                          <p id="bk-qty-err" className="field-error" role="alert">
                            {fieldErrors.quantity}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="bk-gotra" className="field-label">
                          <span>{tk('booking.gotra')}</span>
                        </label>
                        <input
                          id="bk-gotra"
                          type="text"
                          className="field-input"
                          value={form.gotra}
                          onChange={(e) => setForm((f) => ({ ...f, gotra: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="booking-form-grid booking-form-grid-2">
                      <div>
                        <label htmlFor="bk-nakshatra" className="field-label">
                          <span>{tk('booking.nakshatra')}</span>
                        </label>
                        <input
                          id="bk-nakshatra"
                          type="text"
                          className="field-input"
                          value={form.nakshatra}
                          onChange={(e) => setForm((f) => ({ ...f, nakshatra: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="bk-notes" className="field-label">
                        <span>{tk('booking.notes')}</span>
                      </label>
                      <textarea
                        id="bk-notes"
                        rows={3}
                        className="field-input"
                        value={form.sankalpa_notes}
                        onChange={(e) => setForm((f) => ({ ...f, sankalpa_notes: e.target.value }))}
                      />
                    </div>

                    <div className="booking-actions">
                      <button type="button" className="btn btn-secondary" onClick={() => goToStep(1)}>
                        <Icon name="arrow-left" size={18} />
                        <span>{tk('common.back')}</span>
                      </button>
                      <button type="submit" className="btn btn-primary btn-pill">
                        <span>{tk('booking.continue')}</span>
                        <Icon name="chevron-right" size={18} />
                      </button>
                    </div>
                  </form>
                )}

                {/* ---- Step 3: Review & Confirm ---- */}
                {step === 3 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h2 className="font-display" style={{ fontSize: '1.25rem', margin: 0, color: 'var(--ink)' }}>
                      {tk('booking.review_title')}
                    </h2>

                    <div className="inline-notice inline-notice-warning" role="status">
                      <Icon name="info" size={18} />
                      <span>{tk('booking.pending_notice')}</span>
                    </div>

                    {authJustCompleted && !isCrossTempleUser && (
                      <div className="inline-notice" role="status">
                        <Icon name="check" size={18} />
                        <span>{tk('booking.auth_ready_notice')}</span>
                      </div>
                    )}

                    <div className="booking-review-block">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <strong style={{ color: 'var(--ink)' }}>{service.name}</strong>
                        <span style={{ color: 'var(--muted)', fontSize: '0.9rem' }} className="tabular-nums">
                          {formatDisplayDate(selectedDate, lang)} · {selectedSlot}
                        </span>
                      </div>
                      <button type="button" className="text-link" onClick={() => goToStep(1)}>
                        {tk('booking.edit')}
                      </button>
                    </div>

                    <div className="booking-review-block">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <strong style={{ color: 'var(--ink)' }}>{form.devotee_name.trim()}</strong>
                        <span style={{ color: 'var(--muted)', fontSize: '0.9rem' }} className="tabular-nums">
                          +91 {normalizeIndianMobile(form.devotee_phone)} · {tk('booking.summary_qty')}: {qtyNum}
                        </span>
                        {(form.gotra.trim() || form.nakshatra.trim()) && (
                          <span style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>
                            {[form.gotra.trim(), form.nakshatra.trim()].filter(Boolean).join(' · ')}
                          </span>
                        )}
                        {form.sankalpa_notes.trim() && (
                          <span style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>{form.sankalpa_notes.trim()}</span>
                        )}
                      </div>
                      <button type="button" className="text-link" onClick={() => goToStep(2)}>
                        {tk('booking.edit')}
                      </button>
                    </div>

                    {isCrossTempleUser && (
                      <div className="inline-error" role="alert">
                        <Icon name="alert" size={18} />
                        <span>{tk('booking.cross_temple_error')}</span>
                      </div>
                    )}

                    {submitError && !isCrossTempleUser && (
                      <div className="inline-error" role="alert" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: '1 1 220px' }}>
                          <Icon name="alert" size={18} />
                          <span>{submitError}</span>
                        </span>
                        {slotFullHit && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm btn-pill"
                            onClick={() => {
                              setSubmitError('');
                              setSlotFullHit(false);
                              goToStep(1);
                            }}
                          >
                            {tk('booking.choose_another_slot')}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="booking-actions">
                      <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => goToStep(2)}>
                        <Icon name="arrow-left" size={18} />
                        <span>{tk('common.back')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-lg btn-pill"
                        disabled={submitting || isCrossTempleUser}
                        onClick={handleConfirmSubmit}
                      >
                        <Icon name="check" size={18} />
                        <span>{submitting ? tk('booking.submitting') : tk('booking.confirm_submit')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Sticky Summary */}
              <aside className="temple-card booking-summary-card" aria-label={tk('booking.summary_title')}>
                <h2 className="font-display" style={{ fontSize: '1.15rem', margin: 0, color: 'var(--ink)' }}>
                  {tk('booking.summary_title')}
                </h2>

                <div className="booking-summary-row">
                  <span className="booking-summary-key">{tk('booking.summary_temple')}</span>
                  <span className="booking-summary-val">{templeName}</span>
                </div>
                <div className="booking-summary-row">
                  <span className="booking-summary-key">{tk('booking.summary_seva')}</span>
                  <span className="booking-summary-val">{service.name}</span>
                </div>
                <div className="booking-summary-row">
                  <span className="booking-summary-key">{tk('booking.summary_date')}</span>
                  <span className="booking-summary-val">
                    {selectedDate ? formatDisplayDate(selectedDate, lang) : tk('booking.not_selected')}
                  </span>
                </div>
                <div className="booking-summary-row">
                  <span className="booking-summary-key">{tk('booking.summary_slot')}</span>
                  <span className="booking-summary-val">{selectedSlot || tk('booking.not_selected')}</span>
                </div>
                <div className="booking-summary-row">
                  <span className="booking-summary-key">{tk('booking.summary_qty')}</span>
                  <span className="booking-summary-val">{qtyNum}</span>
                </div>

                <div className="booking-summary-total">
                  <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{tk('booking.summary_total')}</span>
                  <span className="booking-summary-total-amt">{formatInr(estimatedTotal)}</span>
                </div>
                <p className="field-hint" style={{ margin: 0 }}>
                  {tk('booking.display_total_note')}
                </p>
              </aside>
            </div>
          </>
        )}
      </div>

      <KovilAuthDialog
        open={authOpen}
        templeId={temple?.id}
        templeSlug={slugParam}
        templeName={templeName}
        contextNote={tk('auth.temple_scope_note') + (templeName ? ` ${templeName}` : '')}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => {
          setSubmitError('');
          setAuthJustCompleted(true);
        }}
      />
    </KovilLayout>
  );
}
