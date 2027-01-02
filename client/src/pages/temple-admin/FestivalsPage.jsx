import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, Drawer, EmptyState, FormField, IstDateInput, StatusBadge } from '../../components/ui';
import SacredArtefactEngine from '../../components/SacredArtefactEngine';

const THEME_PRESETS = {
  default: { label: 'Sacred Ivory (Default)', primary: '#7A1F2B', accent: '#E8751A', surface: '#FFF9F0', banner_en: '', banner_ta: '' },
  margazhi: { label: 'Margazhi Kolam Dawn', primary: '#6B1839', accent: '#D97706', surface: '#FFFBF2', banner_en: 'Margazhi Thiruppavai & Suprabhatham Special Darshan', banner_ta: 'மார்கழி திருப்பாவை & சுப்ரபாத சிறப்பு தரிசனம்' },
  deepam: { label: 'Karthigai Deepam Glow', primary: '#7A1F2B', accent: '#EA580C', surface: '#FFF7ED', banner_en: 'Karthigai Deepam — 1,008 Sacred Ghee Lamps Festival', banner_ta: 'கார்த்திகை தீபம் — 1,008 நெய் தீபப் பெருவிழா' },
  brahmotsavam: { label: 'Brahmotsavam Utsav', primary: '#881337', accent: '#CA8A04', surface: '#FEFCE8', banner_en: 'Annual Brahmotsavam & Therottam Procession', banner_ta: 'வருடாந்திர பிரம்மோற்சவம் & தேரோட்டம்' },
};

export default function FestivalsPage() {
  const toast = useToast();
  const [festivals, setFestivals] = useState([]);
  const [selected, setSelected] = useState(null);
  const [themeCfg, setThemeCfg] = useState({ preset: 'default', ...THEME_PRESETS.default, scheduled_for: '', published: true });
  const [form, setForm] = useState({
    title: '',
    festival_date: '',
    description: '',
    expected_devotees: 1000,
    budget: 50000,
  });
  const [regForm, setRegForm] = useState({ devotee_name: '', devotee_phone: '', members_count: 1 });

  function load() {
    api.get('/ops/festivals').then(setFestivals).catch(() => {});
    api.get('/public/festival-theme').then((t) => { if (t) setThemeCfg((prev) => ({ ...prev, ...t })); }).catch(() => {});
  }

  async function saveFestivalTheme(e) {
    e.preventDefault();
    try {
      await api.put('/admin/festival-theme', themeCfg);
      toast.push('Festival Theme published across Website & Mobile', { tone: 'success' });
    } catch (err) {
      toast.push(err.message || 'Theme update failed', { tone: 'error' });
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    try {
      await api.post('/festivals', {
        ...form,
        expected_devotees: Number(form.expected_devotees),
        budget: Number(form.budget),
      });
      setForm({ title: '', festival_date: '', description: '', expected_devotees: 1000, budget: 50000 });
      toast.push('Festival scheduled', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to schedule festival', { tone: 'error' });
    }
  }

  async function togglePublish(f) {
    const updated = await api.patch(`/ops/festivals/${f.id}`, { published: !f.published });
    toast.push(updated.published ? 'Published to Website & Mobile' : 'Unpublished', { tone: 'success' });
    load();
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!selected) return;
    try {
      await api.post(`/ops/festivals/${selected.id}/register`, regForm);
      setRegForm({ devotee_name: '', devotee_phone: '', members_count: 1 });
      toast.push('Devotee registered for festival', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Registration failed', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Festivals &amp; Events</h1>
        <p className="text-body-md text-on-surface-variant">
          Schedules, budget vs live collections &amp; expenses, capacity registrations, sponsorships, and post-event reports
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
          {festivals.length === 0 && (
            <div className="md:col-span-2 2xl:col-span-3">
              <EmptyState
                icon="celebration"
                title="No festivals scheduled yet"
                description="Create a festival using the scheduling form to publish dates, budgets, capacity, and registrations."
              />
            </div>
          )}
          {festivals.map((f) => {
            const budget = Number(f.budget || 0);
            const collected = Number(f.collected || 0);
            const expenses = Number(f.expenses || 0);
            const pct = budget > 0 ? Math.min(100, Math.round((collected / budget) * 100)) : 0;
            return (
              <div key={f.id} className="portal-card p-5 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex justify-between items-start gap-2">
                    <h2 className="font-display text-title-lg text-on-surface">{f.title}</h2>
                    <StatusBadge
                      status={f.published !== false ? 'confirmed' : 'draft'}
                      label={new Date(f.festival_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                    />
                  </div>
                  <p className="text-body-md text-on-surface-variant mt-2 line-clamp-2">{f.description}</p>
                </div>

                <div className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-label-md flex flex-col gap-1">
                  <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                    <span>Budget vs Collection</span>
                    <span className="tabular-nums font-semibold text-status-confirmed whitespace-nowrap">
                      {formatINR(collected)} / {formatINR(budget)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-label-sm text-on-surface-variant pt-1">
                    <span>Expenses: {formatINR(expenses)}</span>
                    <span>Reg: {f.registered_count || 0} / {f.capacity || 500}</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-outline-variant">
                  <Button size="sm" variant="outline" onClick={() => setSelected(f)}>Manage &amp; Report</Button>
                  <Button size="sm" variant="ghost" onClick={() => togglePublish(f)}>
                    {f.published !== false ? 'Unpublish' : 'Publish'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <section className="lg:col-span-4 portal-card p-5">
          <h2 className="font-title text-title-lg mb-3">Schedule Festival</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <FormField label="Festival Title" required>
              <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
            </FormField>
            <IstDateInput label="Festival Date" value={form.festival_date} onChange={(e) => setForm({ ...form, festival_date: e.target.value })} required />
            <FormField label="Budget (₹)">
              <input type="number" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums" />
            </FormField>
            <FormField label="Expected Devotees">
              <input type="number" value={form.expected_devotees} onChange={(e) => setForm({ ...form, expected_devotees: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink tabular-nums" />
            </FormField>
            <FormField label="Description">
              <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" />
            </FormField>
            <Button type="submit" variant="primary" size="md" icon="celebration">Create Festival</Button>
          </form>
        </section>
      </div>

      {/* Festival Theme Engine */}
      <section className="portal-card p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-title text-title-lg">Festival Theme Engine (Website, Mobile &amp; Admin Accents)</h2>
            <p className="text-label-sm text-on-surface-variant">High-contrast maroon + saffron + cream presets with preview &amp; scheduled publish</p>
          </div>
          <span className="px-3 py-1 rounded-full text-label-sm font-semibold text-white ring-1 ring-outline/80 ring-offset-1 ring-offset-surface" style={{ backgroundColor: themeCfg.primary }}>
            Active: {THEME_PRESETS[themeCfg.preset]?.label || 'Custom'}
          </span>
        </div>
        <form onSubmit={saveFestivalTheme} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-3">
            <label htmlFor="festival-theme-preset" className="block text-label-sm text-on-surface-variant mb-1">Preset</label>
            <select
              id="festival-theme-preset"
              value={themeCfg.preset}
              onChange={(e) => {
                const p = e.target.value;
                const base = THEME_PRESETS[p] || THEME_PRESETS.default;
                setThemeCfg({ ...themeCfg, preset: p, ...base });
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded border border-outline bg-surface text-ink"
            >
              {Object.entries(THEME_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
              <option value="custom">Custom Theme</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="festival-theme-banner-en" className="block text-label-sm text-on-surface-variant mb-1">Banner (English)</label>
            <input id="festival-theme-banner-en" type="text" value={themeCfg.banner_en || ''} onChange={(e) => setThemeCfg({ ...themeCfg, banner_en: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline bg-surface text-ink" />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="festival-theme-banner-ta" className="block text-label-sm text-on-surface-variant mb-1">Banner (Tamil / தமிழ்)</label>
            <input id="festival-theme-banner-ta" type="text" value={themeCfg.banner_ta || ''} onChange={(e) => setThemeCfg({ ...themeCfg, banner_ta: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline bg-surface text-ink" />
          </div>
          <div className="md:col-span-3 flex gap-2">
            <Button type="submit" variant="primary" size="md" icon="palette">Publish Theme</Button>
          </div>
        </form>
      </section>

      {/* 5-in-1 Sacred Artefact Engine */}
      <SacredArtefactEngine festival={selected || festivals[0]} />

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${selected.title} — Event Report & Registrations` : ''}>
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Budget</div>
                <div className="tabular-nums font-bold">{formatINR(selected.budget)}</div>
              </div>
              <div className="p-2.5 rounded bg-status-confirmed-bg border border-status-confirmed/30">
                <div className="text-label-sm text-status-confirmed">Collected</div>
                <div className="tabular-nums font-bold text-status-confirmed">{formatINR(selected.collected)}</div>
              </div>
              <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Expenses</div>
                <div className="tabular-nums font-bold text-error">{formatINR(selected.expenses)}</div>
              </div>
            </div>

            <form onSubmit={handleRegister} className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-2.5">
              <div className="font-label text-label-md font-semibold">Add Festival Registration</div>
              <input aria-label="Devotee name" placeholder="Devotee Name" value={regForm.devotee_name} onChange={(e) => setRegForm({ ...regForm, devotee_name: e.target.value })} className="min-h-[44px] px-3 py-1.5 rounded border border-outline bg-surface text-ink" required />
              <input aria-label="Devotee phone" type="tel" placeholder="Phone" value={regForm.devotee_phone} onChange={(e) => setRegForm({ ...regForm, devotee_phone: e.target.value })} className="min-h-[44px] px-3 py-1.5 rounded border border-outline bg-surface text-ink" required />
              <input aria-label="Members count" type="number" min="1" placeholder="Members" value={regForm.members_count} onChange={(e) => setRegForm({ ...regForm, members_count: Number(e.target.value) })} className="min-h-[44px] px-3 py-1.5 rounded border border-outline bg-surface text-ink tabular-nums" />
              <Button type="submit" size="sm" variant="primary">Register</Button>
            </form>
          </div>
        )}
      </Drawer>
    </div>
  );
}
