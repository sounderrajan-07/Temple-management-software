import React, { useEffect, useState } from 'react';
import { api } from '../../api';

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [temples, setTemples] = useState([]);
  const [filters, setFilters] = useState({ actor: '', temple_id: '', action: '', from: '', to: '', limit: 200 });
  const [detail, setDetail] = useState(null);

  function load() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    api.get(`/super/audit-logs?${qs.toString()}`).then(setLogs).catch(() => {});
  }

  useEffect(() => {
    api.get('/temples').then(setTemples).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [filters]);

  function exportCsv() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = 'ID,Timestamp,Actor,Role,Action,EntityType,EntityID,Temple,IP,OldValue,NewValue\n';
    const rows = logs
      .map((l) =>
        [
          l.id,
          l.created_at,
          l.actor_email,
          l.actor_role,
          l.action,
          l.entity_type,
          l.entity_id,
          l.temple_name || l.temple_id || '',
          l.ip_address || '',
          JSON.stringify(l.old_value || {}),
          JSON.stringify(l.new_value || {}),
        ]
          .map(esc)
          .join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'templeos-audit-logs.csv';
    a.click();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Immutable Audit Logs</h1>
          <p className="text-body-md text-on-surface-variant">
            Append-only log of all platform, tenant, billing, customization, and impersonation actions
          </p>
        </div>
        <button onClick={exportCsv} className="px-4 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest font-label text-label-md">
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input
          type="text"
          placeholder="Filter by actor email..."
          value={filters.actor}
          onChange={(e) => setFilters({ ...filters, actor: e.target.value })}
          className="px-3 py-2 rounded-DEFAULT border border-outline"
        />
        <select
          value={filters.temple_id}
          onChange={(e) => setFilters({ ...filters, temple_id: e.target.value })}
          className="px-3 py-2 rounded-DEFAULT border border-outline"
        >
          <option value="">All Temples</option>
          {temples.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input
          type="text"
          placeholder="Action (e.g. temple.suspended)"
          value={filters.action}
          onChange={(e) => setFilters({ ...filters, action: e.target.value })}
          className="px-3 py-2 rounded-DEFAULT border border-outline"
        />
        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
          className="px-3 py-2 rounded-DEFAULT border border-outline"
        />
        <input
          type="date"
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
          className="px-3 py-2 rounded-DEFAULT border border-outline"
        />
      </section>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-body-md">
            <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Temple</th>
                <th className="px-4 py-3">IP</th>
                <th className="px-4 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-surface-container-low/50">
                  <td className="px-4 py-3 font-mono text-label-sm">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3">
                    <div>{l.actor_email}</div>
                    <div className="text-label-sm text-on-surface-variant">{l.actor_role}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-label-md text-primary-text">{l.action}</td>
                  <td className="px-4 py-3">{l.entity_type} #{l.entity_id || '—'}</td>
                  <td className="px-4 py-3">{l.temple_name || (l.temple_id ? `#${l.temple_id}` : 'Platform')}</td>
                  <td className="px-4 py-3 font-mono text-label-sm">{l.ip_address || '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => setDetail(l)} className="px-2.5 py-1 rounded border border-outline text-label-sm">
                      Inspect Diff
                    </button>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan="7" className="px-5 py-8 text-center text-on-surface-variant">No audit entries match filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {detail && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest rounded-md p-6 max-w-2xl w-full flex flex-col gap-4 border border-outline-variant">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="font-display text-headline-md">{detail.action}</h3>
                <div className="text-label-md text-on-surface-variant">
                  {detail.actor_email} • {new Date(detail.created_at).toLocaleString('en-IN')} • IP: {detail.ip_address || '—'}
                </div>
              </div>
              <button onClick={() => setDetail(null)} className="font-bold">✕</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="text-label-md font-semibold mb-1">Old Value</div>
                <pre className="p-3 rounded bg-surface-container-low border text-xs overflow-x-auto max-h-60">
                  {JSON.stringify(detail.old_value, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-label-md font-semibold mb-1">New Value</div>
                <pre className="p-3 rounded bg-surface-container-low border text-xs overflow-x-auto max-h-60">
                  {JSON.stringify(detail.new_value, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
