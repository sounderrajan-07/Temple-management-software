import React, { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, Drawer, EmptyState, FormField, Modal, StatusBadge } from '../../components/ui';

export default function BookingCalendarPage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [bookings, setBookings] = useState([]);
  const [services, setServices] = useState([]);
  const [viewMode, setViewMode] = useState('register'); // 'register' | 'calendar' | 'pending_queue'
  const [calGranularity, setCalGranularity] = useState('week'); // 'day' | 'week' | 'month'

  // Filters
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'all');
  const [dateFilter, setDateFilter] = useState(() => searchParams.get('date') || '');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [priestFilter, setPriestFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [q, setQ] = useState(() => searchParams.get('q') || '');

  // Selection, Drawer & Modals
  const [selectedIds, setSelectedIds] = useState([]);
  const [drawerBooking, setDrawerBooking] = useState(null);
  const [rescheduleForm, setRescheduleForm] = useState({ booking_date: '', time_slot: '' });
  const [priestDraft, setPriestDraft] = useState('');
  const [cancelModal, setCancelModal] = useState(false);
  const [refundForm, setRefundForm] = useState({ refund_amount: 0, refund_reason: '' });

  useEffect(() => {
    const s = searchParams.get('status');
    const d = searchParams.get('date');
    const queryStr = searchParams.get('q');
    if (s) setStatusFilter(s);
    if (d === 'today') setDateFilter(new Date().toISOString().slice(0, 10));
    if (queryStr !== null) setQ(queryStr);
  }, [searchParams]);

  function load() {
    api.get('/bookings?status=all').then(setBookings).catch(() => {});
    api.get('/services').then(setServices).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  const priests = useMemo(
    () => Array.from(new Set(bookings.map((b) => b.priest_name).filter(Boolean))),
    [bookings]
  );

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (viewMode === 'pending_queue' && b.status !== 'pending') return false;
      if (viewMode !== 'pending_queue' && statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (dateFilter) {
        const bDate = new Date(b.booking_date).toISOString().slice(0, 10);
        if (bDate !== dateFilter) return false;
      }
      if (serviceFilter !== 'all' && b.service_name !== serviceFilter) return false;
      if (priestFilter !== 'all' && b.priest_name !== priestFilter) return false;
      if (paymentFilter !== 'all' && b.payment_mode !== paymentFilter) return false;
      if (channelFilter !== 'all' && (b.channel || 'counter') !== channelFilter) return false;
      if (q.trim()) {
        const needle = q.trim().toLowerCase();
        const hay = `${b.booking_code} ${b.devotee_name} ${b.devotee_phone} ${b.service_name}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [bookings, viewMode, statusFilter, dateFilter, serviceFilter, priestFilter, paymentFilter, channelFilter, q]);

  const pendingCount = useMemo(() => bookings.filter((b) => b.status === 'pending').length, [bookings]);
  const hasActiveFilters = Boolean(
    dateFilter ||
      q.trim() ||
      statusFilter !== 'all' ||
      serviceFilter !== 'all' ||
      priestFilter !== 'all' ||
      paymentFilter !== 'all' ||
      channelFilter !== 'all'
  );

  function clearFilters() {
    setDateFilter('');
    setStatusFilter('all');
    setServiceFilter('all');
    setPriestFilter('all');
    setPaymentFilter('all');
    setChannelFilter('all');
    setQ('');
  }

  function openDrawer(b) {
    setDrawerBooking(b);
    setRescheduleForm({
      booking_date: new Date(b.booking_date).toISOString().slice(0, 10),
      time_slot: b.time_slot,
    });
    setPriestDraft(b.priest_name || '');
    setRefundForm({ refund_amount: b.amount || 0, refund_reason: '' });
  }

  async function updateStatus(id, status, extra = {}) {
    try {
      const updated = await api.patch(`/bookings/${id}/status`, { status, ...extra });
      if (drawerBooking?.id === id) setDrawerBooking(updated);
      toast.push(
        updated.waitlistNotified
          ? `Booking ${status} • Waitlist ${updated.waitlistNotified} notified`
          : `Booking marked as ${status}`,
        { tone: 'success' }
      );
      load();
    } catch (err) {
      toast.push(err.message || 'Update failed', { tone: 'error' });
    }
  }

  async function handleReschedule(e) {
    e.preventDefault();
    if (!drawerBooking) return;
    try {
      const updated = await api.patch(`/bookings/${drawerBooking.id}/reschedule`, rescheduleForm);
      setDrawerBooking(updated);
      toast.push('Booking rescheduled', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Reschedule failed', { tone: 'error' });
    }
  }

  async function handleAssignPriest() {
    if (!drawerBooking || !priestDraft.trim()) return;
    try {
      const updated = await api.patch(`/bookings/${drawerBooking.id}/assign-priest`, { priest_name: priestDraft.trim() });
      setDrawerBooking(updated);
      if (updated.conflictWarning) {
        toast.push(updated.conflictWarning, { tone: 'warning', duration: 6000 });
      } else {
        toast.push('Priest assigned', { tone: 'success' });
      }
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to assign priest', { tone: 'error' });
    }
  }

  async function handleSendReminder(id) {
    try {
      const res = await api.post(`/bookings/${id}/remind`, {});
      if (res.skipped) toast.push(res.reason, { tone: 'warning' });
      else toast.push('Reminder sent via WhatsApp', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Reminder failed', { tone: 'error' });
    }
  }

  async function handleBulkAction(action) {
    if (!selectedIds.length) return;
    try {
      await api.post('/bookings/bulk', { ids: selectedIds, action });
      toast.push(`Updated ${selectedIds.length} bookings to ${action}`, { tone: 'success' });
      setSelectedIds([]);
      load();
    } catch (err) {
      toast.push(err.message || 'Bulk action failed', { tone: 'error' });
    }
  }

  // Group bookings by date for Calendar view
  const groupedByDate = useMemo(() => {
    const map = {};
    for (const b of filteredBookings) {
      const d = new Date(b.booking_date).toISOString().slice(0, 10);
      if (!map[d]) map[d] = [];
      map[d].push(b);
    }
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredBookings]);

  return (
    <div className="flex flex-col gap-5 min-w-0">
      {/* Header & View Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Bookings &amp; Schedule</h1>
          <p className="text-body-md text-on-surface-variant">
            Calendar, register table, waitlist, priest assignments, and online payment queue ({filteredBookings.length} shown)
          </p>
        </div>
        <div className="inline-flex flex-wrap max-w-full rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5">
          {[
            { id: 'register', label: 'Register Table' },
            { id: 'calendar', label: 'Calendar View' },
            { id: 'pending_queue', label: `Online Pending (${pendingCount})` },
          ].map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setViewMode(v.id)}
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold ${
                viewMode === v.id ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters Bar */}
      <section className="bg-surface border border-border rounded-md p-3.5 shadow-card flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          aria-label="Search bookings by code, devotee, or phone"
          placeholder="Search code, devotee, phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-sm border border-outline bg-surface text-label-md w-full sm:w-64"
        />
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-sm border border-outline bg-surface text-label-md tabular-nums"
        />
        <select
          aria-label="Filter by booking status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
        >
          <option value="all">All Statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="waitlist">Waitlist</option>
          <option value="no_show">No-Show</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select
          aria-label="Filter by pooja or seva"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
        >
          <option value="all">All Poojas</option>
          {services.map((s) => (
            <option key={s.id} value={s.name}>{s.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter by priest"
          value={priestFilter}
          onChange={(e) => setPriestFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
        >
          <option value="all">All Priests</option>
          {priests.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Filter by payment mode"
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
        >
          <option value="all">All Modes</option>
          <option value="UPI">UPI</option>
          <option value="Cash">Cash</option>
          <option value="Card">Card</option>
          <option value="Split">Split</option>
        </select>
        <select
          aria-label="Filter by booking channel"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
        >
          <option value="all">All Channels</option>
          <option value="counter">Counter</option>
          <option value="online">Online</option>
          <option value="mobile">Mobile</option>
        </select>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear
          </Button>
        )}
      </section>

      {/* Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="px-4 py-2.5 rounded-md bg-primary-container border border-primary/30 flex flex-wrap items-center justify-between gap-2">
          <span className="font-label text-label-md font-semibold text-on-primary-container">
            {selectedIds.length} bookings selected
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={() => handleBulkAction('confirmed')}>Confirm Selected</Button>
            <Button size="sm" variant="outline" onClick={() => handleBulkAction('completed')}>Mark Completed</Button>
            <Button size="sm" variant="danger" onClick={() => handleBulkAction('cancelled')}>Cancel Selected</Button>
          </div>
        </div>
      )}

      {viewMode === 'calendar' ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-lg">Schedule Calendar</h2>
            <div className="flex gap-1">
              {['day', 'week', 'month'].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setCalGranularity(g)}
                  className={`min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded text-label-sm capitalize ${
                    calGranularity === g ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
          {groupedByDate.length === 0 ? (
            <EmptyState
              icon="event_busy"
              title="No bookings in this schedule"
              description="No bookings match the current filters. Adjust or clear the filters to see scheduled poojas."
              actionLabel={hasActiveFilters ? 'Clear filters' : undefined}
              onAction={hasActiveFilters ? clearFilters : undefined}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {groupedByDate.slice(0, calGranularity === 'day' ? 1 : calGranularity === 'week' ? 7 : 31).map(([date, list]) => (
                <div key={date} className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-2">
                  <div className="tabular-nums font-bold text-label-md text-primary border-b border-outline-variant pb-1.5">
                    {new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })} ({list.length})
                  </div>
                  {list.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => openDrawer(b)}
                      className="text-left p-2 rounded bg-surface-container-lowest border border-outline-variant hover:border-primary/50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-label text-label-md font-semibold truncate">{b.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant truncate">{b.time_slot} • {b.devotee_name}</div>
                      </div>
                      <StatusBadge status={b.status} />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="w-full max-w-full min-w-0 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
          {filteredBookings.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon="event_busy"
                title="No bookings match this filter"
                description="Adjust or clear the filters above to find scheduled poojas and devotees."
                actionLabel={hasActiveFilters ? 'Clear filters' : undefined}
                onAction={hasActiveFilters ? clearFilters : undefined}
              />
            </div>
          ) : (
            <div
              role="region"
              aria-label="Scrollable bookings register"
              tabIndex={0}
              className="overflow-x-auto w-full max-w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
            >
              <table className="w-full min-w-[980px] text-left text-body-md">
                <thead className="bg-surface-container text-label-md text-on-surface-variant border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all bookings matching filters"
                        checked={filteredBookings.length > 0 && selectedIds.length === filteredBookings.length}
                        onChange={(e) => setSelectedIds(e.target.checked ? filteredBookings.map((b) => b.id) : [])}
                      />
                    </th>
                    <th className="px-4 py-3 whitespace-nowrap">Code</th>
                    <th className="px-4 py-3 min-w-[220px]">Pooja / Devotee</th>
                    <th className="px-4 py-3 whitespace-nowrap">Date &amp; Slot</th>
                    <th className="px-4 py-3 whitespace-nowrap">Priest</th>
                    <th className="px-4 py-3 whitespace-nowrap">Amount</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {filteredBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-primary-container/20">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select booking ${b.booking_code}`}
                          checked={selectedIds.includes(b.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, b.id] : prev.filter((x) => x !== b.id)
                            )
                          }
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-label-sm font-semibold text-primary whitespace-nowrap">
                        {b.booking_code}
                      </td>
                      <td className="px-4 py-3 min-w-[220px]">
                        <div className="font-medium text-on-surface">{b.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant">{b.devotee_name} • {b.devotee_phone}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-label-md whitespace-nowrap">
                        {new Date(b.booking_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} • {b.time_slot}
                      </td>
                      <td className="px-4 py-3 text-label-md whitespace-nowrap">{b.priest_name}</td>
                      <td className="px-4 py-3 tabular-nums font-semibold whitespace-nowrap">
                        {formatINR(b.amount)} <span className="text-label-sm font-normal text-on-surface-variant">({b.payment_mode})</span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={b.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          {b.status === 'pending' && (
                            <Button size="sm" variant="primary" onClick={() => updateStatus(b.id, 'confirmed')}>
                              Confirm Offline-Paid
                            </Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => openDrawer(b)}>
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Detail Drawer */}
      <Drawer
        open={Boolean(drawerBooking)}
        onClose={() => setDrawerBooking(null)}
        title={drawerBooking ? `${drawerBooking.booking_code} — ${drawerBooking.service_name}` : ''}
      >
        {drawerBooking && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={drawerBooking.status} />
              <span className="tabular-nums font-bold text-primary text-title-lg">{formatINR(drawerBooking.amount)}</span>
            </div>

            <div className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md flex flex-col gap-1">
              <div><strong>Devotee:</strong> {drawerBooking.devotee_name} ({drawerBooking.devotee_phone})</div>
              <div><strong>Gotra / Nakshatra:</strong> {drawerBooking.gotra || '—'} / {drawerBooking.nakshatra || '—'}</div>
              <div><strong>Channel / Mode:</strong> {drawerBooking.channel || 'counter'} • {drawerBooking.payment_mode}</div>
              {drawerBooking.sankalpa_notes && <div><strong>Sankalpa:</strong> {drawerBooking.sankalpa_notes}</div>}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => updateStatus(drawerBooking.id, 'confirmed')}>Confirm</Button>
              <Button size="sm" variant="secondary" onClick={() => updateStatus(drawerBooking.id, 'completed')}>Completed</Button>
              <Button size="sm" variant="outline" onClick={() => updateStatus(drawerBooking.id, 'no_show')}>No-Show</Button>
              <Button size="sm" variant="outline" icon="sms" onClick={() => handleSendReminder(drawerBooking.id)}>Remind</Button>
              <Button size="sm" variant="danger" onClick={() => setCancelModal(true)}>Cancel &amp; Refund</Button>
            </div>

            <div className="pt-3 border-t border-outline-variant flex flex-col gap-2">
              <FormField label="Assign / Change Priest" htmlFor="booking-assign-priest">
                <div className="flex gap-2">
                  <input
                    id="booking-assign-priest"
                    type="text"
                    value={priestDraft}
                    onChange={(e) => setPriestDraft(e.target.value)}
                    className="flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1 rounded-DEFAULT border border-outline"
                  />
                  <Button size="sm" variant="outline" onClick={handleAssignPriest}>Save</Button>
                </div>
              </FormField>
            </div>

            <form onSubmit={handleReschedule} className="pt-3 border-t border-outline-variant flex flex-col gap-2">
              <div className="font-label text-label-md font-semibold">Reschedule</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  aria-label="Reschedule date"
                  value={rescheduleForm.booking_date}
                  onChange={(e) => setRescheduleForm({ ...rescheduleForm, booking_date: e.target.value })}
                  className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1 rounded-DEFAULT border border-outline tabular-nums"
                />
                <input
                  type="text"
                  aria-label="Reschedule time slot"
                  value={rescheduleForm.time_slot}
                  onChange={(e) => setRescheduleForm({ ...rescheduleForm, time_slot: e.target.value })}
                  className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1 rounded-DEFAULT border border-outline"
                />
              </div>
              <Button type="submit" size="sm" variant="outline">Reschedule Booking</Button>
            </form>
          </div>
        )}
      </Drawer>

      {/* Cancel & Refund Modal */}
      <Modal open={cancelModal} onClose={() => setCancelModal(false)} title="Cancel Booking & Refund">
        <div className="flex flex-col gap-3">
          <FormField label="Refund Amount (₹)">
            <input
              type="number"
              min="0"
              value={refundForm.refund_amount}
              onChange={(e) => setRefundForm({ ...refundForm, refund_amount: Number(e.target.value) })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline tabular-nums"
            />
          </FormField>
          <FormField label="Cancellation Reason">
            <input
              type="text"
              value={refundForm.refund_reason}
              onChange={(e) => setRefundForm({ ...refundForm, refund_reason: e.target.value })}
              placeholder="Devotee requested cancellation"
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
            />
          </FormField>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setCancelModal(false)}>Keep Booking</Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!drawerBooking) return;
                await updateStatus(drawerBooking.id, 'cancelled', refundForm);
                setCancelModal(false);
              }}
            >
              Confirm Cancel &amp; Refund
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
