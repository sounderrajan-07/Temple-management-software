import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { Modal } from '../../components/ui';

const PLATFORM_ROLES = [
  { value: 'super_admin', label: 'Super Admin' },
  { value: 'platform_admin', label: 'Platform Admin' },
  { value: 'support_executive', label: 'Support Executive' },
  { value: 'platform_finance', label: 'Finance (Platform)' },
  { value: 'read_only_auditor', label: 'Read-only Auditor' },
];

export default function PlatformUsersPage() {
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [perms, setPerms] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', role: 'support_executive' });
  const [tempPwdBanner, setTempPwdBanner] = useState(null);
  const [twoFaModal, setTwoFaModal] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  function load() {
    api.get('/super/users?scope=platform').then(setUsers).catch(() => {});
    api.get('/super/platform-permissions').then(setPerms).catch(() => {});
    api.get('/super/sessions').then(setSessions).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    try {
      const res = await api.post('/super/users', form);
      setTempPwdBanner({ email: res.user.email, tempPassword: res.tempPassword });
      setShowCreate(false);
      setForm({ full_name: '', email: '', phone: '', role: 'support_executive' });
      load();
      showToast('Platform user created.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleActive(u) {
    await api.patch(`/super/users/${u.id}`, { is_active: !u.is_active });
    load();
  }

  async function resetPwd(u) {
    const res = await api.post(`/super/users/${u.id}/reset-password`, {});
    setTempPwdBanner({ email: res.user.email, tempPassword: res.tempPassword });
  }

  async function forceLogout(u) {
    const res = await api.post(`/super/users/${u.id}/force-logout`, {});
    load();
    showToast(`Revoked ${res.revoked} active session(s) for ${u.email}.`);
  }

  async function start2FaSetup() {
    const res = await api.post('/super/users/me/2fa/setup', {});
    setTwoFaModal(res);
    setTotpCode('');
  }

  async function verify2Fa(e) {
    e.preventDefault();
    try {
      await api.post('/super/users/me/2fa/verify', { code: totpCode });
      setTwoFaModal(null);
      load();
      showToast('2FA TOTP enabled for your account!');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function togglePerm(row, field) {
    await api.patch(`/super/platform-permissions/${row.id}`, { [field]: !row[field] });
    load();
  }

  async function revokeSession(s) {
    await api.post(`/super/sessions/${s.id}/revoke`, {});
    load();
    showToast(`Revoked session for ${s.user_email}.`);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Platform Users &amp; Access Control</h1>
          <p className="text-body-md text-on-surface-variant">
            Manage platform staff, role permission matrix, 2FA TOTP, and active sessions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
          <button onClick={start2FaSetup} className="min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface text-ink font-label text-label-md hover:bg-surface-container-low">
            Setup My 2FA (TOTP)
          </button>
          <button onClick={() => setShowCreate(true)} className="min-h-[44px] px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
            + Invite / Create User
          </button>
        </div>
      </div>

      {tempPwdBanner && (
        <div className="p-4 rounded-md bg-primary-container text-on-primary-container border border-primary/30 flex flex-wrap items-center justify-between gap-3">
          <div className="break-words">
            Temporary password for <strong>{tempPwdBanner.email}</strong> (shown once):{' '}
            <span className="font-mono font-semibold tabular-nums bg-surface text-ink px-2.5 py-1 rounded border border-outline select-all">{tempPwdBanner.tempPassword}</span>
          </div>
          <button onClick={() => setTempPwdBanner(null)} aria-label="Dismiss temporary password" className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded hover:bg-surface/40 font-bold">✕</button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Platform users sections">
        {[
          { id: 'users', label: `Platform Users (${users.length})` },
          { id: 'matrix', label: 'Role Permission Matrix' },
          { id: 'sessions', label: `Active Sessions (${sessions.length})` },
        ].map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${
              tab === t.id ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <section className="portal-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">2FA</th>
                  <th className="px-4 py-3">Last Login</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{u.full_name}</div>
                      <div className="text-label-sm text-on-surface-variant">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 capitalize">{u.role.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3">
                      <span className={`whitespace-nowrap px-2 py-0.5 rounded-full text-label-sm ${u.two_fa_enabled ? 'bg-status-confirmed-bg text-status-confirmed' : 'bg-status-neutral-bg text-status-neutral'}`}>
                        {u.two_fa_enabled ? 'TOTP On' : 'Off'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-label-sm text-on-surface-variant whitespace-nowrap">
                      {u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-IN') : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`whitespace-nowrap px-2 py-0.5 rounded-full text-label-sm ${u.is_active ? 'bg-status-confirmed-bg text-status-confirmed' : 'bg-status-cancelled-bg text-status-cancelled'}`}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button onClick={() => resetPwd(u)} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container-low">Reset Pwd</button>
                        <button onClick={() => forceLogout(u)} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container-low">Force Logout</button>
                        <button onClick={() => toggleActive(u)} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline bg-surface text-ink text-label-sm hover:bg-surface-container-low">
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'matrix' && (
        <section className="portal-card overflow-hidden">
          <div className="overflow-x-auto max-h-[65vh] overflow-y-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant sticky top-0">
                <tr>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Area</th>
                  <th className="px-3 py-3 text-center">View</th>
                  <th className="px-3 py-3 text-center">Create</th>
                  <th className="px-3 py-3 text-center">Edit</th>
                  <th className="px-3 py-3 text-center">Delete</th>
                  <th className="px-3 py-3 text-center">Approve</th>
                  <th className="px-3 py-3 text-center">Impersonate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {perms.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 capitalize font-medium">{p.role_name.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5">{p.area}</td>
                    {['can_view', 'can_create', 'can_edit', 'can_delete', 'can_approve', 'can_impersonate'].map((f) => (
                      <td key={f} className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Toggle ${f.replace(/_/g, ' ')} for ${p.role_name.replace(/_/g, ' ')} in ${p.area}`}
                          checked={Boolean(p[f])}
                          onChange={() => togglePerm(p, f)}
                          className="w-4 h-4 accent-primary cursor-pointer"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'sessions' && (
        <section className="portal-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">IP</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{s.user_email}</div>
                      {s.is_impersonation && (
                        <div className="text-label-sm text-accent-text">
                          Impersonated by {s.impersonated_by_email} ({s.impersonation_reason})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize">{s.user_role?.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-label-sm ${s.is_impersonation ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container text-on-surface'}`}>
                        {s.is_impersonation ? 'Support Impersonation' : 'Standard'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-label-sm">{s.ip_address || '—'}</td>
                    <td className="px-4 py-3 tabular-nums text-label-sm">{new Date(s.expires_at).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => revokeSession(s)} className="min-h-[44px] px-3 py-1.5 rounded border border-error text-error text-label-sm hover:bg-status-cancelled-bg">
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr><td colSpan="6" className="px-5 py-6 text-center text-on-surface-variant">No active sessions.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Invite / Create Platform User"
      >
        <form onSubmit={handleCreate} className="flex flex-col gap-3">
          <input type="text" aria-label="Full name" placeholder="Full Name *" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <input type="email" aria-label="Email address" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <input type="text" aria-label="Phone number" placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" />
          <select aria-label="Platform role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
            {PLATFORM_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Create User</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(twoFaModal)}
        onClose={() => setTwoFaModal(null)}
        title="Enable 2FA (TOTP)"
      >
        {twoFaModal && (
          <form onSubmit={verify2Fa} className="flex flex-col gap-3">
            <p className="text-body-md text-on-surface-variant">
              Add this secret key to Google Authenticator or Authy, then enter the 6-digit code to verify:
            </p>
            <div className="p-3 rounded bg-surface-container-low font-mono text-center font-semibold select-all">
              {twoFaModal.secret}
            </div>
            <input
              type="text"
              aria-label="6-digit TOTP verification code"
              placeholder="6-digit TOTP code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink font-mono text-center"
              required
            />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setTwoFaModal(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
              <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Verify &amp; Enable</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
