import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, EmptyState, FormField, IstDateInput, KpiCard } from '../../components/ui';

export default function AnnadhanamPage() {
  const toast = useToast();
  const [data, setData] = useState({ logs: [], sponsors: [], totalMeals: 0 });
  const [form, setForm] = useState({
    service_date: new Date().toISOString().slice(0, 10),
    session_name: 'Midday Annadhanam (12:00 PM)',
    meal_count: 150,
    sponsor_name: '',
    volunteers: '',
    inventory_used: '',
  });

  function load() {
    api.get('/ops/annadhanam').then(setData).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    try {
      await api.post('/ops/annadhanam', form);
      toast.push('Annadhanam log recorded', { tone: 'success' });
      setForm({ ...form, sponsor_name: '', volunteers: '', inventory_used: '' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to record Annadhanam', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Annadhanam Operations</h1>
        <p className="text-body-md text-on-surface-variant">
          Daily sacred meal counts, sponsor donations, volunteers, and kitchen consumption
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Total Meals Served" value={data.totalMeals.toLocaleString()} icon="restaurant" accent="primary" />
        <KpiCard label="Annadhanam Sessions" value={data.logs.length} icon="event" />
        <KpiCard label="Linked Sponsors" value={data.sponsors.length} icon="volunteer_activism" accent="success" />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Daily Meal Register</div>
            {data.logs.length ? (
              <DataTable
                rows={data.logs}
                emptyMessage="No Annadhanam sessions recorded yet."
                columns={[
                  { key: 'service_date', label: 'Date', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.service_date).toLocaleDateString('en-IN') },
                  { key: 'session_name', label: 'Session', className: 'whitespace-nowrap' },
                  { key: 'meal_count', label: 'Meals', align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
                  { key: 'sponsor_name', label: 'Sponsor', className: 'whitespace-nowrap', render: (r) => r.sponsor_name || 'Temple Trust' },
                  { key: 'inventory_used', label: 'Inventory Used', className: 'min-w-[160px]', render: (r) => r.inventory_used || '—' },
                ]}
              />
            ) : (
              <div className="p-4">
                <EmptyState
                  title="No Annadhanam sessions recorded yet"
                  description="Record today's meal count, sponsor, and kitchen provisions using the Log Annadhanam Session form to start the register."
                />
              </div>
            )}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Recent Annadhanam Sponsors</div>
            {data.sponsors.length ? (
              <DataTable
                rows={data.sponsors}
                columns={[
                  { key: 'receipt_no', label: 'Receipt', className: 'font-mono text-primary whitespace-nowrap' },
                  { key: 'donor_name', label: 'Sponsor', className: 'whitespace-nowrap' },
                  { key: 'amount', label: 'Amount', align: 'right', className: 'tabular-nums font-semibold text-status-confirmed whitespace-nowrap', render: (s) => formatINR(s.amount) },
                ]}
                pageSize={5}
              />
            ) : (
              <div className="p-4">
                <EmptyState
                  title="No linked Annadhanam sponsors yet"
                  description="Sponsor donations linked to Annadhanam sessions will appear here with their receipt numbers and amounts."
                />
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-4">Log Annadhanam Session</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <IstDateInput label="Date" value={form.service_date} onChange={(e) => setForm({ ...form, service_date: e.target.value })} required />
            <FormField label="Session" required>
              <input type="text" value={form.session_name} onChange={(e) => setForm({ ...form, session_name: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline" required />
            </FormField>
            <FormField label="Meal Count" required>
              <input type="number" min="1" value={form.meal_count} onChange={(e) => setForm({ ...form, meal_count: Number(e.target.value) })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline tabular-nums" required />
            </FormField>
            <FormField label="Sponsor Name">
              <input type="text" value={form.sponsor_name} onChange={(e) => setForm({ ...form, sponsor_name: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline" />
            </FormField>
            <FormField label="Inventory Consumed">
              <input type="text" placeholder="Rice 25kg, Dal 8kg..." value={form.inventory_used} onChange={(e) => setForm({ ...form, inventory_used: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline" />
            </FormField>
            <Button type="submit" variant="primary" size="md">Save Annadhanam Log</Button>
          </form>
        </section>
      </div>
    </div>
  );
}
