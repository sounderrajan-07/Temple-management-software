import React, { useEffect, useState } from 'react';
import { api } from '../../api';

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
        {toast && <span className="px-3 py-1.5 rounded bg-status-confirmed-bg text-status-confirmed text-label-md">{toast}</span>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleRaise} className="lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-lg">Raise a Support Ticket</h2>
          <input type="text" placeholder="Subject *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
          <div className="grid grid-cols-2 gap-2">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline">
              {['General', 'Technical', 'Billing', 'Customization'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline">
              {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <textarea rows={3} placeholder="Describe your issue *" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
          <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label">Submit Ticket</button>
        </form>

        <section className="lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-5 border-r border-outline-variant divide-y divide-outline-variant">
              {tickets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => openTicket(t.id)}
                  className={`w-full text-left p-4 hover:bg-surface-container-low ${selected?.ticket.id === t.id ? 'bg-primary-container/40' : ''}`}
                >
                  <div className="flex justify-between text-label-sm">
                    <span className="font-mono text-primary-text">{t.ticket_code}</span>
                    <span className="capitalize">{t.status.replace('_', ' ')}</span>
                  </div>
                  <div className="font-title text-title-md mt-1">{t.subject}</div>
                </button>
              ))}
              {tickets.length === 0 && <div className="p-6 text-on-surface-variant">No tickets raised yet.</div>}
            </div>
            <div className="md:col-span-7 p-4">
              {selected ? (
                <div className="flex flex-col gap-3">
                  <div className="font-display text-title-lg">{selected.ticket.subject}</div>
                  <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                    {selected.messages.map((m) => (
                      <div key={m.id} className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-md">
                        <div className="text-label-sm text-on-surface-variant">
                          <strong>{m.sender_email}</strong> • {new Date(m.created_at).toLocaleString('en-IN')}
                        </div>
                        <p className="mt-1">{m.message}</p>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleReply} className="flex gap-2 pt-2">
                    <input type="text" placeholder="Reply..." value={replyText} onChange={(e) => setReplyText(e.target.value)} className="flex-1 px-3 py-2 rounded-DEFAULT border border-outline" required />
                    <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">Send</button>
                  </form>
                </div>
              ) : (
                <div className="p-6 text-on-surface-variant">Select a ticket to view replies.</div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
