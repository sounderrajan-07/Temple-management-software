import React, { useEffect, useRef, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, EmptyState, FormField, StatusBadge } from '../../components/ui';

const CATEGORIES = ['All', 'Abhishekam', 'Archana', 'Homam', 'Annadhanam', 'Festival Seva'];

export default function ServicesPage() {
  const toast = useToast();
  const [services, setServices] = useState([]);
  const [category, setCategory] = useState('All');
  const [form, setForm] = useState({
    name: '',
    category: 'Archana',
    deity: 'Lord Kapaleeshwarar',
    duration_mins: 30,
    price: 351,
    description: '',
  });
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef(null);

  function loadServices(cat = category) {
    api.get(`/services?category=${encodeURIComponent(cat)}`).then(setServices);
  }

  useEffect(() => {
    loadServices(category);
  }, [category]);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/services', { ...form, duration_mins: Number(form.duration_mins), price: Number(form.price) });
      setForm({ name: '', category: 'Archana', deity: 'Lord Kapaleeshwarar', duration_mins: 30, price: 351, description: '' });
      toast.push('Pooja / Service added', { tone: 'success' });
      loadServices();
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(service) {
    await api.patch(`/services/${service.id}`, { is_active: !service.is_active });
    loadServices();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Poojas &amp; Services Catalog</h1>
        <p className="text-body-md text-on-surface-variant">
          Manage sanctum rituals, durations, dakshina tariffs, and online availability
        </p>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            aria-pressed={category === cat}
            onClick={() => setCategory(cat)}
            className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-full text-label-md transition whitespace-nowrap ${
              category === cat
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Services Table */}
        <section className="xl:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-title text-title-lg text-on-surface">Active Sevas ({services.length})</h2>
          </div>
          {services.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title={category === 'All' ? 'No services in the catalog yet' : `No ${category} services yet`}
                titleTa=""
                description={
                  category === 'All'
                    ? 'Add your first pooja or seva using the Add New Service form.'
                    : `No services are listed under ${category}. Try another category or add a new service.`
                }
                actionLabel={category === 'All' ? 'Add New Service' : 'Show All Services'}
                onAction={() => {
                  if (category !== 'All') {
                    setCategory('All');
                    return;
                  }
                  nameInputRef.current?.focus();
                  nameInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                }}
                icon="temple_hindu"
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-body-md">
                <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                  <tr>
                    <th className="px-5 py-3 whitespace-nowrap">Service</th>
                    <th className="px-5 py-3 whitespace-nowrap">Category</th>
                    <th className="px-5 py-3 whitespace-nowrap">Duration</th>
                    <th className="px-5 py-3 whitespace-nowrap">Tariff</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {services.map((s) => (
                    <tr key={s.id}>
                      <td className="px-5 py-3.5 min-w-[200px]">
                        <div className="font-medium text-on-surface">{s.name}</div>
                        <div className="text-label-sm text-on-surface-variant">{s.deity}</div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">{s.category}</td>
                      <td className="px-5 py-3.5 text-label-md whitespace-nowrap tabular-nums">{s.duration_mins}m</td>
                      <td className="px-5 py-3.5 font-semibold whitespace-nowrap tabular-nums">{formatINR(s.price)}</td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          aria-pressed={Boolean(s.is_active)}
                          aria-label={`Toggle ${s.name} active status`}
                          onClick={() => toggleActive(s)}
                          className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-full text-label-sm whitespace-nowrap ${
                            s.is_active
                              ? 'bg-status-confirmed-bg text-status-confirmed'
                              : 'bg-status-neutral-bg text-status-neutral'
                          }`}
                        >
                          {s.is_active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Add Service Drawer */}
        <section className="xl:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm p-5">
          <h2 className="font-display text-title-lg text-on-surface mb-4">Add New Service</h2>
          <form onSubmit={handleCreate} className="flex flex-col gap-3.5">
            <div>
              <label htmlFor="service-name" className="block text-label-md text-on-surface-variant mb-1">Pooja / Seva Name</label>
              <input
                id="service-name"
                ref={nameInputRef}
                type="text"
                placeholder="e.g. Sahasranama Archana"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="service-category" className="block text-label-md text-on-surface-variant mb-1">Category</label>
                <select
                  id="service-category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                >
                  {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="service-deity" className="block text-label-md text-on-surface-variant mb-1">Deity / Sannidhi</label>
                <input
                  id="service-deity"
                  type="text"
                  value={form.deity}
                  onChange={(e) => setForm({ ...form, deity: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="service-duration" className="block text-label-md text-on-surface-variant mb-1">Duration (mins)</label>
                <input
                  id="service-duration"
                  type="number"
                  min="5"
                  value={form.duration_mins}
                  onChange={(e) => setForm({ ...form, duration_mins: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="service-price" className="block text-label-md text-on-surface-variant mb-1">Tariff (₹ INR)</label>
                <input
                  id="service-price"
                  type="number"
                  min="0"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest tabular-nums"
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="service-description" className="block text-label-md text-on-surface-variant mb-1">Description</label>
              <textarea
                id="service-description"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                placeholder="Ritual details & prasadam included"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="mt-1 min-h-[44px] py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Service to Catalog'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
