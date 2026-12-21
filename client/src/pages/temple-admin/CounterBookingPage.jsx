import React, { useEffect, useState, useRef, useCallback } from 'react';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { Button, FormField, IstDateInput, Modal, StatusBadge } from '../../components/ui';

export default function CounterBookingPage() {
  const { t } = useI18n();
  const toast = useToast();
  const searchInputRef = useRef(null);
  const serviceSearchRef = useRef(null);

  const [modeTab, setModeTab] = useState('pos'); // 'pos' | 'dayclose'
  const [devotees, setDevotees] = useState([]);
  const [services, setServices] = useState([]);
  const [search, setSearch] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [favServiceIds, setFavServiceIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('templeos_fav_services') || '[]');
    } catch {
      return [];
    }
  });

  const [selectedDevotee, setSelectedDevotee] = useState({
    full_name: '',
    phone: '',
    gotra: '',
    nakshatra: '',
    rashi: '',
  });
  const [selectedService, setSelectedService] = useState(null);
  const [bookingDate, setBookingDate] = useState(new Date().toISOString().slice(0, 10));
  const [timeSlot, setTimeSlot] = useState('06:30 AM');
  const [slotAvailability, setSlotAvailability] = useState({ capacity: 10, slots: {} });
  const [quantity, setQuantity] = useState(1);
  const [familyNote, setFamilyNote] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [splitAmounts, setSplitAmounts] = useState({ Cash: 0, UPI: 0, Card: 0 });
  const [discountAmount, setDiscountAmount] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const [sankalpaNotes, setSankalpaNotes] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [printMode, setPrintMode] = useState('thermal'); // 'thermal' | 'a4'
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});
  const [advanceWindowDays, setAdvanceWindowDays] = useState(30);

  // Hold / Resume bills
  const [heldBills, setHeldBills] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('templeos_held_bills') || '[]');
    } catch {
      return [];
    }
  });

  // Barcode / QR lookup
  const [scanCode, setScanCode] = useState('');
  const [lookedUpBooking, setLookedUpBooking] = useState(null);

  // Day-Close state
  const [dayCloseDate, setDayCloseDate] = useState(new Date().toISOString().slice(0, 10));
  const [dayCloseData, setDayCloseData] = useState(null);
  const [countedCash, setCountedCash] = useState('');
  const [varianceNote, setVarianceNote] = useState('');

  useEffect(() => {
    api.get('/admin/config').then((cfg) => {
      const days = cfg?.temple?.booking_rules?.advance_window_days;
      if (days) setAdvanceWindowDays(Number(days));
    }).catch(() => {});
    api.get('/devotees').then(setDevotees).catch(() => {});
    api.get('/services').then((list) => {
      const active = list.filter((s) => s.is_active);
      setServices(active);
      if (active[0]) {
        setSelectedService(active[0]);
        const slots = Array.isArray(active[0].schedule_slots) ? active[0].schedule_slots : ['07:00 AM'];
        setTimeSlot(slots[0] || '07:00 AM');
      }
    });
  }, []);

  const loadSlotAvailability = useCallback(() => {
    if (!bookingDate || !selectedService) return;
    api
      .get(`/bookings/slot-availability?date=${bookingDate}&serviceId=${selectedService.id}`)
      .then(setSlotAvailability)
      .catch(() => {});
  }, [bookingDate, selectedService]);

  useEffect(() => {
    loadSlotAvailability();
  }, [loadSlotAvailability]);

  const loadDayClose = useCallback(() => {
    api
      .get(`/counter/day-close?date=${dayCloseDate}`)
      .then((res) => {
        setDayCloseData(res);
        if (res.dayClose) {
          setCountedCash(String(res.dayClose.counted_cash ?? res.expectedCash));
          setVarianceNote(res.dayClose.variance_note || '');
        } else {
          setCountedCash(String(res.expectedCash ?? 0));
          setVarianceNote('');
        }
      })
      .catch(() => {});
  }, [dayCloseDate]);

  useEffect(() => {
    if (modeTab === 'dayclose') loadDayClose();
  }, [modeTab, loadDayClose]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        serviceSearchRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('counter-pos-form')?.requestSubmit();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function toggleFav(id) {
    setFavServiceIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem('templeos_fav_services', JSON.stringify(next));
      return next;
    });
  }

  function holdCurrentBill() {
    const bill = {
      id: Date.now(),
      label: selectedDevotee.full_name || selectedService?.name || 'Draft Bill',
      selectedDevotee,
      selectedServiceId: selectedService?.id,
      bookingDate,
      timeSlot,
      quantity,
      paymentMode,
      sankalpaNotes,
    };
    const next = [bill, ...heldBills].slice(0, 6);
    setHeldBills(next);
    localStorage.setItem('templeos_held_bills', JSON.stringify(next));
    resetCounter();
    toast.push('Bill held for later', { tone: 'info' });
  }

  function resumeBill(bill) {
    setSelectedDevotee(bill.selectedDevotee || { full_name: '', phone: '', gotra: '', nakshatra: '', rashi: '' });
    const svc = services.find((s) => s.id === bill.selectedServiceId);
    if (svc) setSelectedService(svc);
    if (bill.bookingDate) setBookingDate(bill.bookingDate);
    if (bill.timeSlot) setTimeSlot(bill.timeSlot);
    if (bill.quantity) setQuantity(bill.quantity);
    if (bill.paymentMode) setPaymentMode(bill.paymentMode);
    setSankalpaNotes(bill.sankalpaNotes || '');
    const next = heldBills.filter((b) => b.id !== bill.id);
    setHeldBills(next);
    localStorage.setItem('templeos_held_bills', JSON.stringify(next));
    toast.push('Resumed held bill', { tone: 'success' });
  }

  async function handleBarcodeLookup(e) {
    e.preventDefault();
    if (!scanCode.trim()) return;
    try {
      const found = await api.get(`/bookings/lookup?code=${encodeURIComponent(scanCode.trim())}`);
      setLookedUpBooking(found);
      setScanCode('');
    } catch (err) {
      toast.push(err.message || 'Booking code not found', { tone: 'warning' });
    }
  }

  const filteredDevotees = devotees.filter(
    (d) =>
      d.full_name.toLowerCase().includes(search.toLowerCase()) ||
      d.phone.includes(search) ||
      (d.gotra || '').toLowerCase().includes(search.toLowerCase())
  );

  const sortedServices = [...services]
    .filter((s) => !serviceSearch.trim() || s.name.toLowerCase().includes(serviceSearch.toLowerCase()))
    .sort((a, b) => Number(favServiceIds.includes(b.id)) - Number(favServiceIds.includes(a.id)));

  const grossAmount = Number(selectedService?.price || 0) * Number(quantity || 1);
  const netPayable = Math.max(0, grossAmount - Number(discountAmount || 0));

  async function handleConfirmBooking(e) {
    e.preventDefault();
    const nextErr = {};
    if (!selectedDevotee.full_name.trim()) nextErr.full_name = 'Required';
    if (!selectedDevotee.phone.trim()) nextErr.phone = 'Required';
    if (!selectedService) nextErr.service = 'Select service';
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) {
      toast.push('Please select or enter devotee name & phone', { tone: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post('/bookings', {
        devotee_id: selectedDevotee.id || null,
        devotee_name: selectedDevotee.full_name.trim(),
        devotee_phone: selectedDevotee.phone.trim(),
        gotra: selectedDevotee.gotra,
        nakshatra: selectedDevotee.nakshatra,
        service_id: selectedService.id,
        service_name: selectedService.name,
        booking_date: bookingDate,
        time_slot: timeSlot,
        payment_mode: paymentMode,
        payment_split: paymentMode === 'Split' ? splitAmounts : null,
        amount: grossAmount,
        quantity,
        family_members: familyNote ? [familyNote] : [],
        discount_amount: Number(discountAmount || 0),
        discount_reason: discountReason,
        channel: 'counter',
        sankalpa_notes: sankalpaNotes,
      });
      setReceipt(res);
      loadSlotAvailability();
      toast.push(`Receipt ${res.booking.booking_code} issued`, { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Booking failed', { tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  }

  function resetCounter() {
    setReceipt(null);
    setSelectedDevotee({ full_name: '', phone: '', gotra: '', nakshatra: '', rashi: '' });
    setQuantity(1);
    setFamilyNote('');
    setDiscountAmount(0);
    setDiscountReason('');
    setSankalpaNotes('');
    setErrors({});
    searchInputRef.current?.focus();
  }

  async function handleLockDayClose(e) {
    e.preventDefault();
    if (!dayCloseData) return;
    try {
      await api.post('/counter/day-close', {
        date: dayCloseDate,
        counted_cash: Number(countedCash || 0),
        variance_note: varianceNote,
        expected_cash: dayCloseData.expectedCash,
        expected_upi: dayCloseData.expectedUpi,
        expected_card: dayCloseData.expectedCard,
      });
      toast.push('Counter day locked & audit-logged', { tone: 'success' });
      loadDayClose();
    } catch (err) {
      toast.push(err.message || 'Day-close failed', { tone: 'error' });
    }
  }

  async function handleReopenDayClose() {
    if (!dayCloseData?.dayClose) return;
    try {
      await api.post(`/counter/day-close/${dayCloseData.dayClose.id}/reopen`, {});
      toast.push('Day reopened by Finance approval', { tone: 'success' });
      loadDayClose();
    } catch (err) {
      toast.push(err.message || 'Finance approval required to reopen', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Top Bar: POS vs Day-Close + Barcode Lookup + Hold/Resume */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">{t('counter.title')}</h1>
          <p className="text-body-md text-on-surface-variant">{t('counter.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5">
            <button
              type="button"
              onClick={() => setModeTab('pos')}
              className={`px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
                modeTab === 'pos' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              Fast POS
            </button>
            <button
              type="button"
              onClick={() => setModeTab('dayclose')}
              className={`px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
                modeTab === 'dayclose' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              Day-Close
            </button>
          </div>

          <form onSubmit={handleBarcodeLookup} className="flex items-center gap-1">
            <input
              type="text"
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              placeholder="Scan / Code (BK-...)"
              className="min-h-[38px] w-40 px-2.5 py-1 rounded-DEFAULT border border-outline bg-surface-container-lowest font-mono text-label-md"
            />
            <Button type="submit" variant="outline" size="sm" icon="qr_code_scanner">
              Lookup
            </Button>
          </form>

          {modeTab === 'pos' && (
            <Button variant="outline" size="sm" icon="pause_circle" onClick={holdCurrentBill}>
              Hold Bill
            </Button>
          )}
        </div>
      </div>

      {/* Held Bills Bar */}
      {heldBills.length > 0 && modeTab === 'pos' && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-DEFAULT bg-tertiary-container/60 border border-tertiary/30 print:hidden">
          <span className="text-label-sm font-label font-semibold text-on-tertiary-container">Held Bills:</span>
          {heldBills.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => resumeBill(b)}
              className="px-2.5 py-1 rounded-full bg-surface-container-lowest border border-outline text-label-sm font-label hover:bg-primary-container"
            >
              Resume: {b.label}
            </button>
          ))}
        </div>
      )}

      {/* Printable Receipt Card (Thermal 80mm or A4) */}
      {receipt && (
        <div
          className={`p-5 rounded-md bg-status-confirmed-bg border border-status-confirmed/30 shadow-card flex flex-col gap-4 ${
            printMode === 'thermal' ? 'print:max-w-[80mm] print:text-xs' : 'print:w-full'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <StatusBadge status={receipt.booking.status} />
                <span className="font-mono text-title-lg font-bold text-status-confirmed">
                  {receipt.booking.booking_code}
                </span>
              </div>
              <div className="text-body-md text-on-surface mt-1">
                <strong>{receipt.receiptMeta?.templeName}</strong> ({receipt.receiptMeta?.templeNameLocal}) •{' '}
                {receipt.booking.service_name} × {receipt.booking.quantity || 1} — {formatINR(receipt.booking.amount)}
              </div>
              <p className="text-label-md text-on-surface-variant mt-0.5">{receipt.notificationPreview}</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button
                variant="outline"
                size="sm"
                icon="receipt"
                onClick={() => {
                  setPrintMode('thermal');
                  setTimeout(() => window.print(), 50);
                }}
              >
                Thermal 80mm
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon="print"
                onClick={() => {
                  setPrintMode('a4');
                  setTimeout(() => window.print(), 50);
                }}
              >
                A4 Receipt
              </Button>
              <a
                href={`https://wa.me/${receipt.booking.devotee_phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                  receipt.notificationPreview
                )}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-DEFAULT bg-status-confirmed text-white font-label text-label-md font-semibold"
              >
                <span className="material-symbols-outlined text-[16px]">chat</span>
                WhatsApp
              </a>
              <Button variant="ghost" size="sm" icon="add" onClick={resetCounter}>
                {t('counter.new_booking')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {modeTab === 'pos' ? (
        <form id="counter-pos-form" onSubmit={handleConfirmBooking} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 print:hidden">
          {/* Step 1: Recent / Repeat Devotees + Quick Add */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 sm:p-5 shadow-card flex flex-col gap-3">
            <h2 className="font-title text-title-lg text-on-surface">{t('counter.step1')}</h2>

            {/* 1-Tap Repeat Devotee Chips */}
            <div className="flex flex-wrap gap-1.5">
              {devotees.slice(0, 4).map((d) => (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => {
                    setSelectedDevotee(d);
                    setErrors((prev) => ({ ...prev, full_name: undefined, phone: undefined }));
                  }}
                  className={`px-2.5 py-1.5 rounded-full text-label-sm font-label border transition-colors ${
                    selectedDevotee.id === d.id
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-low border-outline-variant text-on-surface hover:bg-primary-container/50'
                  }`}
                >
                  {d.full_name.split(' ')[0]} • {d.phone.slice(-4)}
                </button>
              ))}
            </div>

            <input
              ref={searchInputRef}
              type="text"
              placeholder={t('counter.search_devotee')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
            />
            <div className="max-h-32 overflow-y-auto divide-y divide-outline-variant border border-outline-variant rounded-DEFAULT">
              {filteredDevotees.map((d) => (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => {
                    setSelectedDevotee(d);
                    setErrors((prev) => ({ ...prev, full_name: undefined, phone: undefined }));
                  }}
                  className={`w-full min-h-[42px] text-left px-3 py-1.5 hover:bg-primary-container/50 text-body-md flex items-center justify-between gap-2 ${
                    selectedDevotee.id === d.id ? 'bg-primary-container/60' : ''
                  }`}
                >
                  <span className="font-medium truncate">{d.full_name}</span>
                  <span className="text-label-sm text-on-surface-variant shrink-0">{d.phone}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-outline-variant">
              <FormField label={t('counter.full_name')} required error={errors.full_name}>
                <input
                  type="text"
                  value={selectedDevotee.full_name}
                  onChange={(e) => setSelectedDevotee({ ...selectedDevotee, id: null, full_name: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                  required
                />
              </FormField>
              <FormField label={t('counter.phone')} required error={errors.phone}>
                <input
                  type="tel"
                  value={selectedDevotee.phone}
                  onChange={(e) => setSelectedDevotee({ ...selectedDevotee, phone: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                  required
                />
              </FormField>
              <div className="grid grid-cols-3 gap-2">
                <FormField label={t('counter.gotra')}>
                  <input
                    type="text"
                    value={selectedDevotee.gotra || ''}
                    onChange={(e) => setSelectedDevotee({ ...selectedDevotee, gotra: e.target.value })}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
                  />
                </FormField>
                <FormField label={t('counter.nakshatra')}>
                  <input
                    type="text"
                    value={selectedDevotee.nakshatra || ''}
                    onChange={(e) => setSelectedDevotee({ ...selectedDevotee, nakshatra: e.target.value })}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
                  />
                </FormField>
                <FormField label="Rashi">
                  <input
                    type="text"
                    value={selectedDevotee.rashi || ''}
                    onChange={(e) => setSelectedDevotee({ ...selectedDevotee, rashi: e.target.value })}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
                  />
                </FormField>
              </div>
            </div>
          </section>

          {/* Step 2: Favourites + Service Grid + Live Slot Capacity */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 sm:p-5 shadow-card flex flex-col gap-3">
            <h2 className="font-title text-title-lg text-on-surface">{t('counter.step2')}</h2>
            <input
              ref={serviceSearchRef}
              type="text"
              placeholder="Filter pooja / seva (F4)..."
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
            />
            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
              {sortedServices.map((s) => {
                const active = selectedService?.id === s.id;
                const isFav = favServiceIds.includes(s.id);
                return (
                  <div
                    key={s.id}
                    className={`min-h-[48px] p-2.5 rounded-DEFAULT border flex justify-between items-center gap-2 transition-colors ${
                      active
                        ? 'border-primary bg-primary text-on-primary shadow-sm'
                        : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFav(s.id)}
                      className={`p-1 rounded shrink-0 ${isFav ? 'text-tertiary' : active ? 'text-on-primary/70' : 'text-on-surface-variant'}`}
                      title="Toggle favourite"
                    >
                      <span className="material-symbols-outlined text-[18px]">{isFav ? 'star' : 'star_border'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedService(s);
                        const slots = Array.isArray(s.schedule_slots) ? s.schedule_slots : ['07:00 AM'];
                        setTimeSlot(slots[0] || '07:00 AM');
                      }}
                      className="flex-1 text-left flex justify-between items-center gap-2 min-w-0"
                    >
                      <div className="min-w-0">
                        <div className="font-label text-label-md font-semibold truncate">{s.name}</div>
                        <div className={`text-label-sm ${active ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                          {s.category} • {s.duration_mins}m
                        </div>
                      </div>
                      <span className="font-mono font-semibold shrink-0">{formatINR(s.price)}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-outline-variant">
              <IstDateInput
                label={t('counter.date')}
                value={bookingDate}
                min={new Date().toISOString().slice(0, 10)}
                max={new Date(Date.now() + advanceWindowDays * 86400000).toISOString().slice(0, 10)}
                onChange={(e) => setBookingDate(e.target.value)}
                required
              />
              <FormField label="Slot & Live Capacity">
                <select
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
                >
                  {(Array.isArray(selectedService?.schedule_slots)
                    ? selectedService.schedule_slots
                    : ['06:30 AM', '09:00 AM', '06:00 PM']
                  ).map((slot) => {
                    const booked = slotAvailability.slots?.[slot] || 0;
                    const cap = slotAvailability.capacity || 10;
                    return (
                      <option key={slot} value={slot}>
                        {slot} ({booked}/{cap} booked)
                      </option>
                    );
                  })}
                </select>
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <FormField label="Quantity">
                <div className="flex items-center border border-outline rounded-DEFAULT overflow-hidden min-h-[44px]">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="px-3 py-2 bg-surface-container-low hover:bg-surface-container font-bold"
                  >
                    −
                  </button>
                  <span className="flex-1 text-center font-mono font-semibold">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => q + 1)}
                    className="px-3 py-2 bg-surface-container-low hover:bg-surface-container font-bold"
                  >
                    +
                  </button>
                </div>
              </FormField>
              <FormField label="Family Members">
                <input
                  type="text"
                  placeholder="Optional names..."
                  value={familyNote}
                  onChange={(e) => setFamilyNote(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline text-label-md"
                />
              </FormField>
            </div>
          </section>

          {/* Step 3: Payment (incl Split & Discount) + Confirm */}
          <section className="md:col-span-2 xl:col-span-1 bg-surface-container-lowest border border-outline-variant rounded-md p-4 sm:p-5 shadow-card flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-3">
              <h2 className="font-title text-title-lg text-on-surface">{t('counter.step3')}</h2>

              <FormField label={t('counter.payment_mode')}>
                <div className="grid grid-cols-4 gap-1.5">
                  {['UPI', 'Cash', 'Card', 'Split'].map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      onClick={() => setPaymentMode(mode)}
                      className={`min-h-[44px] py-2 rounded-DEFAULT border font-label text-label-md font-semibold transition-colors ${
                        paymentMode === mode
                          ? 'bg-secondary text-on-secondary border-secondary shadow-sm'
                          : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </FormField>

              {paymentMode === 'Split' && (
                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  {['Cash', 'UPI', 'Card'].map((k) => (
                    <FormField key={k} label={`${k} (₹)`}>
                      <input
                        type="number"
                        min="0"
                        value={splitAmounts[k]}
                        onChange={(e) => setSplitAmounts({ ...splitAmounts, [k]: Number(e.target.value) })}
                        className="w-full min-h-[36px] px-2 py-1 rounded border border-outline bg-surface-container-lowest font-mono text-label-md"
                      />
                    </FormField>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <FormField label="Discount / Waiver (₹)">
                  <input
                    type="number"
                    min="0"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-DEFAULT border border-outline font-mono"
                  />
                </FormField>
                <FormField label="Reason">
                  <input
                    type="text"
                    placeholder="Trustee waiver..."
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
                  />
                </FormField>
              </div>

              <FormField label={t('counter.sankalpa_notes')}>
                <textarea
                  rows={2}
                  value={sankalpaNotes}
                  onChange={(e) => setSankalpaNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
                />
              </FormField>

              <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-1.5 text-body-md">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">{t('counter.devotee_label')}</span>
                  <span className="font-medium">{selectedDevotee.full_name || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">{t('counter.seva_label')}</span>
                  <span className="font-medium">{selectedService?.name || '—'} × {quantity}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-outline-variant text-title-md">
                  <span className="font-semibold">{t('counter.total_payable')}</span>
                  <span className="font-mono font-bold text-primary text-title-lg">{formatINR(netPayable)}</span>
                </div>
              </div>
            </div>

            <Button type="submit" variant="primary" size="touch" icon="check_circle" disabled={submitting} className="w-full">
              {submitting ? t('counter.confirming') : t('counter.confirm_cta')}
            </Button>
          </section>
        </form>
      ) : (
        /* Day-Close Reconciliation Screen */
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-card max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant mb-5">
            <div>
              <h2 className="font-title text-title-lg text-on-surface">Counter Day-Close &amp; Cash Drawer</h2>
              <p className="text-body-md text-on-surface-variant">
                Reconcile expected bookings + donations against physical cash drawer
              </p>
            </div>
            <input
              type="date"
              value={dayCloseDate}
              onChange={(e) => setDayCloseDate(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-DEFAULT border border-outline font-mono"
            />
          </div>

          {dayCloseData && (
            <form onSubmit={handleLockDayClose} className="flex flex-col gap-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  <div className="text-label-sm text-on-surface-variant">Expected Cash</div>
                  <div className="font-mono text-title-lg font-bold text-on-surface mt-1">{formatINR(dayCloseData.expectedCash)}</div>
                </div>
                <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  <div className="text-label-sm text-on-surface-variant">Expected UPI</div>
                  <div className="font-mono text-title-lg font-bold text-on-surface mt-1">{formatINR(dayCloseData.expectedUpi)}</div>
                </div>
                <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  <div className="text-label-sm text-on-surface-variant">Expected Card</div>
                  <div className="font-mono text-title-lg font-bold text-on-surface mt-1">{formatINR(dayCloseData.expectedCard)}</div>
                </div>
                <div className="p-3.5 rounded-DEFAULT bg-primary-container border border-primary/30">
                  <div className="text-label-sm text-on-primary-container">Total Expected</div>
                  <div className="font-mono text-title-lg font-bold text-on-primary-container mt-1">{formatINR(dayCloseData.totalExpected)}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Counted Physical Cash (₹)">
                  <input
                    type="number"
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    disabled={dayCloseData.dayClose?.status === 'locked'}
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline font-mono"
                  />
                </FormField>
                <FormField label="Cash Variance">
                  <div className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline-variant bg-surface-container-low font-mono font-bold flex items-center">
                    {formatINR(Number(countedCash || 0) - Number(dayCloseData.expectedCash || 0))}
                  </div>
                </FormField>
                <FormField label="Variance / Closing Note" className="sm:col-span-2">
                  <input
                    type="text"
                    value={varianceNote}
                    onChange={(e) => setVarianceNote(e.target.value)}
                    disabled={dayCloseData.dayClose?.status === 'locked'}
                    placeholder="Optional note on drawer count..."
                    className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant">
                {dayCloseData.dayClose?.status === 'locked' ? (
                  <>
                    <StatusBadge status="completed" label={`Day Locked by ${dayCloseData.dayClose.user_email}`} />
                    <Button variant="outline" size="md" icon="lock_open" onClick={handleReopenDayClose}>
                      Reopen Day (Finance Approval)
                    </Button>
                  </>
                ) : (
                  <Button type="submit" variant="primary" size="lg" icon="lock">
                    Confirm &amp; Lock Day
                  </Button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      <Modal open={Boolean(lookedUpBooking)} onClose={() => setLookedUpBooking(null)} title="Booking Lookup">
        {lookedUpBooking && (
          <div className="flex flex-col gap-2.5 text-body-md">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-primary">{lookedUpBooking.booking_code}</span>
              <StatusBadge status={lookedUpBooking.status} />
            </div>
            <div><strong>Service:</strong> {lookedUpBooking.service_name} (×{lookedUpBooking.quantity || 1})</div>
            <div><strong>Devotee:</strong> {lookedUpBooking.devotee_name} ({lookedUpBooking.devotee_phone})</div>
            <div><strong>Slot:</strong> {new Date(lookedUpBooking.booking_date).toLocaleDateString('en-IN')} • {lookedUpBooking.time_slot}</div>
            <div><strong>Amount:</strong> {formatINR(lookedUpBooking.amount)} ({lookedUpBooking.payment_mode})</div>
          </div>
        )}
      </Modal>
    </div>
  );
}
