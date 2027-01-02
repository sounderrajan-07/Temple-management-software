import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { EmptyState, FormField, Modal } from '../../components/ui';
import AddTempleWizardModal from '../../components/AddTempleWizardModal';

export default function AllTemplesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, page: 1, totalPages: 1 });
  const [plans, setPlans] = useState([]);
  const [filters, setFilters] = useState(() => ({
    q: searchParams.get('q') || '',
    status: searchParams.get('status') || '',
    plan_id: searchParams.get('plan_id') || '',
    state: searchParams.get('state') || '',
    verification_status: searchParams.get('verification_status') || '',
    sort_by: 'created_at',
    sort_dir: 'desc',
    page: 1,
  }));
  const [selectedIds, setSelectedIds] = useState([]);
  const [showWizard, setShowWizard] = useState(false);
  const [statusModal, setStatusModal] = useState(null); // { temple, targetStatus }
  const [statusReason, setStatusReason] = useState('');
  const [planModal, setPlanModal] = useState(null);
  const [newPlanId, setNewPlanId] = useState('');
  const [resetOverridesOnPlan, setResetOverridesOnPlan] = useState(false);
  const [announceModal, setAnnounceModal] = useState(false);
  const [announceForm, setAnnounceForm] = useState({ title: '', body: '' });
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function load() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) qs.set(k, v);
    });
    api.get(`/super/temples?${qs.toString()}`).then(setData).catch((err) => showToast(err.message));
  }

  useEffect(() => {
    api.get('/plans').then(setPlans).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [filters]);

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (selectedIds.length === data.items.length) setSelectedIds([]);
    else setSelectedIds(data.items.map((t) => t.id));
  }

  async function handleStatusSubmit(e) {
    e.preventDefault();
    try {
      await api.patch(`/super/temples/${statusModal.temple.id}/status`, {
        status: statusModal.targetStatus,
        reason: statusReason,
      });
      setStatusModal(null);
      setStatusReason('');
      load();
      showToast(`Temple status updated to ${statusModal.targetStatus}.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handlePlanSubmit(e) {
    e.preventDefault();
    try {
      await api.patch(`/super/temples/${planModal.id}/plan`, {
        plan_id: Number(newPlanId),
        reset_overrides: resetOverridesOnPlan,
      });
      setPlanModal(null);
      setResetOverridesOnPlan(false);
      load();
      showToast('Subscription plan updated.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleBulkAnnounce(e) {
    e.preventDefault();
    try {
      const res = await api.post('/super/temples/bulk-announcement', {
        temple_ids: selectedIds,
        ...announceForm,
      });
      setAnnounceModal(false);
      setAnnounceForm({ title: '', body: '' });
      showToast(`Announcement sent to ${res.sent} temples.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function exportCsv() {
    const rowsToExport =
      selectedIds.length > 0 ? data.items.filter((t) => selectedIds.includes(t.id)) : data.items;
    const header = 'ID,Name,Slug,City,State,Country,Category,Status,Verification,Plan,SubStatus,Devotees,Created\n';
    const lines = rowsToExport
      .map(
        (t) =>
          `${t.id},"${t.name}",${t.slug},"${t.city}","${t.state}","${t.country || 'India'}","${t.category || ''}",${t.status},${t.verification_status},"${t.plan_name || ''}",${t.subscription_status},${t.devotees_count},${t.created_at}`
      )
      .join('\n');
    const blob = new Blob([header + lines], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'templeos-temples.csv';
    a.click();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">All Temples</h1>
          <p className="text-body-md text-on-surface-variant">
            Multi-tenant directory, onboarding wizard, lifecycle controls &amp; 360 management
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toast && (
            <span className="px-3 py-1.5 rounded-DEFAULT bg-primary-container text-on-primary-container text-label-md">
              {toast}
            </span>
          )}
          <button
            type="button"
            onClick={exportCsv}
            className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-label text-label-md hover:bg-surface-container-low"
          >
            Export CSV
          </button>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setAnnounceModal(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-accent-text text-accent-text bg-surface font-label text-label-md hover:bg-surface-container-low"
            >
              Send Announcement ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="min-h-[44px] px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md hover:opacity-90"
          >
            + Add Temple
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <section className="portal-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <input
          type="text"
          aria-label="Search temples by name, city, slug or registration"
          placeholder="Search name, city, slug, reg..."
          value={filters.q}
          onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
          className="lg:col-span-2 min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
        />
        <select
          aria-label="Filter temples by status"
          value={filters.status}
          onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}
          className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
        >
          <option value="">All Statuses</option>
          <option value="verified">Active / Verified</option>
          <option value="pending">Pending</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
          <option value="rejected">Rejected</option>
        </select>
        <select
          aria-label="Filter temples by plan"
          value={filters.plan_id}
          onChange={(e) => setFilters({ ...filters, plan_id: e.target.value, page: 1 })}
          className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
        >
          <option value="">All Plans</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="Filter temples by state"
          placeholder="State (e.g. Tamil Nadu)"
          value={filters.state}
          onChange={(e) => setFilters({ ...filters, state: e.target.value, page: 1 })}
          className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
        />
        <select
          aria-label="Filter temples by verification status"
          value={filters.verification_status}
          onChange={(e) => setFilters({ ...filters, verification_status: e.target.value, page: 1 })}
          className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-body-md"
        >
          <option value="">All Verification</option>
          <option value="verified">Verified</option>
          <option value="pending">Pending</option>
          <option value="changes_requested">Changes Requested</option>
          <option value="rejected">Rejected</option>
        </select>
      </section>

      {/* Table */}
      <section className="portal-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all temples on this page"
                    checked={data.items.length > 0 && selectedIds.length === data.items.length}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 accent-primary"
                  />
                </th>
                <th className="px-4 py-3 cursor-pointer" onClick={() => setFilters({ ...filters, sort_by: 'name', sort_dir: filters.sort_dir === 'asc' ? 'desc' : 'asc' })}>
                  Temple
                </th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Plan / Sub</th>
                <th className="px-4 py-3 text-right">Devotees</th>
                <th className="px-4 py-3">Last Activity</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {data.items.map((t) => (
                <tr key={t.id} className="hover:bg-surface-container-low/50">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.name}`}
                      checked={selectedIds.includes(t.id)}
                      onChange={() => toggleSelect(t.id)}
                      className="w-4 h-4 accent-primary"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <Link to={`/super/temples/${t.id}`} className="min-h-[44px] inline-flex items-center font-title text-title-md text-primary-text hover:underline">
                      {t.name}
                    </Link>
                    <div className="font-mono text-label-sm text-on-surface-variant">/{t.slug}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{t.city}, {t.state}</div>
                    <div className="text-label-sm text-on-surface-variant">{t.country || 'India'}</div>
                  </td>
                  <td className="px-4 py-3">{t.category || '—'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`whitespace-nowrap px-2.5 py-0.5 rounded-full text-label-sm capitalize ${
                        t.status === 'verified'
                          ? 'bg-status-confirmed-bg text-status-confirmed'
                          : t.status === 'suspended' || t.status === 'rejected'
                          ? 'bg-status-cancelled-bg text-status-cancelled'
                          : 'bg-status-pending-bg text-status-pending'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{t.plan_name || 'Unassigned'}</div>
                    <div className="text-label-sm text-on-surface-variant capitalize">{t.subscription_status}</div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{t.devotees_count}</td>
                  <td className="px-4 py-3 text-label-sm text-on-surface-variant tabular-nums">
                    {t.last_activity_at ? new Date(t.last_activity_at).toLocaleDateString('en-IN') : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-label-sm text-on-surface-variant tabular-nums">
                    {new Date(t.created_at).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/super/temples/${t.id}`)}
                        className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container"
                      >
                        View 360
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/super/temples/${t.id}?tab=profile&edit=1`)}
                        className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container"
                      >
                        Edit
                      </button>
                      {t.status === 'suspended' || t.status === 'inactive' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusModal({ temple: t, targetStatus: 'verified' });
                            setStatusReason('');
                          }}
                          className="min-h-[44px] px-2.5 py-1.5 rounded border border-status-confirmed/40 bg-status-confirmed-bg text-status-confirmed text-label-sm"
                        >
                          Reactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusModal({ temple: t, targetStatus: 'suspended' });
                            setStatusReason('');
                          }}
                          className="min-h-[44px] px-2.5 py-1.5 rounded border border-status-cancelled/40 bg-status-cancelled-bg text-status-cancelled text-label-sm"
                        >
                          Suspend
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPlanModal(t);
                          setNewPlanId(String(t.plan_id || 1));
                        }}
                        className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container"
                      >
                        Plan
                      </button>
                      <Link
                        to={`/website/${t.slug}`}
                        className="min-h-[44px] px-2.5 py-1.5 inline-flex items-center rounded bg-primary-container text-on-primary-container text-label-sm"
                      >
                        Website
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {data.items.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-4">
                    <EmptyState
                      title="No temples match these filters"
                      description="Adjust or clear the directory filters, or add a new temple to onboard it to the platform."
                      actionLabel="Add Temple"
                      onAction={() => setShowWizard(true)}
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2 text-label-md">
          <span className="tabular-nums">
            Showing {data.items.length} of {data.total} temples (Page {data.page} of {data.totalPages})
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={data.page <= 1}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
              className="min-h-[44px] px-3.5 py-1.5 rounded border border-outline bg-surface text-ink disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={data.page >= data.totalPages}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
              className="min-h-[44px] px-3.5 py-1.5 rounded border border-outline bg-surface text-ink disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {showWizard && (
        <AddTempleWizardModal
          onClose={() => setShowWizard(false)}
          onCreated={() => load()}
        />
      )}

      {/* Suspend / Reactivate Modal */}
      <Modal
        open={Boolean(statusModal)}
        onClose={() => setStatusModal(null)}
        title={`${statusModal?.targetStatus === 'suspended' ? 'Suspend Temple' : 'Reactivate Temple'}: ${statusModal?.temple?.name || ''}`}
      >
        {statusModal && (
          <form onSubmit={handleStatusSubmit} className="flex flex-col gap-3">
            <FormField
              label={`Reason ${statusModal.targetStatus === 'suspended' ? '(Required — shown on login block)' : '(Optional)'}`}
              required={statusModal.targetStatus === 'suspended'}
            >
              <textarea
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                required={statusModal.targetStatus === 'suspended'}
              />
            </FormField>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setStatusModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 min-h-[44px] rounded-DEFAULT border font-label ${
                  statusModal.targetStatus === 'suspended'
                    ? 'border-status-cancelled bg-surface text-status-cancelled hover:bg-status-cancelled-bg'
                    : 'border-primary bg-primary text-on-primary hover:bg-primary-hover'
                }`}
              >
                Confirm
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Change Plan Modal */}
      <Modal
        open={Boolean(planModal)}
        onClose={() => setPlanModal(null)}
        title={`Assign Plan: ${planModal?.name || ''}`}
        maxWidth="max-w-sm"
      >
        {planModal && (
          <form onSubmit={handlePlanSubmit} className="flex flex-col gap-3">
            <FormField label="Subscription Plan" required>
              <select
                value={newPlanId}
                onChange={(e) => setNewPlanId(e.target.value)}
                className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </FormField>
            <label className="inline-flex items-center gap-2 text-body-md">
              <input
                type="checkbox"
                checked={resetOverridesOnPlan}
                onChange={(e) => setResetOverridesOnPlan(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              Reset custom overrides to plan defaults
            </label>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setPlanModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">
                Save Plan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Bulk Announcement Modal */}
      <Modal
        open={announceModal}
        onClose={() => setAnnounceModal(false)}
        title={`Send Announcement to ${selectedIds.length} Temples`}
      >
        <form onSubmit={handleBulkAnnounce} className="flex flex-col gap-3">
          <FormField label="Announcement Title" required>
            <input
              type="text"
              placeholder="Announcement Title *"
              value={announceForm.title}
              onChange={(e) => setAnnounceForm({ ...announceForm, title: e.target.value })}
              className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink"
              required
            />
          </FormField>
          <FormField label="Message Body" required>
            <textarea
              rows={3}
              placeholder="Message body *"
              value={announceForm.body}
              onChange={(e) => setAnnounceForm({ ...announceForm, body: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
              required
            />
          </FormField>
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setAnnounceModal(false)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">
              Send
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
