import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function BookingCalendarPage() {
  const [bookings, setBookings] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [selected, setSelected] = useState(null);

  function load() {
    api.get(`/bookings?status=${statusFilter}`).then((rows) => {
      setBookings(rows);
      if (rows[0] && !selected) setSelected(rows[0]);
    });
  }

  useEffect(() => {
    load();
  }, [statusFilter]);

  async function updateStatus(id, status) {
    const updated = await api.patch(`/bookings/${id}/status`, { status });
    setSelected(updated);
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Booking Calendar</h1>
          <p className="text-body-md text-on-surface-variant">
            Manage scheduled poojas, priest assignments, sankalpa notes, and devotee reminders
          </p>
        </div>
        <div className="flex gap-2">
          {['all', 'confirmed', 'pending', 'completed', 'cancelled'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-full text-label-md capitalize ${
                statusFilter === st
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <div className="divide-y divide-outline-variant">
            {bookings.map((b) => (
              <button
                key={b.id}
                onClick={() => setSelected(b)}
                className={`w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-surface-container-low transition ${
                  selected?.id === b.id ? 'bg-primary-container/40' : ''
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-label-sm text-primary-text">{b.booking_code}</span>
                    <span className="font-title text-title-md text-on-surface">{b.service_name}</span>
                  </div>
                  <div className="text-body-md text-on-surface-variant mt-0.5">
                    {b.devotee_name} • {b.devotee_phone}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-label-md">
                    {new Date(b.booking_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} • {b.time_slot}
                  </div>
                  <span
                    className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm capitalize ${
                      b.status === 'confirmed' || b.status === 'completed'
                        ? 'bg-status-confirmed-bg text-status-confirmed'
                        : b.status === 'cancelled'
                        ? 'bg-status-cancelled-bg text-status-cancelled'
                        : 'bg-status-pending-bg text-status-pending'
                    }`}
                  >
                    {b.status}
                  </span>
                </div>
              </button>
            ))}
            {bookings.length === 0 && (
              <div className="p-8 text-center text-on-surface-variant">No bookings match this filter.</div>
            )}
          </div>
        </section>

        {/* Booking Detail Drawer */}
        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-5">
          {selected ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono text-label-sm text-primary-text">{selected.booking_code}</div>
                  <h2 className="font-display text-headline-md text-on-surface">{selected.service_name}</h2>
                </div>
                <div className="font-mono text-title-lg text-on-surface">{formatINR(selected.amount)}</div>
              </div>

              <div className="p-4 rounded-DEFAULT bg-surface-container-low border border-outline-variant grid grid-cols-2 gap-3 text-body-md">
                <div>
                  <div className="text-label-sm text-on-surface-variant">Devotee</div>
                  <div className="font-medium">{selected.devotee_name}</div>
                </div>
                <div>
                  <div className="text-label-sm text-on-surface-variant">Phone</div>
                  <div className="font-mono">{selected.devotee_phone}</div>
                </div>
                <div>
                  <div className="text-label-sm text-on-surface-variant">Gotra / Nakshatra</div>
                  <div>{selected.gotra || '—'} / {selected.nakshatra || '—'}</div>
                </div>
                <div>
                  <div className="text-label-sm text-on-surface-variant">Priest</div>
                  <div>{selected.priest_name}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-label-sm text-on-surface-variant">Sankalpa Notes</div>
                  <div>{selected.sankalpa_notes || 'Standard family sankalpa'}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => updateStatus(selected.id, 'completed')}
                  className="px-3.5 py-2 rounded-DEFAULT bg-status-confirmed text-white text-label-md"
                >
                  Mark Completed
                </button>
                <button
                  onClick={() => updateStatus(selected.id, 'confirmed')}
                  className="px-3.5 py-2 rounded-DEFAULT bg-primary text-on-primary text-label-md"
                >
                  Confirm
                </button>
                <button
                  onClick={() => updateStatus(selected.id, 'cancelled')}
                  className="px-3.5 py-2 rounded-DEFAULT border border-error text-error text-label-md"
                >
                  Cancel
                </button>
                <a
                  href={`https://wa.me/${(selected.devotee_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `Namaste ${selected.devotee_name}, reminder for your ${selected.service_name} (${selected.booking_code}) at ${selected.time_slot}.`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-low text-label-md"
                >
                  WhatsApp Reminder
                </a>
              </div>
            </div>
          ) : (
            <div className="text-on-surface-variant">Select a booking to view details.</div>
          )}
        </section>
      </div>
    </div>
  );
}
