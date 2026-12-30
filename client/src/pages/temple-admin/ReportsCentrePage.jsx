import React, { useEffect, useState } from 'react';
import { api, formatINR } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, EmptyState, FormField, KpiCard, StatusBadge } from '../../components/ui';

export default function ReportsCentrePage() {
  const toast = useToast();
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState(null);
  const [presets, setPresets] = useState([]);
  const [presetForm, setPresetForm] = useState({
    name: 'Daily Collection to Trustee',
    report_type: 'daily_collection',
    schedule_cron: 'daily',
    recipient_email: 'trustee@kapaleeshwarar.org',
  });

  function load() {
    api.get(`/reports/centre?from=${from}&to=${to}`).then(setReport).catch(() => {});
    api.get('/reports/presets').then(setPresets).catch(() => {});
  }

  useEffect(() => {
    load();
  }, [from, to]);

  async function savePreset(e) {
    e.preventDefault();
    try {
      await api.post('/reports/presets', { ...presetForm, filters: { from, to } });
      toast.push('Report schedule / preset saved', { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to save preset', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Unified Reports Centre</h1>
          <p className="text-body-md text-on-surface-variant">
            Cross-module operational &amp; financial reports, saved presets, and scheduled trustee emails
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Report from date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="min-h-[44px] px-3 py-1.5 rounded border border-outline tabular-nums"
          />
          <span className="text-label-md text-on-surface-variant">to</span>
          <input
            type="date"
            aria-label="Report to date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="min-h-[44px] px-3 py-1.5 rounded border border-outline tabular-nums"
          />
          <Button variant="outline" size="sm" icon="print" onClick={() => window.print()}>Print / PDF</Button>
        </div>
      </div>

      {report && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <KpiCard label="Bookings Revenue" value={formatINR(report.bookings.total)} subtext={`${report.bookings.count} bookings`} to="/admin/bookings" />
          <KpiCard label="80G Donations" value={formatINR(report.donations.total)} subtext={`${report.donations.count} receipts`} accent="success" to="/admin/donations" />
          <KpiCard label="Net Trust Surplus" value={formatINR(report.finance.net)} subtext={`Exp: ${formatINR(report.finance.expense)}`} accent="primary" to="/admin/finance" />
          <KpiCard label="Annadhanam Meals" value={report.annadhanam.meals} subtext={`${report.annadhanam.sessions} sessions`} to="/admin/annadhanam" />
          <KpiCard label="Low Stock Alerts" value={report.inventory.low_stock || 0} subtext={`Of ${report.inventory.total_items} items`} to="/admin/inventory" />
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Saved Report Presets &amp; Email Schedules</h2>
          {presets.length ? (
            <DataTable
              rows={presets}
              emptyMessage="No saved report presets yet."
              columns={[
                { key: 'name', label: 'Preset Name', className: 'font-medium min-w-[160px]' },
                { key: 'report_type', label: 'Report Type', className: 'whitespace-nowrap' },
                { key: 'schedule_cron', label: 'Schedule', className: 'whitespace-nowrap', render: (p) => <StatusBadge status={p.schedule_cron === 'none' ? 'draft' : 'confirmed'} label={p.schedule_cron} /> },
                { key: 'recipient_email', label: 'Recipient', className: 'whitespace-nowrap', render: (p) => p.recipient_email || '—' },
              ]}
            />
          ) : (
            <EmptyState
              title="No saved report presets yet"
              description="Use the Schedule Email Report form to save a report preset or schedule a report email to a trustee."
            />
          )}
        </section>

        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-3">Schedule Email Report</h2>
          <form onSubmit={savePreset} className="flex flex-col gap-3">
            <FormField label="Preset Name" required>
              <input type="text" value={presetForm.name} onChange={(e) => setPresetForm({ ...presetForm, name: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline" required />
            </FormField>
            <FormField label="Frequency">
              <select value={presetForm.schedule_cron} onChange={(e) => setPresetForm({ ...presetForm, schedule_cron: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline">
                <option value="daily">Daily Collection (Trustee)</option>
                <option value="weekly">Weekly Summary</option>
                <option value="none">Manual Preset Only</option>
              </select>
            </FormField>
            <FormField label="Recipient Email">
              <input type="email" value={presetForm.recipient_email} onChange={(e) => setPresetForm({ ...presetForm, recipient_email: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline" />
            </FormField>
            <Button type="submit" variant="primary" size="md" icon="schedule_send">Save &amp; Schedule</Button>
          </form>
        </section>
      </div>
    </div>
  );
}
