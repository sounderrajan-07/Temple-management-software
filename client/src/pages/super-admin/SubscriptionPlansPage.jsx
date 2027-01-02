import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import PlanEditorModal from '../../components/PlanEditorModal';
import { Modal } from '../../components/ui';

export default function SubscriptionPlansPage() {
  const [tab, setTab] = useState('plans');
  const [plans, setPlans] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [editorTarget, setEditorTarget] = useState(null); // null | { plan }
  const [applyModal, setApplyModal] = useState(null); // { plan, preview }
  const [respectOverrides, setRespectOverrides] = useState(true);
  const [couponForm, setCouponForm] = useState({
    code: '',
    discount_type: 'percent',
    discount_value: 20,
    valid_from: '',
    valid_until: '',
    max_uses: 50,
    apply_scope: 'first_cycle',
    applicable_plan_ids: [],
  });
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function load() {
    api.get('/super/plans').then(setPlans).catch(() => {});
    api.get('/super/coupons').then(setCoupons).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function openApplyPreview(plan) {
    const preview = await api.get(`/super/plans/${plan.id}/preview-apply`);
    setRespectOverrides(true);
    setApplyModal({ plan, preview });
  }

  async function confirmApplyToTemples() {
    const res = await api.post(`/super/plans/${applyModal.plan.id}/apply-to-temples`, {
      respect_overrides: respectOverrides,
    });
    setApplyModal(null);
    load();
    showToast(`Applied to ${res.updatedCount} temples (${res.skippedCount} skipped due to custom overrides).`);
  }

  async function createCoupon(e) {
    e.preventDefault();
    try {
      await api.post('/super/coupons', {
        ...couponForm,
        discount_value: Number(couponForm.discount_value),
        max_uses: Number(couponForm.max_uses),
      });
      setCouponForm({
        code: '',
        discount_type: 'percent',
        discount_value: 20,
        valid_from: '',
        valid_until: '',
        max_uses: 50,
        apply_scope: 'first_cycle',
        applicable_plan_ids: [],
      });
      load();
      showToast('Coupon created & audit logged.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleCoupon(c) {
    await api.patch(`/super/coupons/${c.id}`, { is_active: !c.is_active });
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Subscription Plans &amp; Coupons</h1>
          <p className="text-body-md text-on-surface-variant">
            Data-driven plan entitlements, multi-currency pricing, and promotional coupons
          </p>
        </div>
        <div className="flex items-center gap-2">
          {toast && (
            <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">
              {toast}
            </span>
          )}
          <button
            onClick={() => setEditorTarget({ plan: null })}
            className="min-h-[44px] px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
          >
            + Create Plan
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Plans and coupons">
        <button
          role="tab"
          aria-selected={tab === 'plans'}
          onClick={() => setTab('plans')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${
            tab === 'plans' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'
          }`}
        >
          Plans ({plans.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === 'coupons'}
          onClick={() => setTab('coupons')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${
            tab === 'coupons' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'
          }`}
        >
          Coupons &amp; Discounts ({coupons.length})
        </button>
      </div>

      {tab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {plans.map((p) => (
            <div
              key={p.id}
              className={`portal-card p-6 flex flex-col justify-between ${
                p.is_popular ? 'border-primary ring-2 ring-primary/25' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-headline-md text-on-surface">{p.name}</h2>
                  <div className="flex gap-1">
                    {!p.is_public && (
                      <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-label-sm">
                        Private
                      </span>
                    )}
                    {p.is_popular && (
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-label-sm">
                        Popular
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-body-md text-on-surface-variant mt-1">{p.tagline}</p>
                {p.custom_temple_name && (
                  <div className="text-label-sm text-accent-text font-medium mt-1">Custom for: {p.custom_temple_name}</div>
                )}
                <div className="mt-4">
                  <span className="font-display text-display-md text-on-surface tabular-nums">
                    {formatINR(p.price_monthly)}
                  </span>
                  <span className="text-label-md text-on-surface-variant"> / mo</span>
                  <div className="text-label-sm text-on-surface-variant">
                    Annual: {formatINR(p.price_yearly)} • Temples on this plan: <strong>{p.temples_count || 0}</strong>
                  </div>
                </div>
                <ul className="mt-4 flex flex-col gap-2 text-body-md text-on-surface">
                  {(p.computed_features || p.features || []).map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-[18px] text-status-confirmed shrink-0">check_circle</span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex flex-col gap-2">
                <button
                  onClick={() => setEditorTarget({ plan: p })}
                  className="min-h-[44px] w-full py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-label text-label-md hover:bg-surface-container-low"
                >
                  Edit Plan &amp; Entitlements
                </button>
                <button
                  onClick={() => openApplyPreview(p)}
                  className="min-h-[44px] w-full py-2 rounded-DEFAULT bg-surface-container text-on-surface font-label text-label-sm hover:bg-surface-container-high"
                >
                  Apply to Existing Temples ({p.temples_count || 0})
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 portal-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Discount</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Uses</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{c.code}</td>
                    <td className="px-4 py-3">
                      {c.discount_type === 'percent' ? `${c.discount_value}%` : formatINR(c.discount_value)}
                    </td>
                    <td className="px-4 py-3 capitalize">{c.apply_scope.replace('_', ' ')}</td>
                    <td className="px-4 py-3 tabular-nums">{c.used_count} / {c.max_uses}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => toggleCoupon(c)}
                        className={`min-h-[44px] px-3 py-1 rounded-full text-label-sm ${
                          c.is_active ? 'bg-status-confirmed-bg text-status-confirmed' : 'bg-status-neutral-bg text-status-neutral'
                        }`}
                      >
                        {c.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                  </tr>
                ))}
                {coupons.length === 0 && (
                  <tr>
                    <td colSpan="5" className="px-5 py-6 text-center text-on-surface-variant">No coupons created yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </section>

          <form onSubmit={createCoupon} className="lg:col-span-5 portal-card p-5 flex flex-col gap-3">
            <h2 className="font-title text-title-lg">Create Coupon</h2>
            <input
              type="text"
              aria-label="Coupon code"
              placeholder="Coupon Code (e.g. KARTHIGAI20) *"
              value={couponForm.code}
              onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })}
              className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                aria-label="Discount type"
                value={couponForm.discount_type}
                onChange={(e) => setCouponForm({ ...couponForm, discount_type: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="percent">Percentage (%)</option>
                <option value="flat">Flat Amount (₹)</option>
              </select>
              <input
                type="number"
                min="1"
                aria-label="Discount value"
                placeholder="Value"
                value={couponForm.discount_value}
                onChange={(e) => setCouponForm({ ...couponForm, discount_value: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-mono"
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Coupon valid from date"
                value={couponForm.valid_from}
                onChange={(e) => setCouponForm({ ...couponForm, valid_from: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
              <input
                type="date"
                aria-label="Coupon valid until date"
                value={couponForm.valid_until}
                onChange={(e) => setCouponForm({ ...couponForm, valid_until: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                aria-label="Maximum coupon uses"
                placeholder="Max Uses"
                value={couponForm.max_uses}
                onChange={(e) => setCouponForm({ ...couponForm, max_uses: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              />
              <select
                aria-label="Coupon application scope"
                value={couponForm.apply_scope}
                onChange={(e) => setCouponForm({ ...couponForm, apply_scope: e.target.value })}
                className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                <option value="first_cycle">First Cycle Only</option>
                <option value="recurring">Recurring</option>
              </select>
            </div>
            <button type="submit" className="min-h-[44px] py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label">
              Create Coupon
            </button>
          </form>
        </div>
      )}

      {editorTarget && (
        <PlanEditorModal
          plan={editorTarget.plan}
          onClose={() => setEditorTarget(null)}
          onSaved={() => {
            load();
            showToast('Plan saved.');
          }}
        />
      )}

      <Modal
        open={Boolean(applyModal)}
        onClose={() => setApplyModal(null)}
        title={`Apply ${applyModal?.plan?.name || ''} to Existing Temples`}
        maxWidth="max-w-lg"
      >
        {applyModal && (
          <div className="flex flex-col gap-4">
            <p className="text-body-md text-on-surface-variant">
              Temples currently on this plan: <strong>{applyModal.preview.templesCount}</strong>
            </p>
            <div className="max-h-40 overflow-y-auto divide-y divide-outline-variant border border-outline-variant rounded-DEFAULT">
              {applyModal.preview.preview.map((t) => (
                <div key={t.id} className="px-3 py-2 flex justify-between text-body-md">
                  <span>{t.name}</span>
                  <span className="text-label-sm text-on-surface-variant">
                    {t.hasModuleOverride || t.hasLimitOverrides ? 'Has custom overrides' : 'Will update to plan defaults'}
                  </span>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-body-md">
              <input
                type="checkbox"
                checked={respectOverrides}
                onChange={(e) => setRespectOverrides(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              Protect temples with custom overrides (recommended)
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setApplyModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">
                Cancel
              </button>
              <button type="button" onClick={confirmApplyToTemples} className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">
                Apply Changes
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
