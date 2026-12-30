import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { Button, EmptyState, FormField, StatusBadge } from '../../components/ui';

const PREP_ITEMS = [
  { key: 'kalasam', en: 'Kalasam & Sacred Water', ta: 'கலசம் & புனித நீர்' },
  { key: 'flowers', en: 'Flowers & Bilva / Tulsi', ta: 'மலர்கள் & வில்வம் / துளசி' },
  { key: 'dravya', en: 'Abhishekam Dravya', ta: 'அபிஷேக திரவியம்' },
  { key: 'deepam', en: 'Deepam & Camphor', ta: 'தீபம் & கற்பூரம்' },
  { key: 'prasad', en: 'Prasadam Ready', ta: 'பிரசாதம் தயார்' },
];

export default function PriestHomePage() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const toast = useToast();
  const [range, setRange] = useState('today');
  const [data, setData] = useState(null);
  const [leaveForm, setLeaveForm] = useState({ shift_date: new Date().toISOString().slice(0, 10), substitute_name: '', reason: '' });
  const [showLeave, setShowLeave] = useState(false);

  function load(targetRange = range) {
    api.get(`/priest/home?range=${targetRange}`).then(setData).catch(() => {});
  }

  useEffect(() => {
    load(range);
  }, [range]);

  async function updateSanctum(bookingId, patch) {
    try {
      await api.patch(`/priest/bookings/${bookingId}/sanctum-status`, patch);
      toast.push('Sanctum status updated', { tone: 'success' });
      load(range);
    } catch (err) {
      toast.push(err.message || 'Update failed', { tone: 'error' });
    }
  }

  async function submitLeave(e) {
    e.preventDefault();
    try {
      await api.post('/priest/leave', leaveForm);
      setShowLeave(false);
      setLeaveForm({ shift_date: new Date().toISOString().slice(0, 10), substitute_name: '', reason: '' });
      toast.push('Leave / substitution request submitted', { tone: 'success' });
      load(range);
    } catch (err) {
      toast.push(err.message || 'Failed to submit leave', { tone: 'error' });
    }
  }

  if (!data) {
    return <div className="p-8 text-text-secondary">Loading Sanctum Timeline…</div>;
  }

  const { poojas = [], openQueries = [], substitutePriests = [] } = data;

  return (
    <div className="flex flex-col gap-6 animate-page-enter">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">
            {lang === 'ta' ? 'அர்ச்சகர் சன்னதி கால அட்டவணை' : `Sanctum Ritual Timeline — ${user?.full_name || 'Archaka'}`}
          </h1>
          <p className="text-body-md text-on-surface-variant">
            {lang === 'ta' ? 'சங்கல்ப விவரம், தயாரிப்பு பட்டியல் & பூஜை நிலை' : 'Assigned poojas, large-print Sankalpa Gotra/Nakshatra, prep checklist & leave substitution'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap rounded-DEFAULT border border-outline bg-surface-container-lowest p-0.5">
            <button
              type="button"
              aria-pressed={range === 'today'}
              onClick={() => setRange('today')}
              className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-sm text-label-md font-label ${range === 'today' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`}
            >
              {lang === 'ta' ? 'இன்று' : 'Today'}
            </button>
            <button
              type="button"
              aria-pressed={range === 'week'}
              onClick={() => setRange('week')}
              className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-sm text-label-md font-label ${range === 'week' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`}
            >
              {lang === 'ta' ? 'இந்த வாரம்' : 'Week View'}
            </button>
          </div>
          <Button variant="outline" size="md" icon="event_busy" onClick={() => setShowLeave((v) => !v)}>
            {lang === 'ta' ? 'விடுப்பு / மாற்று அர்ச்சகர்' : 'Leave / Substitute'}
          </Button>
        </div>
      </div>

      {showLeave && (
        <form onSubmit={submitLeave} className="p-4 rounded-md bg-surface-container-lowest border border-outline-variant grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <FormField label="Date" required>
            <input
              type="date"
              value={leaveForm.shift_date}
              onChange={(e) => setLeaveForm({ ...leaveForm, shift_date: e.target.value })}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded border border-outline tabular-nums"
              required
            />
          </FormField>
          <FormField label="Substitute Priest">
            <select
              value={leaveForm.substitute_name}
              onChange={(e) => setLeaveForm({ ...leaveForm, substitute_name: e.target.value })}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded border border-outline bg-surface-container-lowest"
            >
              <option value="">Auto-assign</option>
              {substitutePriests.map((p) => (
                <option key={p.id} value={p.full_name}>{p.full_name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Reason" required>
            <input
              type="text"
              placeholder="Reason"
              value={leaveForm.reason}
              onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded border border-outline"
              required
            />
          </FormField>
          <Button type="submit" variant="primary" size="md">Submit Request</Button>
        </form>
      )}

      {/* Pooja Cards with Large Tamil/English Sankalpa */}
      {poojas.length === 0 ? (
        <EmptyState
          title="No poojas scheduled for this range"
          titleTa="பூஜைகள் எதுவும் திட்டமிடப்படவில்லை"
          description={
            range === 'today'
              ? 'Switch to Week View to see upcoming assigned poojas, or check the Booking Calendar.'
              : 'No poojas are assigned in this range. Check the Booking Calendar or contact the temple office.'
          }
          actionLabel={range === 'today' ? 'Switch to Week View' : undefined}
          onAction={range === 'today' ? () => setRange('week') : undefined}
          icon="local_fire_department"
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-stagger">
          {poojas.map((p) => {
            const checklist = p.prep_checklist || {};
            const sStatus = p.sanctum_status || 'queued';
            return (
              <div key={p.id} className="rounded-md border border-outline-variant bg-surface-container-lowest p-5 shadow-card flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-label-sm text-primary-text font-semibold flex flex-wrap items-center gap-x-1.5">
                      <span className="font-mono">{p.booking_code}</span>
                      <span aria-hidden="true">•</span>
                      <span className="tabular-nums whitespace-nowrap">{String(p.booking_date).slice(0, 10)}</span>
                      <span aria-hidden="true">•</span>
                      <span className="tabular-nums whitespace-nowrap">{p.time_slot}</span>
                    </div>
                    <h2 className="font-display text-headline-md text-on-surface mt-0.5">{p.service_name}</h2>
                  </div>
                  <StatusBadge
                    status={sStatus === 'completed' ? 'completed' : sStatus === 'in_progress' ? 'live' : 'pending'}
                    label={sStatus.replace('_', ' ')}
                  />
                </div>

                {/* Large Tamil/English Sankalpa Card */}
                <div className="p-4 rounded-md bg-tertiary-container/40 border border-tertiary/40">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">
                    {lang === 'ta' ? 'சங்கல்ப விவரம் (Sankalpa)' : 'Sankalpa Details (பெயர் • கோத்திரம் • நட்சத்திரம்)'}
                  </div>
                  <div className="font-display text-headline-md text-on-surface mt-1">
                    {p.devotee_name} <span className="text-body-md text-on-surface-variant tabular-nums">(Qty: {p.quantity})</span>
                  </div>
                  <div className="text-title-md text-on-surface mt-1">
                    Gotra / கோத்திரம்: <strong>{p.gotra || '—'}</strong> • Nakshatra / நட்சத்திரம்: <strong>{p.nakshatra || '—'}</strong>
                  </div>
                  {p.sankalpa_notes && <div className="text-body-md text-on-surface-variant mt-1">{p.sankalpa_notes}</div>}
                </div>

                {/* Prep Checklist */}
                <div>
                  <div className="text-label-md font-label text-on-surface-variant mb-2">
                    {lang === 'ta' ? 'பூஜை தயாரிப்பு பட்டியல்' : 'Sanctum Prep Checklist'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {PREP_ITEMS.map((item) => (
                      <label key={item.key} className="flex items-center gap-2 min-h-[44px] sm:min-h-[36px] p-2 rounded bg-surface-container-low border border-outline-variant cursor-pointer text-label-md">
                        <input
                          type="checkbox"
                          checked={Boolean(checklist[item.key])}
                          onChange={(e) =>
                            updateSanctum(p.id, {
                              prep_checklist: { ...checklist, [item.key]: e.target.checked },
                            })
                          }
                          className="w-4 h-4 accent-primary shrink-0"
                        />
                        <span>{lang === 'ta' ? item.ta : item.en}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Start / Complete Actions */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-outline-variant">
                  {sStatus === 'queued' && (
                    <Button variant="secondary" size="md" icon="play_arrow" onClick={() => updateSanctum(p.id, { sanctum_status: 'in_progress' })}>
                      {lang === 'ta' ? 'பூஜை தொடங்கு' : 'Start Pooja'}
                    </Button>
                  )}
                  {sStatus !== 'completed' && (
                    <Button variant="primary" size="md" icon="check_circle" onClick={() => updateSanctum(p.id, { sanctum_status: 'completed' })}>
                      {lang === 'ta' ? 'நிறைவு செய்' : 'Complete Pooja'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Open Sankalpa Queries */}
      {openQueries.length > 0 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Open Sankalpa Queries ({openQueries.length})</h2>
          <div className="flex flex-col gap-2">
            {openQueries.map((q) => (
              <div key={q.id} className="p-3 rounded bg-surface-container-low border border-outline-variant">
                <div className="font-medium">{q.subject} — {q.devotee_name}</div>
                <div className="text-body-md text-on-surface-variant">{q.message}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
