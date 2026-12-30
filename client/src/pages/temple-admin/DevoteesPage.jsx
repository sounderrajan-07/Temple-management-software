import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useI18n } from '../../context/I18nContext';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, Drawer, EmptyState, FormField, Modal, StatusBadge } from '../../components/ui';

export default function DevoteesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const nameInputRef = useRef(null);

  const [tab, setTab] = useState('directory'); // 'directory' | 'occasions'
  const [devotees, setDevotees] = useState([]);
  const [occasions, setOccasions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [tagFilter, setTagFilter] = useState('all');
  const [langFilter, setLangFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('');

  // Quick Add form
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    gotra: '',
    nakshatra: '',
    rashi: '',
    area: '',
    preferred_language: 'en',
  });

  // Devotee 360 Drawer
  const [profile360, setProfile360] = useState(null);
  const [newTag, setNewTag] = useState('');
  const [newFamily, setNewFamily] = useState({ name: '', relation: 'Spouse', nakshatra: '' });
  const [newOccasion, setNewOccasion] = useState({ title: '', type: 'Birthday', date: '' });
  const [mergeTargetId, setMergeTargetId] = useState('');

  // CSV Import Modal
  const [importModal, setImportModal] = useState(false);
  const [csvText, setCsvText] = useState('full_name,phone,gotra,nakshatra,area,preferred_language\nSrinivasan R,+91 98401 11223,Bharadwaja,Rohini,Mylapore,ta');
  const [importReport, setImportReport] = useState(null);

  useEffect(() => {
    const paramQ = searchParams.get('q');
    if (paramQ !== null) setQ(paramQ);
    if (searchParams.get('action') === 'new') {
      setTimeout(() => nameInputRef.current?.focus(), 100);
    }
  }, [searchParams]);

  function load(search = q) {
    setLoading(true);
    Promise.all([
      api.get(`/devotees?q=${encodeURIComponent(search)}`).then(setDevotees),
      api.get('/devotees/occasions/upcoming').then(setOccasions).catch(() => {}),
    ]).finally(() => setLoading(false));
  }

  useEffect(() => {
    load(q);
  }, [q]);

  const filteredDevotees = useMemo(() => {
    return devotees.filter((d) => {
      if (tagFilter !== 'all' && !(d.tags || []).includes(tagFilter)) return false;
      if (langFilter !== 'all' && d.preferred_language !== langFilter) return false;
      if (areaFilter.trim() && !(d.area || '').toLowerCase().includes(areaFilter.trim().toLowerCase())) return false;
      return true;
    });
  }, [devotees, tagFilter, langFilter, areaFilter]);

  async function open360(devoteeId) {
    try {
      const data = await api.get(`/devotees/${devoteeId}/360`);
      setProfile360(data);
    } catch (err) {
      toast.push(err.message || 'Failed to load Devotee 360', { tone: 'error' });
    }
  }

  async function handleAdd(e) {
    e.preventDefault();
    try {
      await api.post('/devotees', form);
      setForm({ full_name: '', phone: '', email: '', gotra: '', nakshatra: '', rashi: '', area: '', preferred_language: 'en' });
      toast.push('Devotee registered', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to register devotee', { tone: 'error' });
    }
  }

  async function update360(patch) {
    if (!profile360) return;
    try {
      await api.patch(`/devotees/${profile360.devotee.id}`, patch);
      toast.push('Devotee profile updated', { tone: 'success' });
      await open360(profile360.devotee.id);
      load();
    } catch (err) {
      toast.push(err.message || 'Update failed', { tone: 'error' });
    }
  }

  async function handleMerge() {
    if (!profile360 || !mergeTargetId) return;
    try {
      await api.post('/devotees/merge', { primaryId: profile360.devotee.id, duplicateId: Number(mergeTargetId) });
      toast.push('Duplicate merged into this profile', { tone: 'success' });
      setMergeTargetId('');
      await open360(profile360.devotee.id);
      load();
    } catch (err) {
      toast.push(err.message || 'Merge failed', { tone: 'error' });
    }
  }

  async function handleImportCsv() {
    const lines = csvText.trim().split('\n').filter(Boolean);
    if (lines.length < 2) return;
    const headers = lines[0].split(',').map((h) => h.trim());
    const rows = lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] || '';
      });
      return obj;
    });
    try {
      const report = await api.post('/devotees/import', { rows });
      setImportReport(report);
      toast.push(`Imported ${report.imported} devotees (${report.errorCount} errors)`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Import failed', { tone: 'error' });
    }
  }

  function exportCsv() {
    const header = 'ID,Name,Phone,Email,Gotra,Nakshatra,Area,Language,Tags\n';
    const rows = filteredDevotees
      .map(
        (d) =>
          `${d.id},"${d.full_name}","${d.phone}","${d.email || ''}","${d.gotra || ''}","${d.nakshatra || ''}","${d.area || ''}",${d.preferred_language},"${(d.tags || []).join(';')}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'templeos-devotees.csv';
    a.click();
  }

  const columns = [
    {
      key: 'full_name',
      label: 'Devotee',
      className: 'min-w-[160px]',
      render: (d) => (
        <div>
          <div className="font-medium text-on-surface flex items-center gap-1.5">
            <span>{d.full_name}</span>
            {d.is_active === false && <StatusBadge status="inactive" />}
          </div>
          <div className="text-label-sm text-on-surface-variant">{d.area || d.email || '—'}</div>
        </div>
      ),
    },
    { key: 'phone', label: 'Phone', className: 'tabular-nums text-label-md whitespace-nowrap' },
    {
      key: 'gotra',
      label: 'Gotra / Star',
      render: (d) => `${d.gotra || '—'} / ${d.nakshatra || '—'}`,
    },
    {
      key: 'tags',
      label: 'Tags',
      render: (d) => (
        <div className="flex flex-wrap gap-1">
          {(d.tags || []).map((tg) => (
            <span key={tg} className="px-2 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container text-[11px] font-label whitespace-nowrap">
              {tg}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'preferred_language',
      label: 'Lang',
      className: 'whitespace-nowrap',
      render: (d) => <span className="uppercase tabular-nums text-label-sm font-semibold">{d.preferred_language}</span>,
    },
  ];

  const hasQuery = q.trim().length > 0;
  const hasActiveFilters = tagFilter !== 'all' || langFilter !== 'all' || areaFilter.trim().length > 0;
  const noResultsTitle = hasQuery || hasActiveFilters ? 'No devotees match your search or filters' : 'No devotees registered yet';

  function clearFilters() {
    setQ('');
    setTagFilter('all');
    setLangFilter('all');
    setAreaFilter('');
  }

  function focusRegisterForm() {
    nameInputRef.current?.focus();
    nameInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Devotee Directory &amp; 360</h1>
          <p className="text-body-md text-on-surface-variant">
            Profiles, family tree, Gotra/Nakshatra, occasions, consent, and contribution totals (<span className="tabular-nums">{filteredDevotees.length}</span> shown)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap rounded-DEFAULT border border-outline-variant bg-surface-container-low p-0.5">
            <button
              type="button"
              aria-pressed={tab === 'directory'}
              onClick={() => setTab('directory')}
              className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold whitespace-nowrap ${
                tab === 'directory' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              Directory
            </button>
            <button
              type="button"
              aria-pressed={tab === 'occasions'}
              onClick={() => setTab('occasions')}
              className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[6px] text-label-md font-label font-semibold whitespace-nowrap ${
                tab === 'occasions' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
              }`}
            >
              Occasion Reminders (<span className="tabular-nums">{occasions.length}</span>)
            </button>
          </div>
          <Button variant="outline" size="sm" icon="upload_file" onClick={() => setImportModal(true)}>
            Import CSV
          </Button>
          <Button variant="outline" size="sm" icon="download" onClick={exportCsv}>
            Export CSV
          </Button>
        </div>
      </div>

      {tab === 'occasions' ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Upcoming Birthdays, Anniversaries &amp; Thithi (Next 30d)</h2>
          {occasions.length === 0 ? (
            <EmptyState
              title="No upcoming occasions"
              titleTa=""
              description="Add birthdays, anniversaries, or thithi dates inside a devotee's 360 profile to see reminders here."
              actionLabel="Open Devotee Directory"
              onAction={() => setTab('directory')}
              icon="cake"
            />
          ) : (
            <div className="divide-y divide-outline-variant">
              {occasions.map((o, idx) => (
                <div key={idx} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-label text-label-lg text-on-surface">
                      {o.devotee_name} — {o.title} ({o.type})
                    </div>
                    <div className="text-label-sm text-on-surface-variant tabular-nums">
                      <span className="whitespace-nowrap">{o.date}</span> • {o.daysAway === 0 ? 'Today!' : `In ${o.daysAway} days`} • <span className="whitespace-nowrap">{o.phone}</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    icon="send"
                    onClick={async () => {
                      await api.post(`/devotees/${o.devotee_id}/occasion-remind`, { title: o.title });
                      toast.push(`Occasion greeting sent to ${o.devotee_name}`, { tone: 'success' });
                    }}
                  >
                    Send Greeting &amp; Seva Suggestion
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Search & Filters */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-3.5 shadow-card flex flex-wrap gap-2.5">
            <input
              type="text"
              aria-label="Search devotees by name, phone, or gotra"
              placeholder="Search name, phone, or gotra..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest w-full sm:w-64 text-label-md"
            />
            <select
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
            >
              <option value="all">All Tags</option>
              <option value="VIP">VIP</option>
              <option value="donor">Donor</option>
              <option value="volunteer">Volunteer</option>
            </select>
            <select
              aria-label="Filter by language"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-md"
            >
              <option value="all">All Languages</option>
              <option value="en">English</option>
              <option value="ta">Tamil</option>
              <option value="te">Telugu</option>
            </select>
            <input
              type="text"
              aria-label="Filter by area"
              placeholder="Filter area..."
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md w-full sm:w-36"
            />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
              {!loading && filteredDevotees.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title={noResultsTitle}
                    titleTa=""
                    description={
                      hasQuery || hasActiveFilters
                        ? 'Try clearing the search, tag, language, or area filters, or look for a different name or phone number.'
                        : 'Register your first devotee using the Register Devotee form, or import an existing list from a CSV file.'
                    }
                    actionLabel={hasQuery || hasActiveFilters ? 'Clear Filters & Search' : 'Register Devotee'}
                    onAction={hasQuery || hasActiveFilters ? clearFilters : focusRegisterForm}
                    icon="person_search"
                  />
                </div>
              ) : (
                <DataTable
                  columns={columns}
                  rows={filteredDevotees}
                  loading={loading}
                  emptyMessage={t('common.no_data')}
                  pageSize={10}
                  renderRowActions={(d) => (
                    <Button size="sm" variant="outline" onClick={() => open360(d.id)}>
                      View 360
                    </Button>
                  )}
                />
              )}
            </section>

            <section className="xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card p-5">
              <h2 className="font-title text-title-lg text-on-surface mb-4">Register Devotee</h2>
              <form onSubmit={handleAdd} className="flex flex-col gap-3">
                <FormField label="Full Name" required>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                    required
                  />
                </FormField>
                <FormField label="Phone" required>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                    required
                  />
                </FormField>
                <div className="grid grid-cols-2 gap-2.5">
                  <FormField label="Gotra">
                    <input
                      type="text"
                      value={form.gotra}
                      onChange={(e) => setForm({ ...form, gotra: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                    />
                  </FormField>
                  <FormField label="Nakshatra">
                    <input
                      type="text"
                      value={form.nakshatra}
                      onChange={(e) => setForm({ ...form, nakshatra: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                    />
                  </FormField>
                </div>
                <FormField label="Area / Locality">
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline"
                  />
                </FormField>
                <FormField label="Preferred Language">
                  <select
                    value={form.preferred_language}
                    onChange={(e) => setForm({ ...form, preferred_language: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                  >
                    <option value="en">English (EN)</option>
                    <option value="ta">Tamil (TA)</option>
                    <option value="hi">Hindi (HI)</option>
                  </select>
                </FormField>
                <Button type="submit" variant="primary" size="md" icon="person_add" className="mt-1">
                  Add Devotee
                </Button>
              </form>
            </section>
          </div>
        </>
      )}

      {/* Devotee 360 Drawer */}
      <Drawer
        open={Boolean(profile360)}
        onClose={() => setProfile360(null)}
        title={profile360 ? `${profile360.devotee.full_name} — Devotee 360` : ''}
      >
        {profile360 && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Bookings</div>
                <div className="font-bold text-title-md tabular-nums">{profile360.totals.bookingsCount}</div>
              </div>
              <div className="p-2.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Donations</div>
                <div className="font-bold text-title-md tabular-nums">{profile360.totals.donationsCount}</div>
              </div>
              <div className="p-2.5 rounded-DEFAULT bg-primary-container border border-primary/30">
                <div className="text-label-sm text-on-primary-container">Contributed</div>
                <div className="font-bold text-title-md text-on-primary-container tabular-nums">
                  {formatINR(profile360.totals.totalContributed)}
                </div>
              </div>
            </div>

            <div className="text-body-md flex flex-col gap-1 p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
              <div><strong>Phone:</strong> {profile360.devotee.phone}</div>
              <div><strong>Gotra / Star / Rashi:</strong> {profile360.devotee.gotra || '—'} / {profile360.devotee.nakshatra || '—'} / {profile360.devotee.rashi || '—'}</div>
              <div><strong>Consent:</strong> WhatsApp {profile360.devotee.consent?.whatsapp !== false ? '✓' : '✕'} • SMS {profile360.devotee.consent?.sms !== false ? '✓' : '✕'}</div>
            </div>

            {/* Tags */}
            <div>
              <div className="font-label text-label-md font-semibold mb-1.5">Tags</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(profile360.devotee.tags || []).map((tg) => (
                  <span key={tg} className="px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container text-label-sm">
                    {tg}
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="New devotee tag"
                  placeholder="Add tag (VIP, donor...)"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded border border-outline text-label-md"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!newTag.trim()) return;
                    const tags = Array.from(new Set([...(profile360.devotee.tags || []), newTag.trim()]));
                    setNewTag('');
                    update360({ tags });
                  }}
                >
                  Add
                </Button>
              </div>
            </div>

            {/* Family Members */}
            <div className="pt-2 border-t border-outline-variant">
              <div className="font-label text-label-md font-semibold mb-1.5">Family Members ({(profile360.devotee.family_members || []).length})</div>
              {(profile360.devotee.family_members || []).map((fm, i) => (
                <div key={i} className="text-label-md py-1">{fm.name} ({fm.relation}) • {fm.nakshatra || '—'}</div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 mt-2">
                <input aria-label="Family member name" placeholder="Name" value={newFamily.name} onChange={(e) => setNewFamily({ ...newFamily, name: e.target.value })} className="w-full min-h-[44px] sm:min-h-[36px] px-2 py-1 rounded border border-outline text-label-sm" />
                <input aria-label="Family member relation" placeholder="Relation" value={newFamily.relation} onChange={(e) => setNewFamily({ ...newFamily, relation: e.target.value })} className="w-full min-h-[44px] sm:min-h-[36px] px-2 py-1 rounded border border-outline text-label-sm" />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!newFamily.name.trim()) return;
                    update360({ family_members: [...(profile360.devotee.family_members || []), newFamily] });
                    setNewFamily({ name: '', relation: 'Spouse', nakshatra: '' });
                  }}
                >
                  + Family
                </Button>
              </div>
            </div>

            {/* Occasions */}
            <div className="pt-2 border-t border-outline-variant">
              <div className="font-label text-label-md font-semibold mb-1.5">Occasions (Birthday / Anniversary / Thithi)</div>
              {(profile360.devotee.occasions || []).map((occ, i) => (
                <div key={i} className="text-label-md py-1 tabular-nums"><span className="whitespace-nowrap">{occ.date}</span> — {occ.title} ({occ.type})</div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 mt-2">
                <input aria-label="Occasion title" placeholder="Title" value={newOccasion.title} onChange={(e) => setNewOccasion({ ...newOccasion, title: e.target.value })} className="w-full min-h-[44px] sm:min-h-[36px] px-2 py-1 rounded border border-outline text-label-sm" />
                <input aria-label="Occasion date" type="date" value={newOccasion.date} onChange={(e) => setNewOccasion({ ...newOccasion, date: e.target.value })} className="w-full min-h-[44px] sm:min-h-[36px] px-2 py-1 rounded border border-outline text-label-sm tabular-nums" />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!newOccasion.title.trim() || !newOccasion.date) return;
                    update360({ occasions: [...(profile360.devotee.occasions || []), newOccasion] });
                    setNewOccasion({ title: '', type: 'Birthday', date: '' });
                  }}
                >
                  + Occasion
                </Button>
              </div>
            </div>

            {/* Recent History */}
            <div className="pt-2 border-t border-outline-variant">
              <div className="font-label text-label-md font-semibold mb-1.5">Recent Bookings &amp; Receipts</div>
              <div className="max-h-40 overflow-y-auto divide-y divide-outline-variant text-label-md">
                {profile360.bookings.map((b) => (
                  <div key={`b-${b.id}`} className="py-1.5 flex justify-between gap-2">
                    <span className="min-w-0 break-words"><span className="font-mono">{b.booking_code}</span> • {b.service_name}</span>
                    <span className="shrink-0 tabular-nums">{formatINR(b.amount)}</span>
                  </div>
                ))}
                {profile360.donations.map((d) => (
                  <div key={`d-${d.id}`} className="py-1.5 flex justify-between gap-2 text-status-confirmed">
                    <span className="min-w-0 break-words"><span className="font-mono">{d.receipt_no}</span> • {d.cause}</span>
                    <span className="shrink-0 tabular-nums">{formatINR(d.amount)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Merge & Deactivate */}
            <div className="pt-3 border-t border-outline-variant flex flex-col gap-2">
              <div className="flex gap-2">
                <select
                  aria-label="Select duplicate devotee to merge"
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-2 rounded border border-outline text-label-md"
                >
                  <option value="">Merge duplicate into this...</option>
                  {devotees.filter((x) => x.id !== profile360.devotee.id).map((x) => (
                    <option key={x.id} value={x.id}>{x.full_name} ({x.phone})</option>
                  ))}
                </select>
                <Button size="sm" variant="outline" onClick={handleMerge}>Merge</Button>
              </div>
              <Button
                size="sm"
                variant={profile360.devotee.is_active === false ? 'primary' : 'danger'}
                onClick={() => update360({ is_active: profile360.devotee.is_active === false })}
              >
                {profile360.devotee.is_active === false ? 'Reactivate Devotee' : 'Deactivate Devotee'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* CSV Import Modal */}
      <Modal open={importModal} onClose={() => setImportModal(false)} title="Import Devotees CSV">
        <div className="flex flex-col gap-3">
          <textarea
            rows={6}
            aria-label="Devotees CSV data"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full p-2.5 rounded-DEFAULT border border-outline text-label-sm"
          />
          {importReport && (
            <div className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-label-md">
              Imported: <strong>{importReport.imported}</strong> • Errors: <strong>{importReport.errorCount}</strong>
              {importReport.errors?.map((e, i) => (
                <div key={i} className="text-error text-label-sm">Row {e.row}: {e.reason}</div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setImportModal(false)}>Close</Button>
            <Button variant="primary" onClick={handleImportCsv}>Run Import</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
