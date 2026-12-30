import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { EmptyState, FormField, StatusBadge } from '../../components/ui';

const TEMPLATES = [
  {
    label: 'Festival Reminder (EN)',
    lang: 'en',
    priority: 'festival',
    title: 'Karthigai Deepam — Sacred Lamp Lighting at 06:00 PM',
    body: 'Namaste! Join us at Sri Kapaleeshwarar Temple for Karthigai Deepam Mahotsavam. East Gopuram senior citizen queue is open. Prasadam will be distributed after Maha Deeparadhana.',
  },
  {
    label: 'Pradosham Timing (TA)',
    lang: 'ta',
    priority: 'urgent',
    title: 'பிரதோஷ அபிஷேகம் — மாலை 04:30 மணி',
    body: 'வணக்கம்! இன்று பிரதோஷ சிறப்பு அபிஷேகம் மாலை 04:30 மணிக்கு தொடங்கும். முன்பதிவு செய்த பக்தர்கள் 20 நிமிடங்களுக்கு முன் சன்னதிக்கு வரவும்.',
  },
  {
    label: 'Annadhanam Update (HI)',
    lang: 'hi',
    priority: 'normal',
    title: 'दैनिक अन्नदानम एवं प्रसाद सेवा सूचना',
    body: 'नमस्ते! आज दोपहर 12:00 बजे से अन्नकूडम में महाप्रसाद एवं अन्नदानम सेवा उपलब्ध है। आप ऑनलाइन 80G दान रसीद भी प्राप्त कर सकते हैं।',
  },
];

export default function CommunicationsPage({ onDarshanUpdated }) {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const t = searchParams.get('tab');
    const act = searchParams.get('action');
    if (act === 'broadcast') return 'broadcast';
    if (t === 'logs') return 'logs';
    return 'helpdesk';
  });
  const [darshan, setDarshan] = useState({
    darshan_status: 'Sarva Darshan Open',
    queue_wait_mins: 15,
    next_aarti_name: 'Sayarakshai Deeparadhana',
    next_aarti_time: '06:30 PM',
    prasad_status: 'Annadhanam & Laddu Prasadam Available',
    advisory_note: '',
  });
  const [announcements, setAnnouncements] = useState([]);
  const [messages, setMessages] = useState([]);
  const [logs, setLogs] = useState([]);
  const [broadcastForm, setBroadcastForm] = useState({
    title: '',
    body: '',
    audience: 'all_devotees',
    segment_tag: 'VIP',
    festival_id: '',
    channel: 'WhatsApp',
    language: 'en',
    priority: 'normal',
    scheduled_at: '',
  });
  const [replyDrafts, setReplyDrafts] = useState({});
  const [toast, setToast] = useState('');
  const [listeningId, setListeningId] = useState(null);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  function loadAll() {
    api.get('/communications/darshan').then((d) => d && setDarshan(d));
    api.get('/communications/announcements').then(setAnnouncements);
    api.get('/communications/messages').then(setMessages);
    api.get('/communications/logs').then(setLogs);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function saveDarshan(e) {
    e.preventDefault();
    const updated = await api.put('/communications/darshan', {
      ...darshan,
      queue_wait_mins: Number(darshan.queue_wait_mins),
    });
    setDarshan(updated);
    if (onDarshanUpdated) onDarshanUpdated(updated);
    showToast('Live Darshan & Queue Status published to Website & Mobile App!');
  }

  async function sendBroadcast(e) {
    e.preventDefault();
    await api.post('/communications/announcements', broadcastForm);
    setBroadcastForm({ title: '', body: '', audience: 'all_devotees', channel: 'whatsapp_template', language: 'en', priority: 'normal' });
    loadAll();
    showToast('Broadcast sent & logged in Notification Audit!');
  }

  async function sendReply(msg) {
    const reply_text = replyDrafts[msg.id];
    if (!reply_text) return;
    await api.patch(`/communications/messages/${msg.id}/reply`, {
      reply_text,
      replied_by: 'Pt. Subramanian Shastri',
      status: 'replied',
    });
    setReplyDrafts({ ...replyDrafts, [msg.id]: '' });
    loadAll();
    showToast(`Reply sent to ${msg.devotee_name}!`);
  }

  function startVoiceDictation(msgId) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Voice dictation requires Chrome/Edge Web Speech API.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setListeningId(msgId);
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setReplyDrafts((prev) => ({
        ...prev,
        [msgId]: ((prev[msgId] || '') + ' ' + transcript).trim(),
      }));
      setListeningId(null);
    };
    recognition.onerror = () => setListeningId(null);
    recognition.onend = () => setListeningId(null);
    recognition.start();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">Devotee Communication Hub</h1>
          <p className="text-body-md text-on-surface-variant">
            Live Darshan status board, multi-lingual broadcasts, two-way priest helpdesk &amp; automated alerts
          </p>
        </div>
        {toast && (
          <div role="status" aria-live="polite" className="px-4 py-2 rounded-DEFAULT bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/30 text-label-md">
            {toast}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'helpdesk', icon: 'support_agent', label: `Seva Helpdesk (${messages.filter((m) => m.status === 'open').length} Open)` },
          { id: 'darshan', icon: 'sensors', label: 'Live Darshan & Queue Board' },
          { id: 'broadcast', icon: 'campaign', label: 'Multi-Lingual Broadcasts' },
          { id: 'logs', icon: 'history', label: `Delivery Logs (${logs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-DEFAULT font-label text-label-md transition ${
              tab === t.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Two-way Seva Helpdesk */}
      {tab === 'helpdesk' && (
        messages.length ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 3xl:grid-cols-3 gap-4">
            {messages.map((m) => (
              <div key={m.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm">
                        {m.category}
                      </span>
                      <StatusBadge status={m.status === 'open' ? 'pending' : 'confirmed'} label={m.status} />
                      {m.status === 'open' && Date.now() - new Date(m.created_at).getTime() > 4 * 3600 * 1000 && (
                        <StatusBadge status="cancelled" label="SLA >4h" />
                      )}
                      {m.assigned_to && (
                        <span className="px-2 py-0.5 rounded bg-surface-container text-label-sm text-on-surface-variant">
                          Assigned: {m.assigned_to}
                        </span>
                      )}
                    </div>
                    <h3 className="font-title text-title-lg text-on-surface mt-1.5 break-words">{m.subject}</h3>
                    <div className="text-label-md text-on-surface-variant break-words">
                      From <strong>{m.devotee_name}</strong> ({m.devotee_phone || m.devotee_email || 'Portal'})
                    </div>
                  </div>
                  <div className="text-label-sm text-on-surface-variant tabular-nums whitespace-nowrap">
                    {new Date(m.created_at).toLocaleString('en-IN')}
                  </div>
                </div>

                <p className="mt-3 p-3.5 rounded-DEFAULT bg-surface-container-low text-body-md text-on-surface break-words">
                  {m.message}
                </p>

                {m.reply_text && (
                  <div className="mt-3 p-3.5 rounded-DEFAULT bg-status-confirmed-bg/50 border border-status-confirmed/20">
                    <div className="text-label-sm text-status-confirmed font-semibold">
                      Replied by {m.replied_by}
                    </div>
                    <p className="text-body-md text-on-surface mt-1 break-words">{m.reply_text}</p>
                  </div>
                )}

                <div className="mt-4 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    aria-label={`Reply to ${m.devotee_name} about ${m.subject}`}
                    placeholder="Write a clear, warm reply to devotee..."
                    value={replyDrafts[m.id] || ''}
                    onChange={(e) => setReplyDrafts({ ...replyDrafts, [m.id]: e.target.value })}
                    className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                  />
                  <button
                    type="button"
                    onClick={() => startVoiceDictation(m.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline inline-flex items-center justify-center gap-1.5 text-label-md ${
                      listeningId === m.id ? 'bg-error text-white border-error' : 'hover:bg-surface-container-low'
                    }`}
                    title="Dictate reply using microphone"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">mic</span>
                    {listeningId === m.id ? 'Listening...' : 'Voice'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendReply(m)}
                    className="min-h-[44px] px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
                  >
                    Send Reply
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No devotee messages yet"
            description="Enquiries and helpdesk messages from the public website and mobile app will appear here for priest replies."
          />
        )
      )}

      {/* Tab 2: Live Darshan & Queue Status Board */}
      {tab === 'darshan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={saveDarshan} className="lg:col-span-7 xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
            <h2 className="font-title text-title-lg text-on-surface">Broadcast Live Sanctum &amp; Queue Status</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Darshan Status" className="min-w-0">
                <select
                  value={darshan.darshan_status}
                  onChange={(e) => setDarshan({ ...darshan, darshan_status: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                >
                  <option>Sarva Darshan Open</option>
                  <option>Abhishekam Break (Sanctum Curtains Closed)</option>
                  <option>Special Festival Darshan</option>
                  <option>Sanctum Closed for Night</option>
                </select>
              </FormField>
              <FormField label="Estimated Queue Wait (mins)" className="min-w-0">
                <input
                  type="number"
                  min="0"
                  value={darshan.queue_wait_mins}
                  onChange={(e) => setDarshan({ ...darshan, queue_wait_mins: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline tabular-nums"
                />
              </FormField>
              <FormField label="Next Aarti / Deeparadhana" className="min-w-0">
                <input
                  type="text"
                  value={darshan.next_aarti_name}
                  onChange={(e) => setDarshan({ ...darshan, next_aarti_name: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                />
              </FormField>
              <FormField label="Next Aarti Time" className="min-w-0">
                <input
                  type="text"
                  value={darshan.next_aarti_time}
                  onChange={(e) => setDarshan({ ...darshan, next_aarti_time: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline tabular-nums"
                />
              </FormField>
            </div>
            <FormField label="Prasadam &amp; Annadhanam Availability">
              <input
                type="text"
                value={darshan.prasad_status}
                onChange={(e) => setDarshan({ ...darshan, prasad_status: e.target.value })}
                className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </FormField>
            <FormField label="Devotee Advisory Note">
              <textarea
                rows={2}
                value={darshan.advisory_note}
                onChange={(e) => setDarshan({ ...darshan, advisory_note: e.target.value })}
                className="w-full px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </FormField>
            <div>
              <button type="submit" className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
                Publish Live Status Now
              </button>
            </div>
          </form>

          <aside className="lg:col-span-5 xl:col-span-4 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-title text-title-md text-on-surface">Live Website &amp; App Preview</h3>
              <StatusBadge status="live" />
            </div>
            <div className="p-4 rounded-md bg-secondary text-on-secondary flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-label-sm uppercase opacity-85">
                <span className="w-2 h-2 rounded-full bg-status-confirmed animate-pulse" aria-hidden="true" />
                <span>LIVE DARSHAN</span>
              </div>
              <div className="font-display text-title-lg">{darshan.darshan_status}</div>
              <div className="text-label-md tabular-nums">
                Queue Wait: ~{darshan.queue_wait_mins || 0} mins • Next: {darshan.next_aarti_name} ({darshan.next_aarti_time})
              </div>
              <div className="text-label-sm opacity-90 pt-1 border-t border-white/20">{darshan.prasad_status}</div>
            </div>
            {darshan.advisory_note && (
              <div className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md">
                <strong>Advisory:</strong> {darshan.advisory_note}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Tab 3: Multi-Lingual Broadcast Composer */}
      {tab === 'broadcast' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={sendBroadcast} className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3.5">
            <h2 className="font-title text-title-lg">Compose Multi-Lingual Announcement</h2>
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((tpl) => (
                <button
                  type="button"
                  key={tpl.label}
                  onClick={() =>
                    setBroadcastForm({
                      ...broadcastForm,
                      title: tpl.title,
                      body: tpl.body,
                      language: tpl.lang,
                      priority: tpl.priority,
                    })
                  }
                  className="inline-flex items-center min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded bg-tertiary-container text-on-tertiary-container text-label-sm hover:opacity-80"
                >
                  Use: {tpl.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <FormField label="Broadcast Language" className="min-w-0">
                <select
                  value={broadcastForm.language}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, language: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                >
                  <option value="en">English</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="te">Telugu (తెలుగు)</option>
                </select>
              </FormField>
              <FormField label="Audience" className="min-w-0">
                <select
                  value={broadcastForm.audience}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, audience: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                >
                  <option value="all_devotees">All Devotees</option>
                  <option value="tag">By Devotee Tag</option>
                  <option value="donors">80G Donors</option>
                  <option value="festival_registrants">Festival Registrants</option>
                </select>
              </FormField>
              <FormField label="Channel" className="min-w-0">
                <select
                  value={broadcastForm.channel}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, channel: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT border border-outline"
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS</option>
                  <option value="Email">Email</option>
                  <option value="Push">Push</option>
                </select>
              </FormField>
            </div>
            {broadcastForm.audience === 'tag' && (
              <FormField label="Devotee Tag">
                <input
                  type="text"
                  placeholder="Tag name (e.g. VIP, donor, volunteer)"
                  value={broadcastForm.segment_tag}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, segment_tag: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline"
                />
              </FormField>
            )}
            <FormField label="Announcement Title" required>
              <input
                type="text"
                placeholder="Announcement Title *"
                value={broadcastForm.title}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-DEFAULT border border-outline"
                required
              />
            </FormField>
            <FormField label="Message Body" required>
              <textarea
                rows={4}
                placeholder="Message body..."
                value={broadcastForm.body}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, body: e.target.value })}
                className="w-full px-3.5 py-2 rounded-DEFAULT border border-outline"
                required
              />
            </FormField>
            <button type="submit" className="w-full min-h-[44px] py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
              Publish Broadcast
            </button>
          </form>

          <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col gap-3">
            <h2 className="font-title text-title-lg">Recent Broadcasts</h2>
            {announcements.length ? announcements.map((a) => (
              <div key={a.id} className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                <div className="flex flex-wrap justify-between items-center gap-2 text-label-sm text-on-surface-variant">
                  <span className="uppercase tabular-nums">{a.language} • {a.channel}</span>
                  <span className="tabular-nums">Reach: {a.sent_count}</span>
                </div>
                <div className="font-title text-title-md text-on-surface mt-1 break-words">{a.title}</div>
                <p className="text-body-md text-on-surface-variant mt-1 break-words">{a.body}</p>
              </div>
            )) : (
              <EmptyState
                title="No broadcasts sent yet"
                description="Compose an announcement to broadcast updates to devotees across WhatsApp, SMS, email, or push."
              />
            )}
          </section>
        </div>
      )}

      {/* Tab 4: Delivery Logs */}
      {tab === 'logs' && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md shadow-sm overflow-hidden">
          {logs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-body-md">
                <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                  <tr>
                    <th className="px-5 py-3 whitespace-nowrap">Time</th>
                    <th className="px-5 py-3 whitespace-nowrap">Recipient</th>
                    <th className="px-5 py-3 whitespace-nowrap">Channel</th>
                    <th className="px-5 py-3 whitespace-nowrap">Message Preview</th>
                    <th className="px-5 py-3 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-5 py-3 tabular-nums text-label-sm whitespace-nowrap">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                      <td className="px-5 py-3 font-medium whitespace-nowrap">{l.recipient_name}</td>
                      <td className="px-5 py-3 whitespace-nowrap">{l.channel}</td>
                      <td className="px-5 py-3 text-on-surface-variant min-w-[240px]">{l.message_preview}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full bg-status-confirmed-bg text-status-confirmed text-label-sm whitespace-nowrap">
                          {l.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No delivery logs yet"
                description="Broadcast delivery and automated alert history will appear here once messages are sent to devotees."
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
