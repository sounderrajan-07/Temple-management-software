import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { Modal } from '../../components/ui';

export default function SupportTicketsPage() {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') || 'tickets');
  const [ticketsData, setTicketsData] = useState({ items: [], assignees: [], cannedResponses: [] });
  const [temples, setTemples] = useState([]);
  const [plans, setPlans] = useState([]);
  const [filters, setFilters] = useState(() => ({
    status: searchParams.get('status') || '',
    priority: searchParams.get('priority') || '',
    temple_id: searchParams.get('temple_id') || '',
    assigned_to_user_id: searchParams.get('assigned_to_user_id') || '',
    sla_breached: searchParams.get('sla_breached') || '',
  }));
  const [selected, setSelected] = useState(null); // { ticket, messages }
  const [replyText, setReplyText] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ temple_id: '', subject: '', category: 'General', priority: 'medium', message: '', attachments: [] });

  const [broadcasts, setBroadcasts] = useState([]);
  const [bForm, setBForm] = useState({ title: '', body: '', channel: 'both', segment: { plan_id: '', country: '', status: '' } });
  const [bPreview, setBPreview] = useState(null);
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function loadTickets() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    api.get(`/super/tickets?${qs.toString()}`).then(setTicketsData).catch(() => {});
  }

  function openTicket(id) {
    api.get(`/super/tickets/${id}`).then(setSelected).catch(() => {});
  }

  useEffect(() => {
    api.get('/temples').then(setTemples).catch(() => {});
    api.get('/super/plans').then(setPlans).catch(() => {});
    api.get('/super/broadcasts').then(setBroadcasts).catch(() => {});
  }, []);

  useEffect(() => {
    loadTickets();
  }, [filters]);

  async function handleCreateTicket(e) {
    e.preventDefault();
    const created = await api.post('/super/tickets', createForm);
    setShowCreate(false);
    setCreateForm({ temple_id: '', subject: '', category: 'General', priority: 'medium', message: '', attachments: [] });
    loadTickets();
    openTicket(created.id);
    showToast(`Ticket ${created.ticket_code} created.`);
  }

  async function updateTicketMeta(patch) {
    if (!selected) return;
    await api.patch(`/super/tickets/${selected.ticket.id}`, patch);
    loadTickets();
    openTicket(selected.ticket.id);
    showToast('Ticket updated.');
  }

  async function sendReply(e) {
    e.preventDefault();
    if (!replyText.trim() || !selected) return;
    await api.post(`/super/tickets/${selected.ticket.id}/messages`, {
      message: replyText,
      is_internal_note: isInternal,
    });
    setReplyText('');
    loadTickets();
    openTicket(selected.ticket.id);
    showToast(isInternal ? 'Internal note added.' : 'Reply sent & email notification logged.');
  }

  async function previewBroadcast(e) {
    e.preventDefault();
    const res = await api.post('/super/broadcasts/preview', { segment: bForm.segment });
    setBPreview(res);
  }

  async function confirmSendBroadcast() {
    await api.post('/super/broadcasts', bForm);
    setBPreview(null);
    setBForm({ title: '', body: '', channel: 'both', segment: { plan_id: '', country: '', status: '' } });
    api.get('/super/broadcasts').then(setBroadcasts);
    showToast('Broadcast delivered & logged!');
  }

  function handleAttachment(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCreateForm((prev) => ({
        ...prev,
        attachments: [...prev.attachments, { name: file.name, type: file.type, dataUrl: reader.result }],
      }));
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Support Tickets &amp; Broadcasts</h1>
          <p className="text-body-md text-on-surface-variant">
            SLA-tracked temple support desk, internal notes, canned responses &amp; segmented broadcasts
          </p>
        </div>
        <div className="flex items-center gap-2">
          {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
          <button onClick={() => setShowCreate(true)} className="min-h-[44px] px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
            + Create Ticket
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Support tickets and broadcasts">
        <button
          role="tab"
          aria-selected={tab === 'tickets'}
          onClick={() => setTab('tickets')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${tab === 'tickets' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'}`}
        >
          Support Tickets ({ticketsData.items.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === 'broadcast'}
          onClick={() => setTab('broadcast')}
          className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${tab === 'broadcast' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline-variant text-ink'}`}
        >
          Broadcast to Temples ({broadcasts.length})
        </button>
      </div>

      {tab === 'tickets' && (
        <>
          <section className="portal-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select aria-label="Filter tickets by status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Statuses</option>
              {['open', 'in_progress', 'waiting', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
            <select aria-label="Filter tickets by priority" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Priorities</option>
              {['urgent', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select aria-label="Filter tickets by temple" value={filters.temple_id} onChange={(e) => setFilters({ ...filters, temple_id: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Temples</option>
              {temples.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select aria-label="Filter tickets by assignee" value={filters.assigned_to_user_id} onChange={(e) => setFilters({ ...filters, assigned_to_user_id: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Assignees</option>
              {ticketsData.assignees.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
            <label className="min-h-[44px] flex items-center gap-2 text-body-md">
              <input type="checkbox" checked={filters.sla_breached === 'true'} onChange={(e) => setFilters({ ...filters, sla_breached: e.target.checked ? 'true' : '' })} className="w-4 h-4 accent-error shrink-0" />
              SLA Breached Only
            </label>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-5 portal-card overflow-hidden divide-y divide-outline-variant max-h-[70vh] overflow-y-auto">
              {ticketsData.items.map((t) => (
                <button
                  key={t.id}
                  onClick={() => openTicket(t.id)}
                  className={`w-full text-left p-4 hover:bg-surface-container-low ${selected?.ticket.id === t.id ? 'bg-primary-container/40' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-label-sm text-primary-text">{t.ticket_code}</span>
                    <div className="flex flex-wrap gap-1">
                      {t.is_sla_breached && (
                        <span className="px-2 py-0.5 rounded bg-error text-on-error text-[10px] font-bold">SLA BREACHED</span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-surface-container text-label-sm capitalize">{t.priority}</span>
                      <span className="px-2 py-0.5 rounded-full bg-status-pending-bg text-status-pending text-label-sm capitalize">{t.status.replace('_', ' ')}</span>
                    </div>
                  </div>
                  <div className="font-title text-title-md mt-1">{t.subject}</div>
                  <div className="text-label-sm text-on-surface-variant mt-0.5">
                    {t.temple_name} • Assignee: {t.assigned_to_email || 'Unassigned'}
                  </div>
                </button>
              ))}
              {ticketsData.items.length === 0 && (
                <div className="p-8 text-center text-on-surface-variant">No tickets match these filters. Clear a filter or create a ticket on behalf of a temple.</div>
              )}
            </section>

            <section className="lg:col-span-7 portal-card p-5">
              {selected ? (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap justify-between gap-2 border-b border-outline-variant pb-3">
                    <div>
                      <div className="font-mono text-label-sm text-primary-text">
                        {selected.ticket.ticket_code} • SLA Due: {new Date(selected.ticket.sla_due_at).toLocaleString('en-IN')}
                        {selected.ticket.is_sla_breached && <span className="ml-2 text-error font-bold">(OVERDUE)</span>}
                      </div>
                      <h2 className="font-display text-headline-md">{selected.ticket.subject}</h2>
                      <div className="text-label-md text-on-surface-variant">{selected.ticket.temple_name} • {selected.ticket.category}</div>
                    </div>
                    <div className="flex flex-wrap gap-2 items-start">
                      <select
                        aria-label="Assign ticket to team member"
                        value={selected.ticket.assigned_to_user_id || ''}
                        onChange={(e) => updateTicketMeta({ assigned_to_user_id: e.target.value || null })}
                        className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                      >
                        <option value="">Unassigned</option>
                        {ticketsData.assignees.map((a) => (
                          <option key={a.id} value={a.id}>{a.full_name} ({a.role.replace('_', ' ')})</option>
                        ))}
                      </select>
                      <select
                        aria-label="Ticket priority"
                        value={selected.ticket.priority}
                        onChange={(e) => updateTicketMeta({ priority: e.target.value })}
                        className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                      >
                        {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                      <select
                        aria-label="Ticket status"
                        value={selected.ticket.status}
                        onChange={(e) => updateTicketMeta({ status: e.target.value })}
                        className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink text-label-md"
                      >
                        {['open', 'in_progress', 'waiting', 'resolved', 'closed'].map((s) => (
                          <option key={s} value={s}>{s.replace('_', ' ')}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2.5 max-h-72 overflow-y-auto">
                    {selected.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3 rounded-DEFAULT border ${
                          m.is_internal_note
                            ? 'bg-tertiary-container/60 border-tertiary/40'
                            : 'bg-surface-container-low border-outline-variant'
                        }`}
                      >
                        <div className="flex justify-between text-label-sm text-on-surface-variant">
                          <span>
                            <strong>{m.sender_email}</strong> ({m.sender_role})
                            {m.is_internal_note && <span className="ml-2 px-1.5 py-0.5 rounded bg-tertiary text-on-tertiary text-[10px]">INTERNAL NOTE</span>}
                          </span>
                          <span>{new Date(m.created_at).toLocaleString('en-IN')}</span>
                        </div>
                        <p className="text-body-md mt-1">{m.message}</p>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={sendReply} className="flex flex-col gap-2 pt-3 border-t border-outline-variant">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'TA: 80G Resent', text: 'வணக்கம்! உங்கள் 80G ரசீது மீண்டும் அனுப்பப்பட்டுள்ளது.' },
                        { label: 'TA: Darshan Synced', text: 'வணக்கம்! நேரடி தரிசன நிலை புதுப்பிக்கப்பட்டது.' },
                        { label: 'EN: Grace Extended', text: 'Namaste! Your subscription grace period has been extended by 7 days.' },
                      ].map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => setReplyText(tpl.text)}
                          className="min-h-[44px] px-3 py-1.5 rounded bg-tertiary-container/60 text-on-tertiary-container text-label-sm hover:bg-tertiary-container"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        aria-label="Insert canned response"
                        value=""
                        onChange={(e) => e.target.value && setReplyText(e.target.value)}
                        className="min-h-[44px] px-3 py-2 rounded border border-outline bg-surface text-ink text-label-sm"
                      >
                        <option value="">Insert Canned Response...</option>
                        {ticketsData.cannedResponses.map((c) => (
                          <option key={c.label} value={c.text}>{c.label}</option>
                        ))}
                      </select>
                      <label className="min-h-[44px] flex items-center gap-2 text-label-md">
                        <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} className="w-4 h-4 accent-primary" />
                        Internal Note (hidden from temple)
                      </label>
                    </div>
                    <textarea
                      aria-label="Support reply message"
                      rows={3}
                      placeholder={isInternal ? 'Write internal support note...' : 'Reply to temple admin (triggers email notification)...'}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink"
                      required
                    />
                    <div className="flex justify-end">
                      <button type="submit" className={`min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md ${isInternal ? 'bg-tertiary text-on-tertiary' : 'bg-primary text-on-primary'}`}>
                        {isInternal ? 'Add Internal Note' : 'Send Reply to Temple'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="p-8 text-center text-on-surface-variant">Select a ticket to view conversation &amp; SLA details.</div>
              )}
            </section>
          </div>
        </>
      )}

      {tab === 'broadcast' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={previewBroadcast} className="lg:col-span-5 portal-card p-5 flex flex-col gap-3">
            <h2 className="font-title text-title-lg">Broadcast to Temples</h2>
            <input type="text" aria-label="Broadcast announcement title" placeholder="Announcement Title *" value={bForm.title} onChange={(e) => setBForm({ ...bForm, title: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
            <textarea aria-label="Broadcast message body" rows={3} placeholder="Message body *" value={bForm.body} onChange={(e) => setBForm({ ...bForm, body: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
            <select aria-label="Broadcast delivery channel" value={bForm.channel} onChange={(e) => setBForm({ ...bForm, channel: e.target.value })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="both">Email + In-App</option>
              <option value="in_app">In-App Only</option>
              <option value="email">Email Only</option>
            </select>
            <div className="text-label-md font-semibold pt-2">Target Segment (leave blank for all)</div>
            <select aria-label="Target segment plan" value={bForm.segment.plan_id} onChange={(e) => setBForm({ ...bForm, segment: { ...bForm.segment, plan_id: e.target.value } })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
              <option value="">All Plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="text" aria-label="Target segment country" placeholder="Country (e.g. India)" value={bForm.segment.country} onChange={(e) => setBForm({ ...bForm, segment: { ...bForm.segment, country: e.target.value } })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" />
              <select aria-label="Target segment temple status" value={bForm.segment.status} onChange={(e) => setBForm({ ...bForm, segment: { ...bForm.segment, status: e.target.value } })} className="min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
                <option value="">Any Status</option>
                <option value="verified">Verified</option>
                <option value="pending">Pending</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <button type="submit" className="min-h-[44px] py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label">
              Preview Recipients &amp; Confirm
            </button>
          </form>

          <section className="lg:col-span-7 portal-card overflow-hidden">
            <div className="px-5 py-4 border-b border-outline-variant">
              <h2 className="font-title text-title-lg">Broadcast Delivery Logs</h2>
            </div>
            <div className="divide-y divide-outline-variant">
              {broadcasts.map((b) => (
                <div key={b.id} className="p-4">
                  <div className="flex justify-between items-center">
                    <strong className="text-title-md">{b.title}</strong>
                    <span className="px-2 py-0.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-sm">
                      Sent to {b.recipient_count} temples ({b.channel})
                    </span>
                  </div>
                  <p className="text-body-md text-on-surface-variant mt-1">{b.body}</p>
                  <div className="text-label-sm text-on-surface-variant mt-1 tabular-nums">
                    {new Date(b.created_at).toLocaleString('en-IN')} • By {b.created_by}
                  </div>
                </div>
              ))}
              {broadcasts.length === 0 && <div className="p-6 text-on-surface-variant">No platform broadcasts sent yet.</div>}
            </div>
          </section>
        </div>
      )}

      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Ticket on Behalf of Temple"
      >
        <form onSubmit={handleCreateTicket} className="flex flex-col gap-3">
          <select aria-label="Ticket temple" value={createForm.temple_id} onChange={(e) => setCreateForm({ ...createForm, temple_id: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required>
            <option value="">Select Temple *</option>
            {temples.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input type="text" aria-label="Ticket subject" placeholder="Subject *" value={createForm.subject} onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select aria-label="Ticket category" value={createForm.category} onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
              {['General', 'Technical', 'Billing', 'Verification', 'Customization'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <select aria-label="Ticket priority" value={createForm.priority} onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })} className="px-3 py-2 min-h-[44px] rounded-DEFAULT border border-outline bg-surface text-ink">
              {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <textarea aria-label="Ticket description" rows={3} placeholder="Description *" value={createForm.message} onChange={(e) => setCreateForm({ ...createForm, message: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
          <input type="file" aria-label="Attach file" onChange={handleAttachment} className="w-full text-label-sm text-on-surface-variant file:mr-3 file:min-h-[44px] file:px-3 file:py-2 file:rounded-DEFAULT file:border file:border-outline file:bg-surface-container-low file:text-ink file:font-semibold hover:file:bg-surface-container file:cursor-pointer" />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
            <button type="submit" className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">Create Ticket</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(bPreview)}
        onClose={() => setBPreview(null)}
        title="Confirm Broadcast Send"
      >
        {bPreview && (
          <div className="flex flex-col gap-3">
            <p className="text-body-md">
              You are about to send <strong>&quot;{bForm.title}&quot;</strong> via <strong>{bForm.channel}</strong> to{' '}
              <strong>{bPreview.recipientCount}</strong> temple(s):
            </p>
            <div className="max-h-36 overflow-y-auto border border-outline-variant rounded-DEFAULT p-2 text-label-md">
              {bPreview.recipients.map((r) => (
                <div key={r.id}>• {r.name} ({r.city}, {r.country})</div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setBPreview(null)} className="px-4 py-2 min-h-[44px] rounded-DEFAULT border border-outline">Cancel</button>
              <button type="button" onClick={confirmSendBroadcast} className="px-4 py-2 min-h-[44px] rounded-DEFAULT bg-primary text-on-primary font-label">
                Confirm &amp; Send ({bPreview.recipientCount})
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
