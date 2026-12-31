import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { AnimatedNumber, Button, EmptyState, FormField, KpiCard, StatusBadge } from '../../components/ui';

export default function CounterHomePage() {
  const { lang } = useI18n();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [crowdMode, setCrowdMode] = useState(false);
  const [trainingMode, setTrainingMode] = useState(true);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastTimingSec, setLastTimingSec] = useState(null);
  const timerStartRef = useRef(null);

  const [devoteeName, setDevoteeName] = useState('');
  const [devoteePhone, setDevoteePhone] = useState('');
  const [gotra, setGotra] = useState('');
  const [nakshatra, setNakshatra] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [splitPay, setSplitPay] = useState({ Cash: 0, UPI: 0, Card: 0 });
  const [receipt, setReceipt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function load() {
    api.get('/counter/home').then((res) => {
      setData(res);
      if (res?.services?.[0] && !serviceId) {
        setServiceId(String(res.services[0].id));
      }
    }).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!trainingMode || !timerStartRef.current) return;
    const iv = setInterval(() => {
      setElapsedMs(Date.now() - timerStartRef.current);
    }, 100);
    return () => clearInterval(iv);
  }, [trainingMode, receipt]);

  function startTimerIfNeeded() {
    if (trainingMode && !timerStartRef.current) {
      timerStartRef.current = Date.now();
      setElapsedMs(0);
    }
  }

  async function submitTurboBooking(e, overrideSvc = null) {
    if (e) e.preventDefault();
    const svc = overrideSvc || data?.services?.find((s) => String(s.id) === String(serviceId));
    if (!svc) return;
    setSubmitting(true);
    try {
      const nameToUse = devoteeName.trim() || (crowdMode ? 'Walk-in Devotee' : '');
      if (!nameToUse) {
        toast.push('Devotee name is required', { tone: 'error' });
        return;
      }
      const res = await api.post('/bookings', {
        service_id: svc.id,
        service_name: svc.name,
        devotee_name: nameToUse,
        devotee_phone: devoteePhone || '+91 98400 00000',
        gotra,
        nakshatra,
        booking_date: new Date().toISOString().slice(0, 10),
        time_slot: 'Next Slot',
        quantity: 1,
        payment_mode: paymentMode === 'Split' ? `Split(C:${splitPay.Cash}/U:${splitPay.UPI}/Card:${splitPay.Card})` : paymentMode,
      });
      if (timerStartRef.current) {
        const sec = ((Date.now() - timerStartRef.current) / 1000).toFixed(1);
        setLastTimingSec(sec);
        timerStartRef.current = null;
        setElapsedMs(0);
      }
      const bk = res.booking;
      const amtLabel = bk?.amount !== undefined ? formatINR(bk.amount) : '';
      setReceipt(bk);
      setDevoteeName('');
      setDevoteePhone('');
      setGotra('');
      setNakshatra('');
      if (bk?.status === 'pending') {
        toast.push(
          `Booking ${bk.booking_code} saved (${amtLabel}) — pending payment verification.`,
          { tone: 'info' }
        );
      } else if (bk?.status === 'waitlist') {
        toast.push(`Booking ${bk.booking_code} added to waitlist.`, { tone: 'warning' });
      } else {
        toast.push(
          `Booking ${bk?.booking_code || ''} ${bk?.status || 'saved'}${amtLabel ? ` (${amtLabel})` : ''}.`,
          { tone: 'success' }
        );
      }
      load();
    } catch (err) {
      toast.push(err.message || 'Booking failed', { tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  }

  if (!data) {
    return <div className="p-8 text-text-secondary">Loading Counter Shift Cockpit…</div>;
  }

  const { shiftSummary, services = [], darshan } = data;
  const selectedSvc = services.find((s) => String(s.id) === String(serviceId));

  return (
    <div className="flex flex-col gap-6 animate-page-enter">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-serif text-subheading-accent text-accent-text">Fast counter seva</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-heading-lg text-ink">
              {lang === 'ta' ? 'கவுண்டர் ஷிப்ட் முகப்பு' : 'Counter Shift Cockpit'}
            </h1>
            {trainingMode && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-pill bg-status-review-bg text-status-review border border-status-review/30 tabular-nums text-label-sm font-semibold">
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">timer</span>
                {(elapsedMs / 1000).toFixed(1)}s {lastTimingSec ? `(Last: ${lastTimingSec}s)` : '(<30s target)'}
              </span>
            )}
          </div>
          <p className="text-body-md text-muted">
            Turbo &lt;30s Seva issuing, Split Payment, QR Token &amp; Shift Close Exception Queue
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={trainingMode}
            onClick={() => setTrainingMode((v) => !v)}
            className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-pill border text-label-md font-label transition-colors ${
              trainingMode ? 'bg-primary text-on-dark border-primary' : 'bg-surface border-border text-ink hover:bg-canvas'
            }`}
          >
            {trainingMode ? 'Training Timer ON' : 'Training Timer OFF'}
          </button>
          <button
            type="button"
            aria-pressed={crowdMode}
            onClick={() => setCrowdMode((v) => !v)}
            className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-pill border text-label-md font-label transition-colors ${
              crowdMode ? 'bg-status-pending-bg text-status-pending border-status-pending/40' : 'bg-surface border-border text-ink hover:bg-canvas'
            }`}
          >
            {crowdMode ? 'Festival Crowd Mode ON' : 'Festival Crowd Mode'}
          </button>
          <Link to="/admin/counter" className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-pill border border-border bg-surface text-ink text-label-md font-label hover:bg-canvas transition-colors">
            Full POS &amp; Shift Close
          </Link>
        </div>
      </div>

      {/* Shift KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-stagger">
        <KpiCard label="Shift Bookings Today" value={<AnimatedNumber value={shiftSummary.todayBookings} />} icon="point_of_sale" />
        <KpiCard label="Shift Collection" value={<AnimatedNumber value={shiftSummary.todayRevenue} formatter={formatINR} />} icon="payments" accent="success" />
        <KpiCard label="Live Queue Wait" value={`${darshan?.queue_wait_mins ?? 15} mins`} subtext={darshan?.darshan_status} icon="groups" />
        <KpiCard
          label="Shift Close Story"
          value={
            shiftSummary.dayClose
              ? shiftSummary.dayClose.status === 'pending_approval'
                ? 'NEEDS APPROVAL'
                : shiftSummary.dayClose.status.toUpperCase()
              : 'SHIFT OPEN'
          }
          subtext={
            shiftSummary.pendingExceptions > 0
              ? `${shiftSummary.pendingExceptions} variance exception(s) waiting for checker`
              : shiftSummary.dayClose
              ? `Counted ${formatINR(shiftSummary.dayClose.counted_cash)} • Variance ${formatINR(shiftSummary.dayClose.variance)}`
              : 'Ready for shift close reconciliation'
          }
          icon="lock_clock"
          accent={shiftSummary.pendingExceptions > 0 ? 'warning' : 'default'}
          to="/admin/counter"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Turbo Booking / Crowd Mode */}
        <section className="lg:col-span-7 bg-surface border border-border rounded-md p-5 shadow-card flex flex-col gap-4">
          {crowdMode ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg text-primary">1-Tap Festival Crowd Mode</h2>
                <span className="text-label-sm text-muted">Instant walk-in token</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {services.slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => { startTimerIfNeeded(); submitTurboBooking(null, s); }}
                    className="min-h-[44px] p-4 rounded-md border border-primary/30 bg-primary-container/30 hover:bg-primary-container text-left flex items-center justify-between gap-2 transition"
                  >
                    <div>
                      <div className="font-title text-title-md text-ink">{s.name}</div>
                      <div className="text-label-sm text-muted">{s.category}</div>
                    </div>
                    <span className="font-bold text-primary tabular-nums whitespace-nowrap">{formatINR(s.price)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form onSubmit={submitTurboBooking} className="flex flex-col gap-3.5">
              <h2 className="font-title text-title-lg">Turbo Counter Booking (&lt;30s)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Devotee Name" required>
                  <input
                    type="text"
                    placeholder="Devotee Name *"
                    value={devoteeName}
                    onChange={(e) => { startTimerIfNeeded(); setDevoteeName(e.target.value); }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2.5 rounded-sm border border-border bg-surface text-ink"
                    required
                  />
                </FormField>
                <FormField label="WhatsApp Phone">
                  <input
                    type="text"
                    placeholder="WhatsApp Phone"
                    value={devoteePhone}
                    onChange={(e) => { startTimerIfNeeded(); setDevoteePhone(e.target.value); }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2.5 rounded-sm border border-border bg-surface text-ink"
                  />
                </FormField>
                <FormField label="Gotra">
                  <input
                    type="text"
                    placeholder="Gotra"
                    value={gotra}
                    onChange={(e) => setGotra(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-sm border border-border bg-surface text-ink"
                  />
                </FormField>
                <FormField label="Nakshatra">
                  <input
                    type="text"
                    placeholder="Nakshatra"
                    value={nakshatra}
                    onChange={(e) => setNakshatra(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-sm border border-border bg-surface text-ink"
                  />
                </FormField>
              </div>

              <FormField label="Seva / Service">
                <select
                  value={serviceId}
                  onChange={(e) => { startTimerIfNeeded(); setServiceId(e.target.value); }}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2.5 rounded-sm border border-border bg-surface text-ink"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} — {formatINR(s.price)}</option>
                  ))}
                </select>
              </FormField>

              <div className="flex flex-wrap gap-2">
                {['UPI', 'Cash', 'Card', 'Split'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={paymentMode === m}
                    onClick={() => setPaymentMode(m)}
                    className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-pill border text-label-md font-label transition-colors whitespace-nowrap ${
                      paymentMode === m ? 'bg-primary text-on-dark border-primary' : 'bg-surface border-border text-ink hover:bg-canvas'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {paymentMode === 'Split' && (
                <div className="grid grid-cols-3 gap-2 p-3 rounded bg-canvas border border-border">
                  {['Cash', 'UPI', 'Card'].map((k) => {
                    const splitId = `counter-split-${k.toLowerCase()}`;
                    return (
                      <div key={k}>
                        <label htmlFor={splitId} className="text-label-sm text-muted">{k}</label>
                        <input
                          id={splitId}
                          type="number"
                          value={splitPay[k]}
                          onChange={(e) => setSplitPay({ ...splitPay, [k]: Number(e.target.value) })}
                          className="w-full min-h-[44px] sm:min-h-[36px] px-2 py-1 rounded border border-border tabular-nums"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" icon="bolt" disabled={submitting}>
                {submitting ? 'Saving Booking…' : `Create Booking (${selectedSvc ? formatINR(selectedSvc.price) : ''})`}
              </Button>
            </form>
          )}
        </section>

        {/* Thermal + WhatsApp Receipt Card */}
        <section className="lg:col-span-5 bg-surface border border-border rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Thermal &amp; WhatsApp Receipt Card</h2>
          {receipt ? (
            <div className="p-4 rounded-md border-2 border-dashed border-border bg-warm-ivory text-body-md flex flex-col gap-2 animate-celebrate">
              <div className="text-center font-display text-title-lg font-sans">Sri Kapaleeshwarar Temple</div>
              <div className="text-center text-label-sm border-b border-border pb-2">
                {receipt.status === 'pending'
                  ? 'PENDING BOOKING — AWAITING PAYMENT'
                  : receipt.status === 'waitlist'
                  ? 'WAITLIST BOOKING TOKEN'
                  : 'COUNTER TOKEN & QR RECEIPT'}
              </div>
              <div className="flex justify-between gap-2"><span>Code:</span><strong className="font-mono font-semibold">{receipt.booking_code}</strong></div>
              <div className="flex justify-between gap-2"><span>Status:</span><span className="capitalize font-medium">{receipt.status === 'pending' ? 'Pending payment' : receipt.status}</span></div>
              <div className="flex justify-between gap-2"><span>Devotee:</span><span>{receipt.devotee_name}</span></div>
              <div className="flex justify-between gap-2"><span>Seva:</span><span>{receipt.service_name}</span></div>
              <div className="flex justify-between gap-2"><span>Amount:</span><strong className="tabular-nums">{formatINR(receipt.amount)}</strong></div>
              <div className="flex justify-between gap-2"><span>Mode:</span><span>{receipt.payment_mode}</span></div>
              {lastTimingSec && (
                <div className="inline-flex items-center justify-center gap-1 text-status-confirmed text-label-sm pt-1 tabular-nums">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">bolt</span>
                  Saved in {lastTimingSec}s
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-3 border-t border-border font-sans">
                <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print</Button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    receipt.status === 'pending'
                      ? `🙏 Counter Seva Pending Payment: ${receipt.booking_code} — ${receipt.service_name} (${formatINR(receipt.amount)})`
                      : receipt.status === 'waitlist'
                      ? `🙏 Counter Seva Waitlisted: ${receipt.booking_code} — ${receipt.service_name}`
                      : `🙏 Counter Seva ${receipt.status}: ${receipt.booking_code} — ${receipt.service_name} (${formatINR(receipt.amount)})`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-pill bg-status-confirmed text-white text-label-md font-label"
                >
                  WhatsApp Receipt
                </a>
              </div>
            </div>
          ) : (
            <EmptyState
              title="No receipt generated yet"
              titleTa=""
              description="Complete a Turbo Booking on the left to generate the thermal + WhatsApp receipt card."
              icon="receipt_long"
            />
          )}
        </section>
      </div>
    </div>
  );
}
