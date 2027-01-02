import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { Button, EmptyState, FormField } from '../../components/ui';

export default function TempleSupportPage() {
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ subject: '', category: 'General', priority: 'medium', message: '' });
  const [replyText, setReplyText] = useState('');
  const [toast, setToast] = useState('');

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function load() {
    api.get('/admin/tickets').then(setTickets).catch(() => {});
  }

  function openTicket(id) {
    api.get(`/admin/tickets/${id}`).then(setSelected).catch(() => {});
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRaise(e) {
    e.preventDefault();
    const created = await api.post('/admin/tickets', form);
    setForm({ subject: '', category: 'General', priority: 'medium', message: '' });
    load();
    openTicket(created.id);
    showToast(`Support ticket ${created.ticket_code} raised!`);
  }

  async function handleReply(e) {
    e.preventDefault();
    if (!replyText.trim() || !selected) return;
    await api.post(`/admin/tickets/${selected.ticket.id}/reply`, { message: replyText });
    setReplyText('');
    openTicket(selected.ticket.id);
    load();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Platform Support Desk</h1>
          <p className="text-body-md text-on-surface-variant">
            Raise support requests to TempleOS Super Admin and track replies
          </p>
        </div>
        {toast && <span role="status" aria-live="polite" className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleRaise} className="lg:col-span-4 portal-card p-5 flex flex-col gap-3">
          <h2 className="font-title text-title-lg">Raise a Support Ticket</h2>
          <FormField label="Subject" required>
            <input type="text" placeholder="Subject *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2">
            <FormField label="Category" className="min-w-0">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
                {['General', 'Technical', 'Billing', 'Customization'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label="Priority" className="min-w-0">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink">
                {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </FormField>
          </div>
          <FormField label="Describe your issue" required>
            <textarea rows={3} placeholder="Describe your issue *" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
          </FormField>
          <Button type="submit" variant="primary" size="md">Submit Ticket</Button>
        </form>

        <section className="lg:col-span-8 portal-card overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-outline-variant divide-y divide-outline-variant">
              {tickets.length ? tickets.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => openTicket(t.id)}
                  className={`w-full text-left p-4 hover:bg-surface-container-low ${selected?.ticket.id === t.id ? 'bg-primary-container/40' : ''}`}
                >
                  <div className="flex justify-between gap-2 text-label-sm">
                    <span className="font-mono text-primary-text whitespace-nowrap">{t.ticket_code}</span>
                    <span className="capitalize whitespace-nowrap">{t.status.replace('_', ' ')}</span>
                  </div>
                  <div className="font-title text-title-md mt-1 break-words">{t.subject}</div>
                </button>
              )) : (
                <div className="p-4">
                  <EmptyState
                    title="No support tickets yet"
                    description="Raise a support ticket using the form to reach the TempleOS Super Admin team."
                  />
                </div>
              )}
            </div>
            <div className="md:col-span-7 p-4">
              {selected ? (
                <div className="flex flex-col gap-3">
                  <div className="font-display text-title-lg break-words">{selected.ticket.subject}</div>
                  <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                    {selected.messages.map((m) => (
                      <div key={m.id} className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-md">
                        <div className="text-label-sm text-on-surface-variant tabular-nums break-words">
                          <strong>{m.sender_email}</strong> • {new Date(m.created_at).toLocaleString('en-IN')}
                        </div>
                        <p className="mt-1 break-words">{m.message}</p>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleReply} className="flex gap-2 pt-2">
                    <input type="text" aria-label="Reply message" placeholder="Reply..." value={replyText} onChange={(e) => setReplyText(e.target.value)} className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline bg-surface text-ink" required />
                    <Button type="submit" variant="primary" size="md" className="shrink-0">Send</Button>
                  </form>
                </div>
              ) : (
                <EmptyState
                  title="No ticket selected"
                  description="Choose a ticket from the list to view the conversation and send a reply."
                />
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
