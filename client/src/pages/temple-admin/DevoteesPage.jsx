import React, { useEffect, useState } from 'react';
import { api } from '../../api';

export default function DevoteesPage() {
  const [devotees, setDevotees] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    gotra: '',
    nakshatra: '',
    rashi: '',
    preferred_language: 'en',
  });

  function load(search = q) {
    api.get(`/devotees?q=${encodeURIComponent(search)}`).then(setDevotees);
  }

  useEffect(() => {
    load(q);
  }, [q]);

  async function handleAdd(e) {
    e.preventDefault();
    await api.post('/devotees', form);
    setForm({ full_name: '', phone: '', email: '', gotra: '', nakshatra: '', rashi: '', preferred_language: 'en' });
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Devotee Directory</h1>
          <p className="text-body-md text-on-surface-variant">
            Manage devotee profiles, Gotra, Nakshatra, and preferred communication language
          </p>
        </div>
        <input
          type="text"
          placeholder="Search name, phone, or gotra..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest w-72"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3">Devotee</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3">Gotra</th>
                  <th className="px-5 py-3">Nakshatra</th>
                  <th className="px-5 py-3">Lang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {devotees.map((d) => (
                  <tr key={d.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-on-surface">{d.full_name}</div>
                      <div className="text-label-sm text-on-surface-variant">{d.email || '—'}</div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-label-md">{d.phone}</td>
                    <td className="px-5 py-3.5">{d.gotra || '—'}</td>
                    <td className="px-5 py-3.5">{d.nakshatra || '—'}</td>
                    <td className="px-5 py-3.5 uppercase font-mono text-label-sm">{d.preferred_language}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-5">
          <h2 className="font-title text-title-lg text-on-surface mb-3">Register Devotee</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <input
              type="text"
              placeholder="Full Name *"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="text"
              placeholder="Phone (+91...) *"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="email"
              placeholder="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Gotra"
                value={form.gotra}
                onChange={(e) => setForm({ ...form, gotra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
              <input
                type="text"
                placeholder="Nakshatra"
                value={form.nakshatra}
                onChange={(e) => setForm({ ...form, nakshatra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
            <select
              value={form.preferred_language}
              onChange={(e) => setForm({ ...form, preferred_language: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            >
              <option value="en">English (EN)</option>
              <option value="ta">Tamil (TA)</option>
              <option value="hi">Hindi (HI)</option>
              <option value="te">Telugu (TE)</option>
            </select>
            <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
              Add Devotee
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
