import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, Drawer, FormField, IstDateInput, StatusBadge } from '../../components/ui';

export default function FestivalsPage() {
  const toast = useToast();
  const [festivals, setFestivals] = useState([]);
  const [selected, setSelected] = useState(null);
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
          {festivals.map((f) => {
            const budget = Number(f.budget || 0);
            const collected = Number(f.collected || 0);
            const expenses = Number(f.expenses || 0);
            const pct = budget > 0 ? Math.min(100, Math.round((collected / budget) * 100)) : 0;
            return (
              <div key={f.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card flex flex-col justify-between gap-3">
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
                  <div className="flex justify-between">
                    <span>Budget vs Collection</span>
                    <span className="font-mono font-semibold text-status-confirmed">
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

        <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Schedule Festival</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <FormField label="Festival Title" required>
              <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline" required />
            </FormField>
            <IstDateInput label="Festival Date" value={form.festival_date} onChange={(e) => setForm({ ...form, festival_date: e.target.value })} required />
            <FormField label="Budget (₹)">
              <input type="number" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline font-mono" />
            </FormField>
            <FormField label="Expected Devotees">
              <input type="number" value={form.expected_devotees} onChange={(e) => setForm({ ...form, expected_devotees: e.target.value })} className="min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline font-mono" />
            </FormField>
            <FormField label="Description">
              <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            </FormField>
            <Button type="submit" variant="primary" size="md" icon="celebration">Create Festival</Button>
          </form>
        </section>
      </div>

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${selected.title} — Event Report & Registrations` : ''}>
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Budget</div>
                <div className="font-mono font-bold">{formatINR(selected.budget)}</div>
              </div>
              <div className="p-2.5 rounded bg-status-confirmed-bg border border-status-confirmed/30">
                <div className="text-label-sm text-status-confirmed">Collected</div>
                <div className="font-mono font-bold text-status-confirmed">{formatINR(selected.collected)}</div>
              </div>
              <div className="p-2.5 rounded bg-surface-container-low border border-outline-variant">
                <div className="text-label-sm text-on-surface-variant">Expenses</div>
                <div className="font-mono font-bold text-error">{formatINR(selected.expenses)}</div>
              </div>
            </div>

            <form onSubmit={handleRegister} className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-2.5">
              <div className="font-label text-label-md font-semibold">Add Festival Registration</div>
              <input placeholder="Devotee Name" value={regForm.devotee_name} onChange={(e) => setRegForm({ ...regForm, devotee_name: e.target.value })} className="px-3 py-1.5 rounded border border-outline" required />
              <input placeholder="Phone" value={regForm.devotee_phone} onChange={(e) => setRegForm({ ...regForm, devotee_phone: e.target.value })} className="px-3 py-1.5 rounded border border-outline" required />
              <input type="number" min="1" placeholder="Members" value={regForm.members_count} onChange={(e) => setRegForm({ ...regForm, members_count: Number(e.target.value) })} className="px-3 py-1.5 rounded border border-outline font-mono" />
              <Button type="submit" size="sm" variant="primary">Register</Button>
            </form>
          </div>
        )}
      </Drawer>
    </div>
  );
}
