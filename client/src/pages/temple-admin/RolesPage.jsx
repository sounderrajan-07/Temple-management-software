import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useToast } from '../../context/ToastContext';
import { useDensity } from '../../context/DensityContext';

export default function RolesPage() {
  const toast = useToast();
  const { density } = useDensity();
  const [permissions, setPermissions] = useState([]);
  const [users, setUsers] = useState([]);

  function load() {
    api.get('/rbac/permissions').then(setPermissions);
    api.get('/rbac/users').then(setUsers);
  }

  useEffect(() => {
    load();
  }, []);

  async function togglePerm(row, field) {
    await api.patch(`/rbac/permissions/${row.id}`, { [field]: !row[field] });
    toast.push(`Updated ${row.role_name} (${row.module})`, { tone: 'success' });
    load();
  }

  async function changeUserRole(userId, role) {
    await api.patch(`/rbac/users/${userId}/role`, { role });
    toast.push('Staff role updated', { tone: 'success' });
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Role &amp; Permission Matrix</h1>
        <p className="text-body-md text-on-surface-variant">
          Fine-grained RBAC controls persisted in PostgreSQL for temple staff &amp; priests
        </p>
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant">
          <h2 className="font-title text-title-lg">Module Permissions</h2>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant sticky top-0">
              <tr>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Module</th>
                <th className="px-4 py-3 text-center">View</th>
                <th className="px-4 py-3 text-center">Create</th>
                <th className="px-4 py-3 text-center">Edit</th>
                <th className="px-4 py-3 text-center">Delete</th>
                <th className="px-4 py-3 text-center">Approve</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {permissions.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-2.5 capitalize font-medium">{p.role_name.replace('_', ' ')}</td>
                  <td className="px-5 py-2.5">{p.module}</td>
                  {['can_view', 'can_create', 'can_edit', 'can_delete', 'can_approve'].map((field) => (
                    <td key={field} className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={p[field]}
                        onChange={() => togglePerm(p, field)}
                        className="w-4 h-4 accent-primary rounded cursor-pointer"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant">
          <h2 className="font-title text-title-lg">Assigned Users &amp; Multi-Role Access</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Email</th>
                <th className="px-5 py-3">Phone</th>
                <th className="px-5 py-3">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-5 py-3 font-medium">{u.full_name}</td>
                  <td className="px-5 py-3 text-on-surface-variant">{u.email}</td>
                  <td className="px-5 py-3 font-mono text-label-md">{u.phone || '—'}</td>
                  <td className="px-5 py-3">
                    <select
                      value={u.role}
                      onChange={(e) => changeUserRole(u.id, e.target.value)}
                      className="px-2.5 py-1 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
                    >
                      {['super_admin', 'temple_admin', 'priest', 'accountant', 'counter_staff', 'devotee'].map((r) => (
                        <option key={r} value={r}>
                          {r.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
