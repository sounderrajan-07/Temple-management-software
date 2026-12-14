import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';

export default function SubscriptionPlansPage() {
  const [plans, setPlans] = useState([]);
  const [editing, setEditing] = useState(null);

  function load() {
    api.get('/plans').then(setPlans);
  }

  useEffect(() => {
    load();
  }, []);

  async function savePlan(e) {
    e.preventDefault();
    await api.patch(`/plans/${editing.id}`, {
      price_monthly: Number(editing.price_monthly),
      price_yearly: Number(editing.price_yearly),
      tagline: editing.tagline,
    });
    setEditing(null);
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Subscription Plans</h1>
        <p className="text-body-md text-on-surface-variant">
          Manage SaaS tiers for temples across India (Starter, Standard, Professional, Enterprise)
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {plans.map((p) => (
          <div
            key={p.id}
            className={`bg-surface-container-lowest rounded-md p-6 shadow-sm flex flex-col justify-between border ${
              p.is_popular ? 'border-primary ring-2 ring-primary/20' : 'border-outline-variant'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-headline-md text-on-surface">{p.name}</h2>
                {p.is_popular && (
                  <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-label-sm">
                    Popular
                  </span>
                )}
              </div>
              <p className="text-body-md text-on-surface-variant mt-1">{p.tagline}</p>
              <div className="mt-4">
                <span className="font-display text-display-md text-on-surface tabular-nums">
                  {formatINR(p.price_monthly)}
                </span>
                <span className="text-label-md text-on-surface-variant"> / month</span>
              </div>
              <ul className="mt-4 flex flex-col gap-2 text-body-md text-on-surface">
                {(Array.isArray(p.features) ? p.features : []).map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[18px] text-status-confirmed shrink-0">check_circle</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              onClick={() => setEditing({ ...p })}
              className="mt-6 w-full py-2 rounded-DEFAULT border border-outline font-label text-label-md hover:bg-surface-container-low"
            >
              Edit Plan Pricing
            </button>
          </div>
        ))}
      </div>

      {editing && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={savePlan} className="bg-surface-container-lowest rounded-md p-6 max-w-md w-full flex flex-col gap-3">
            <h3 className="font-display text-headline-md">Edit {editing.name} Plan</h3>
            <label className="text-label-md text-on-surface-variant">Monthly Price (₹)</label>
            <input
              type="number"
              value={editing.price_monthly}
              onChange={(e) => setEditing({ ...editing, price_monthly: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <label className="text-label-md text-on-surface-variant">Tagline</label>
            <input
              type="text"
              value={editing.tagline}
              onChange={(e) => setEditing({ ...editing, tagline: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-DEFAULT border border-outline">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
