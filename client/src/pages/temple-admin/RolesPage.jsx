import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useToast } from '../../context/ToastContext';
import { useDensity } from '../../context/DensityContext';
import { EmptyState } from '../../components/ui';

const PERMISSION_FIELDS = [
  ['can_view', 'View'],
  ['can_create', 'Create'],
  ['can_edit', 'Edit'],
  ['can_delete', 'Delete'],
  ['can_approve', 'Approve'],
];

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
        {permissions.length ? (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full min-w-[760px] text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant sticky top-0">
                <tr>
                  <th className="px-5 py-3 whitespace-nowrap">Role</th>
                  <th className="px-5 py-3 whitespace-nowrap">Module</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">View</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">Create</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">Edit</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">Delete</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">Approve</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {permissions.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-2.5 capitalize font-medium whitespace-nowrap">{p.role_name.replace('_', ' ')}</td>
                    <td className="px-5 py-2.5 whitespace-nowrap">{p.module}</td>
                    {PERMISSION_FIELDS.map(([field, action]) => (
                      <td key={field} className="px-4 py-1.5 text-center">
                        <label className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={p[field]}
                            onChange={() => togglePerm(p, field)}
                            aria-label={`${p.role_name.replace(/_/g, ' ')} ${p.module} ${action} permission`}
                            className="w-4 h-4 accent-primary rounded cursor-pointer"
                          />
                        </label>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4">
            <EmptyState
              title="No role permissions configured yet"
              description="Permission rows will appear here once roles and modules are available for this temple."
            />
          </div>
        )}
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant">
          <h2 className="font-title text-title-lg">Assigned Users &amp; Multi-Role Access</h2>
        </div>
        {users.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-body-md">
              <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                <tr>
                  <th className="px-5 py-3 whitespace-nowrap">Name</th>
                  <th className="px-5 py-3 whitespace-nowrap">Email</th>
                  <th className="px-5 py-3 whitespace-nowrap">Phone</th>
                  <th className="px-5 py-3 whitespace-nowrap">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-medium whitespace-nowrap">{u.full_name}</td>
                    <td className="px-5 py-3 text-on-surface-variant whitespace-nowrap">{u.email}</td>
                    <td className="px-5 py-3 tabular-nums text-label-md whitespace-nowrap">{u.phone || '—'}</td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <select
                        value={u.role}
                        onChange={(e) => changeUserRole(u.id, e.target.value)}
                        aria-label={`Role for ${u.full_name}`}
                        className="w-full min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md"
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
        ) : (
          <div className="p-4">
            <EmptyState
              title="No staff users assigned yet"
              description="Staff members and priests added to this temple will appear here for role assignment."
            />
          </div>
        )}
      </section>
    </div>
  );
}
