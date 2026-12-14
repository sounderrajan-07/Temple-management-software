import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function FestivalsPage() {
  const [festivals, setFestivals] = useState([]);
  const [form, setForm] = useState({ title: '', festival_date: '', description: '', expected_devotees: 1000, budget: 50000 });

  function load() {
    api.get('/festivals').then(setFestivals);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    await api.post('/festivals', {
      ...form,
      expected_devotees: Number(form.expected_devotees),
      budget: Number(form.budget),
    });
    setForm({ title: '', festival_date: '', description: '', expected_devotees: 1000, budget: 50000 });
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Festivals &amp; Events</h1>
        <p className="text-body-md text-on-surface-variant">Plan Utsavams, crowd estimates, and festival budgets</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
          {festivals.map((f) => (
            <div key={f.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <div className="flex justify-between items-start gap-2">
                  <h2 className="font-display text-title-lg text-on-surface">{f.title}</h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container text-label-sm">
                    {new Date(f.festival_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <p className="text-body-md text-on-surface-variant mt-2">{f.description}</p>
              </div>
              <div className="pt-3 border-t border-outline-variant flex justify-between text-label-md">
                <span>Expected: {f.expected_devotees?.toLocaleString()} devotees</span>
                <span className="font-mono text-primary-text">Budget: {formatINR(f.budget)}</span>
              </div>
            </div>
          ))}
        </div>

        <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm">
          <h2 className="font-title text-title-lg mb-3">Schedule Festival</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <input
              type="text"
              placeholder="Festival Title *"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="date"
              value={form.festival_date}
              onChange={(e) => setForm({ ...form, festival_date: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <textarea
              rows={2}
              placeholder="Description & rituals..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Expected crowd"
                value={form.expected_devotees}
                onChange={(e) => setForm({ ...form, expected_devotees: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
              <input
                type="number"
                placeholder="Budget (₹)"
                value={form.budget}
                onChange={(e) => setForm({ ...form, budget: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
            <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
              Add Festival
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
