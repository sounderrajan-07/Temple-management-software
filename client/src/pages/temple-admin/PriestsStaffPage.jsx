import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useToast } from '../../context/ToastContext';
import { Button, DataTable, EmptyState, FormField, IstDateInput, StatusBadge } from '../../components/ui';

export default function PriestsStaffPage() {
  const toast = useToast();
  const [data, setData] = useState({ staff: [], roster: [], assignedBookings: [] });
  const [form, setForm] = useState({
    staff_name: '',
    role_type: 'priest',
    department: 'Sanctum',
    specialization: 'Agama / Abhishekam',
    shift_date: new Date().toISOString().slice(0, 10),
    shift_slot: 'Morning (06:00 - 12:30)',
    duty_note: '',
    leave_status: 'on_duty',
    attendance: 'present',
  });

  function load() {
    api.get('/ops/staff-roster').then(setData).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    try {
      await api.post('/ops/staff-roster', form);
      toast.push('Roster / attendance recorded', { tone: 'success' });
      setForm({ ...form, staff_name: '', duty_note: '' });
      load();
    } catch (err) {
      toast.push(err.message || 'Failed to save roster', { tone: 'error' });
    }
  }

  async function handleLeaveAction(id, leave_status) {
    try {
      await api.patch(`/ops/staff-roster/${id}/leave`, { leave_status });
      toast.push(`Leave ${leave_status.replace('_', ' ')}`, { tone: 'success' });
      load();
    } catch (err) {
      toast.push(err.message || 'Approval failed', { tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-headline-lg text-on-surface">Priests &amp; Staff Operations</h1>
        <p className="text-body-md text-on-surface-variant">
          Duty roster, attendance, leave approvals, and assigned pooja history
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <h2 className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Duty Roster &amp; Leave Queue</h2>
            {data.roster.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon="badge"
                  title="No roster shifts logged yet"
                  description="Add a shift, attendance, or leave entry using the form to build the duty roster."
                />
              </div>
            ) : (
              <DataTable
                rows={data.roster}
                emptyMessage="No roster shifts logged yet."
                columns={[
                  { key: 'staff_name', label: 'Staff / Priest', render: (r) => <div><div className="font-medium">{r.staff_name}</div><div className="text-label-sm text-on-surface-variant">{r.department} • {r.role_type}</div></div> },
                  { key: 'shift_date', label: 'Date', className: 'tabular-nums whitespace-nowrap', render: (r) => new Date(r.shift_date).toLocaleDateString('en-IN') },
                  { key: 'shift_slot', label: 'Shift', className: 'whitespace-nowrap' },
                  { key: 'attendance', label: 'Attendance', render: (r) => <StatusBadge status={r.attendance === 'present' ? 'confirmed' : 'pending'} label={r.attendance} /> },
                  { key: 'leave_status', label: 'Leave', render: (r) => <StatusBadge status={r.leave_status === 'leave_approved' ? 'completed' : r.leave_status === 'leave_pending' ? 'pending' : 'active'} label={r.leave_status.replace('_', ' ')} /> },
                ]}
                renderRowActions={(r) =>
                  r.leave_status === 'leave_pending' && (
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="primary" onClick={() => handleLeaveAction(r.id, 'leave_approved')}>Approve</Button>
                      <Button size="sm" variant="danger" onClick={() => handleLeaveAction(r.id, 'leave_rejected')}>Reject</Button>
                    </div>
                  )
                }
              />
            )}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-card overflow-hidden">
            <h2 className="px-5 py-3.5 border-b border-outline-variant font-title text-title-lg">Assigned Pooja History</h2>
            {(data.assignedBookings || []).length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon="assignment"
                  title="No assigned pooja history yet"
                  description="Bookings assigned to priests will appear here once poojas are scheduled."
                />
              </div>
            ) : (
              <DataTable
                rows={data.assignedBookings || []}
                columns={[
                  { key: 'booking_code', label: 'Code', className: 'font-mono text-primary whitespace-nowrap' },
                  { key: 'service_name', label: 'Pooja' },
                  { key: 'priest_name', label: 'Priest' },
                  { key: 'time_slot', label: 'Slot', className: 'tabular-nums whitespace-nowrap' },
                  { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
                ]}
                pageSize={6}
              />
            )}
          </div>
        </section>

        <section className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-card">
          <h2 className="font-title text-title-lg mb-4">Add Shift / Attendance / Leave</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <FormField label="Staff / Priest Name" required>
              <input type="text" value={form.staff_name} onChange={(e) => setForm({ ...form, staff_name: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline" required />
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Role Type">
                <select value={form.role_type} onChange={(e) => setForm({ ...form, role_type: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline">
                  <option value="priest">Priest</option>
                  <option value="staff">Staff</option>
                </select>
              </FormField>
              <FormField label="Department">
                <input type="text" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline" />
              </FormField>
            </div>
            <IstDateInput label="Shift Date" value={form.shift_date} onChange={(e) => setForm({ ...form, shift_date: e.target.value })} />
            <FormField label="Leave / Duty Status">
              <select value={form.leave_status} onChange={(e) => setForm({ ...form, leave_status: e.target.value })} className="min-h-[44px] px-2.5 py-1.5 rounded border border-outline">
                <option value="on_duty">On Duty</option>
                <option value="leave_pending">Request Leave</option>
              </select>
            </FormField>
            <Button type="submit" variant="primary" size="md">Save Roster Entry</Button>
          </form>
        </section>
      </div>
    </div>
  );
}
