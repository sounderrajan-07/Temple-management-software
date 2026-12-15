import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function CounterBookingPage() {
  const [devotees, setDevotees] = useState([]);
  const [services, setServices] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedDevotee, setSelectedDevotee] = useState({
    full_name: '',
    phone: '',
    gotra: '',
    nakshatra: '',
  });
  const [selectedService, setSelectedService] = useState(null);
  const [bookingDate, setBookingDate] = useState(new Date().toISOString().slice(0, 10));
  const [timeSlot, setTimeSlot] = useState('06:30 AM');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [sankalpaNotes, setSankalpaNotes] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.get('/devotees').then(setDevotees);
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

  const filteredDevotees = devotees.filter(
    (d) =>
      d.full_name.toLowerCase().includes(search.toLowerCase()) ||
      d.phone.includes(search) ||
      (d.gotra || '').toLowerCase().includes(search.toLowerCase())
  );

  async function handleConfirmBooking(e) {
    e.preventDefault();
    if (!selectedService || !selectedDevotee.full_name || !selectedDevotee.phone) return;
    setSubmitting(true);
    try {
      const res = await api.post('/bookings', {
        devotee_id: selectedDevotee.id || null,
        devotee_name: selectedDevotee.full_name,
        devotee_phone: selectedDevotee.phone,
        gotra: selectedDevotee.gotra,
        nakshatra: selectedDevotee.nakshatra,
        service_id: selectedService.id,
        service_name: selectedService.name,
        booking_date: bookingDate,
        time_slot: timeSlot,
        payment_mode: paymentMode,
        amount: selectedService.price,
        sankalpa_notes: sankalpaNotes,
      });
      setReceipt(res);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Fast Counter Booking</h1>
        <p className="text-body-md text-on-surface-variant">
          3-step counter POS with automatic Trust Ledger entry &amp; instant WhatsApp confirmation
        </p>
      </div>

      {receipt && (
        <div className="p-5 rounded-md bg-status-confirmed-bg border border-status-confirmed/30 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-title text-title-lg text-status-confirmed">
              Booking Confirmed — {receipt.booking.booking_code}
            </div>
            <p className="text-body-md text-on-surface mt-1">{receipt.notificationPreview}</p>
          </div>
          <div className="flex gap-2">
            <a
              href={`https://wa.me/${receipt.booking.devotee_phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                receipt.notificationPreview
              )}`}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 rounded-DEFAULT bg-status-confirmed text-white font-label text-label-md"
            >
              Send via WhatsApp
            </a>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 rounded-DEFAULT border border-outline bg-white font-label text-label-md"
            >
              Print Receipt
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleConfirmBooking} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Step 1: Search or Add Devotee */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-lg text-on-surface">Step 1: Search or Add Devotee</h2>
          <input
            type="text"
            placeholder="Search name, phone or gotra..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest text-body-md"
          />
          <div className="max-h-36 overflow-y-auto divide-y divide-outline-variant border border-outline-variant rounded-DEFAULT">
            {filteredDevotees.map((d) => (
              <button
                type="button"
                key={d.id}
                onClick={() => setSelectedDevotee(d)}
                className="w-full text-left px-3 py-2 hover:bg-primary-container/50 text-body-md flex justify-between"
              >
                <span className="font-medium">{d.full_name}</span>
                <span className="text-label-sm text-on-surface-variant">{d.gotra || d.phone}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-outline-variant">
            <input
              type="text"
              placeholder="Devotee Full Name *"
              value={selectedDevotee.full_name}
              onChange={(e) => setSelectedDevotee({ ...selectedDevotee, id: null, full_name: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="text"
              placeholder="Phone (+91...) *"
              value={selectedDevotee.phone}
              onChange={(e) => setSelectedDevotee({ ...selectedDevotee, phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Gotra"
                value={selectedDevotee.gotra || ''}
                onChange={(e) => setSelectedDevotee({ ...selectedDevotee, gotra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
              <input
                type="text"
                placeholder="Nakshatra"
                value={selectedDevotee.nakshatra || ''}
                onChange={(e) => setSelectedDevotee({ ...selectedDevotee, nakshatra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
          </div>
        </section>

        {/* Step 2: Select Pooja & Time Slot */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-lg text-on-surface">Step 2: Select Pooja / Seva &amp; Time Slot</h2>
          <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
            {services.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => {
                  setSelectedService(s);
                  const slots = Array.isArray(s.schedule_slots) ? s.schedule_slots : ['07:00 AM'];
                  setTimeSlot(slots[0] || '07:00 AM');
                }}
                className={`p-3 rounded-DEFAULT border text-left flex justify-between items-center ${
                  selectedService?.id === s.id
                    ? 'border-primary bg-primary-container text-on-primary-container'
                    : 'border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                <div>
                  <div className="font-label text-label-lg">{s.name}</div>
                  <div className="text-label-sm opacity-80">{s.category} • {s.duration_mins}m</div>
                </div>
                <div className="font-mono font-semibold">{formatINR(s.price)}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Date</label>
              <input
                type="date"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
            <div>
              <label className="block text-label-md text-on-surface-variant mb-1">Time Slot</label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
              >
                {(Array.isArray(selectedService?.schedule_slots)
                  ? selectedService.schedule_slots
                  : ['06:30 AM', '09:00 AM', '06:00 PM']
                ).map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Step 3: Payment Mode & Summary */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-3">
            <h2 className="font-title text-title-lg text-on-surface">Step 3: Payment Mode &amp; Summary</h2>
            <div className="grid grid-cols-3 gap-2">
              {['UPI', 'Cash', 'Card'].map((mode) => (
                <button
                  type="button"
                  key={mode}
                  onClick={() => setPaymentMode(mode)}
                  className={`py-2 rounded-DEFAULT border font-label text-label-md ${
                    paymentMode === mode
                      ? 'bg-secondary text-on-secondary border-secondary'
                      : 'border-outline-variant hover:bg-surface-container-low'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              placeholder="Sankalpa notes (family names, occasion...)"
              value={sankalpaNotes}
              onChange={(e) => setSankalpaNotes(e.target.value)}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-1.5 text-body-md">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Devotee</span>
                <span className="font-medium">{selectedDevotee.full_name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Seva</span>
                <span className="font-medium">{selectedService?.name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Slot</span>
                <span className="font-mono">{bookingDate} • {timeSlot}</span>
              </div>
              <div className="flex justify-between pt-2 mt-1 border-t border-outline-variant text-title-md">
                <span>Total Payable</span>
                <span className="font-mono text-primary-text">{formatINR(selectedService?.price || 0)}</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? 'Confirming...' : 'Confirm & Issue Receipt'}
          </button>
        </section>
      </form>
    </div>
  );
}
