import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { AnimatedNumber, Button, KpiCard, StatusBadge } from '../../components/ui';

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
        amount: Number(svc.price),
        payment_mode: paymentMode === 'Split' ? `Split(C:${splitPay.Cash}/U:${splitPay.UPI}/Card:${splitPay.Card})` : paymentMode,
        status: 'confirmed',
      });
      if (timerStartRef.current) {
        const sec = ((Date.now() - timerStartRef.current) / 1000).toFixed(1);
        setLastTimingSec(sec);
        timerStartRef.current = null;
        setElapsedMs(0);
      }
      setReceipt(res.booking);
      setDevoteeName('');
      setDevoteePhone('');
      setGotra('');
      setNakshatra('');
      toast.push(`Counter Token ${res.booking.booking_code} issued!`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Booking failed', { tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  }

  if (!data) {
    return <div className="p-8 text-on-surface-variant">Loading Counter Shift Cockpit...</div>;
  }

  const { shiftSummary, services = [], darshan } = data;
  const selectedSvc = services.find((s) => String(s.id) === String(serviceId));

  return (
    <div className="flex flex-col gap-6 animate-page-enter">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-headline-lg text-on-surface">
              {lang === 'ta' ? 'கவுண்டர் ஷிப்ட் முகப்பு' : 'Counter Shift Cockpit'}
            </h1>
            {trainingMode && (
              <span className="px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container font-mono text-label-sm">
                ⏱ {(elapsedMs / 1000).toFixed(1)}s {lastTimingSec ? `(Last: ${lastTimingSec}s)` : '(<30s target)'}
              </span>
            )}
          </div>
          <p className="text-body-md text-on-surface-variant">
            Turbo &lt;30s Seva issuing, Split Payment, QR Token &amp; Day-Close Story
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTrainingMode((v) => !v)}
            className={`px-3 py-1.5 rounded-DEFAULT border text-label-md font-label ${
              trainingMode ? 'bg-tertiary-container border-tertiary text-on-tertiary-container' : 'bg-surface-container-lowest border-outline'
            }`}
          >
            {trainingMode ? 'Training Timer ON' : 'Training Timer OFF'}
          </button>
          <button
            type="button"
            onClick={() => setCrowdMode((v) => !v)}
            className={`px-3 py-1.5 rounded-DEFAULT border text-label-md font-label ${
              crowdMode ? 'bg-secondary text-on-secondary border-secondary' : 'bg-surface-container-lowest border-outline'
            }`}
          >
            {crowdMode ? 'Festival Crowd Mode ON' : 'Festival Crowd Mode'}
          </button>
          <Link to="/admin/counter" className="px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md">
            Full POS &amp; Day-Close
          </Link>
        </div>
      </div>

      {/* Shift KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-stagger">
        <KpiCard label="Shift Bookings Today" value={<AnimatedNumber value={shiftSummary.todayBookings} />} icon="point_of_sale" />
        <KpiCard label="Shift Collection" value={<AnimatedNumber value={shiftSummary.todayRevenue} formatter={formatINR} />} icon="payments" accent="success" />
        <KpiCard label="Live Queue Wait" value={`${darshan?.queue_wait_mins ?? 15} mins`} subtext={darshan?.darshan_status} icon="groups" />
        <KpiCard
          label="Day-Close Story"
          value={shiftSummary.dayClose ? shiftSummary.dayClose.status.toUpperCase() : 'SHIFT OPEN'}
          subtext={shiftSummary.dayClose ? `Closed at ${formatINR(shiftSummary.dayClose.actual_cash)}` : 'Ready for Day-Close reconciliation'}
          icon="lock_clock"
          to="/admin/counter"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Turbo Booking / Crowd Mode */}
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
          {crowdMode ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg text-primary-text">1-Tap Festival Crowd Mode</h2>
                <span className="text-label-sm text-on-surface-variant">Instant walk-in token</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {services.slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => { startTimerIfNeeded(); submitTurboBooking(null, s); }}
                    className="p-4 rounded-md border border-primary/30 bg-primary-container/30 hover:bg-primary-container text-left flex items-center justify-between gap-2 transition"
                  >
                    <div>
                      <div className="font-title text-title-md text-on-surface">{s.name}</div>
                      <div className="text-label-sm text-on-surface-variant">{s.category}</div>
                    </div>
                    <span className="font-mono font-bold text-primary-text">{formatINR(s.price)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form onSubmit={submitTurboBooking} className="flex flex-col gap-3.5">
              <h2 className="font-title text-title-lg">Turbo Counter Booking (&lt;30s)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Devotee Name *"
                  value={devoteeName}
                  onChange={(e) => { startTimerIfNeeded(); setDevoteeName(e.target.value); }}
                  className="px-3 py-2.5 rounded-DEFAULT border border-outline"
                  required
                />
                <input
                  type="text"
                  placeholder="WhatsApp Phone"
                  value={devoteePhone}
                  onChange={(e) => { startTimerIfNeeded(); setDevoteePhone(e.target.value); }}
                  className="px-3 py-2.5 rounded-DEFAULT border border-outline"
                />
                <input
                  type="text"
                  placeholder="Gotra"
                  value={gotra}
                  onChange={(e) => setGotra(e.target.value)}
                  className="px-3 py-2 rounded-DEFAULT border border-outline"
                />
                <input
                  type="text"
                  placeholder="Nakshatra"
                  value={nakshatra}
                  onChange={(e) => setNakshatra(e.target.value)}
                  className="px-3 py-2 rounded-DEFAULT border border-outline"
                />
              </div>

              <select
                value={serviceId}
                onChange={(e) => { startTimerIfNeeded(); setServiceId(e.target.value); }}
                className="px-3 py-2.5 rounded-DEFAULT border border-outline bg-surface-container-lowest"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {formatINR(s.price)}</option>
                ))}
              </select>

              <div className="flex flex-wrap gap-2">
                {['UPI', 'Cash', 'Card', 'Split'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMode(m)}
                    className={`px-3.5 py-2 rounded-DEFAULT border text-label-md font-label ${
                      paymentMode === m ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-low border-outline-variant'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {paymentMode === 'Split' && (
                <div className="grid grid-cols-3 gap-2 p-3 rounded bg-surface-container-low border border-outline-variant">
                  {['Cash', 'UPI', 'Card'].map((k) => (
                    <div key={k}>
                      <label className="text-label-sm text-on-surface-variant">{k}</label>
                      <input
                        type="number"
                        value={splitPay[k]}
                        onChange={(e) => setSplitPay({ ...splitPay, [k]: Number(e.target.value) })}
                        className="w-full px-2 py-1 rounded border border-outline font-mono"
                      />
                    </div>
                  ))}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" icon="bolt" disabled={submitting}>
                {submitting ? 'Issuing Token...' : `Confirm & Issue Token (${selectedSvc ? formatINR(selectedSvc.price) : ''})`}
              </Button>
            </form>
          )}
        </section>

        {/* Thermal + WhatsApp Receipt Card */}
        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Thermal &amp; WhatsApp Receipt Card</h2>
          {receipt ? (
            <div className="p-4 rounded-md border-2 border-dashed border-outline bg-warm-ivory font-mono text-body-md flex flex-col gap-2 animate-celebrate">
              <div className="text-center font-display text-title-lg font-sans">Sri Kapaleeshwarar Temple</div>
              <div className="text-center text-label-sm border-b border-outline-variant pb-2">COUNTER TOKEN &amp; QR RECEIPT</div>
              <div className="flex justify-between"><span>Code:</span><strong>{receipt.booking_code}</strong></div>
              <div className="flex justify-between"><span>Devotee:</span><span>{receipt.devotee_name}</span></div>
              <div className="flex justify-between"><span>Seva:</span><span>{receipt.service_name}</span></div>
              <div className="flex justify-between"><span>Amount:</span><strong>{formatINR(receipt.amount)}</strong></div>
              <div className="flex justify-between"><span>Mode:</span><span>{receipt.payment_mode}</span></div>
              {lastTimingSec && (
                <div className="text-center text-status-confirmed text-label-sm pt-1">
                  ⚡ Issued in {lastTimingSec}s
                </div>
              )}
              <div className="flex gap-2 pt-3 border-t border-outline-variant font-sans">
                <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print</Button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`🙏 Counter Seva Confirmed: ${receipt.booking_code} — ${receipt.service_name} (${formatINR(receipt.amount)})`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-DEFAULT bg-status-confirmed text-white text-label-md font-label"
                >
                  WhatsApp Receipt
                </a>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-on-surface-variant border border-dashed border-outline rounded-md">
              Complete a Turbo Booking to generate the thermal + WhatsApp receipt card.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
