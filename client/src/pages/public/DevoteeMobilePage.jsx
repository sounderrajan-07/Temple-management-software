import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';

export default function DevoteeMobilePage() {
  const [tab, setTab] = useState('home');
  const [phonePreview, setPhonePreview] = useState(false);
  const [darshan, setDarshan] = useState(null);
  const [temples, setTemples] = useState([]);
  const [messages, setMessages] = useState([]);
  const [cause, setCause] = useState('Daily Annadhanam');
  const [amount, setAmount] = useState(501);
  const [method, setMethod] = useState('UPI');
  const [donorName, setDonorName] = useState('Ananya Krishnan');
  const [msgForm, setMsgForm] = useState({ subject: '', message: '' });
  const [toast, setToast] = useState('');

  function load() {
    api.get('/communications/darshan').then(setDarshan);
    api.get('/temples?status=verified').then(setTemples);
    api.get('/communications/messages').then(setMessages);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleDonate(e) {
    e.preventDefault();
    const res = await api.post('/donations', {
      donor_name: donorName,
      cause,
      amount: Number(amount),
      payment_method: method,
      is_80g: true,
    });
    setToast(`Offering received! Receipt: ${res.donation.receipt_no}`);
    setTimeout(() => setToast(''), 4000);
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    await api.post('/communications/messages', {
      devotee_name: donorName,
      devotee_phone: '+91 98400 30001',
      category: 'Sankalpa Query',
      subject: msgForm.subject,
      message: msgForm.message,
    });
    setMsgForm({ subject: '', message: '' });
    load();
    setToast('Message sent to Priest Helpdesk!');
    setTimeout(() => setToast(''), 3500);
  }

  return (
    <div className={`min-h-screen bg-surface-container flex flex-col ${phonePreview ? 'items-center py-6 px-4' : 'w-full'}`}>
      <div className={`w-full flex flex-wrap items-center justify-between gap-3 ${phonePreview ? 'max-w-md mb-4' : 'px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 py-3 bg-surface-container-lowest border-b border-outline-variant'}`}>
        <div className="flex items-center gap-2 sm:gap-3">
          <Link to="/admin/overview" className="px-3 py-1.5 rounded-DEFAULT bg-surface-container-lowest border border-outline text-label-md hover:bg-surface-container-low">
            ← Back to Admin
          </Link>
          <Link to="/website" className="px-3 py-1.5 rounded-DEFAULT bg-surface-container-lowest border border-outline text-label-md hover:bg-surface-container-low">
            Public Website
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setPhonePreview((v) => !v)}
          className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-DEFAULT border border-outline bg-surface-container-lowest text-label-md hover:bg-surface-container-low"
        >
          <span className="material-symbols-outlined text-[16px]">
            {phonePreview ? 'desktop_windows' : 'smartphone'}
          </span>
          <span>{phonePreview ? 'Full Screen View' : 'Phone Frame Preview'}</span>
        </button>
      </div>

      {/* Responsive App Container (Full-width on desktop, or 448px Phone Preview when toggled) */}
      <div
        className={`w-full bg-surface flex flex-col overflow-hidden ${
          phonePreview
            ? 'max-w-md border border-outline-variant rounded-xl shadow-xl min-h-[720px]'
            : 'flex-1'
        }`}
      >
        <header className={`bg-primary text-on-primary py-4 flex items-center justify-between ${phonePreview ? 'px-5' : 'px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20'}`}>
          <div>
            <div className="font-display text-title-lg">TempleOS Devotee</div>
            <div className="text-label-sm opacity-90">Namaste, {donorName}</div>
          </div>
          <div className="flex items-center gap-4">
            {!phonePreview && (
              <nav className="hidden md:flex items-center gap-1.5 bg-white/10 p-1 rounded-DEFAULT">
                {[
                  { id: 'home', icon: 'home', label: 'Home' },
                  { id: 'donate', icon: 'volunteer_activism', label: 'Donate' },
                  { id: 'messages', icon: 'chat', label: 'Seva Chat' },
                ].map((b) => (
                  <button
                    key={b.id}
                    onClick={() => setTab(b.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-label-md font-label transition-colors ${
                      tab === b.id ? 'bg-white text-primary font-semibold' : 'text-white/90 hover:bg-white/10'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[17px]">{b.icon}</span>
                    <span>{b.label}</span>
                  </button>
                ))}
              </nav>
            )}
            <span className="material-symbols-outlined">notifications_active</span>
          </div>
        </header>

        {toast && (
          <div className={`${phonePreview ? 'mx-4' : 'mx-4 sm:mx-6 lg:mx-10 xl:mx-14 2xl:mx-20'} mt-3 p-3 rounded-DEFAULT bg-status-confirmed-bg text-status-confirmed text-label-md`}>
            {toast}
          </div>
        )}

        <div className={`flex-1 overflow-y-auto flex flex-col gap-5 ${phonePreview ? 'p-4' : 'w-full px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 py-6'}`}>
          {tab === 'home' && (
            <div className={`grid grid-cols-1 gap-5 ${phonePreview ? '' : 'lg:grid-cols-12 items-start'}`}>
              <div className={`flex flex-col gap-5 ${phonePreview ? '' : 'lg:col-span-7'}`}>
                {darshan && (
                  <div className="p-4 sm:p-5 rounded-md bg-secondary text-on-secondary">
                    <div className="text-label-sm uppercase opacity-80">Live Darshan Status</div>
                    <div className="font-display text-title-lg sm:text-headline-md mt-0.5">{darshan.darshan_status}</div>
                    <div className="text-label-md mt-1">
                      Queue Wait: ~{darshan.queue_wait_mins} mins • Next: {darshan.next_aarti_name} ({darshan.next_aarti_time})
                    </div>
                  </div>
                )}

                <div className="rounded-md overflow-hidden border border-outline-variant bg-surface-container-lowest">
                  <img src="/images/asset_1.png" alt="Karthigai Deepam" className={`w-full object-cover ${phonePreview ? 'h-36' : 'h-48 sm:h-64'}`} />
                  <div className="p-4 sm:p-6">
                    <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm">Upcoming Festival</span>
                    <h2 className="font-display text-title-lg sm:text-headline-md mt-1.5">Karthigai Deepam Mahotsavam</h2>
                    <p className="text-body-md text-on-surface-variant mt-1">
                      Sponsor 1,008 sacred ghee lamps &amp; join Maha Deeparadhana.
                    </p>
                    <button
                      onClick={() => setTab('donate')}
                      className="mt-4 w-full sm:w-auto px-5 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
                    >
                      Make an Offering
                    </button>
                  </div>
                </div>
              </div>

              <div className={phonePreview ? '' : 'lg:col-span-5'}>
                <h2 className="font-title text-title-lg mb-3">Nearby Verified Temples</h2>
                <div className={`grid grid-cols-1 gap-3 ${phonePreview ? '' : 'sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'}`}>
                  {temples.map((t) => (
                    <div key={t.id} className="p-3.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
                      <div className="font-medium text-on-surface">{t.name}</div>
                      <div className="text-label-sm text-on-surface-variant mt-0.5">{t.city}, {t.state} • {t.deity}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'donate' && (
            <form onSubmit={handleDonate} className={`grid grid-cols-1 gap-5 ${phonePreview ? '' : 'lg:grid-cols-12 items-start'}`}>
              <div className={`flex flex-col gap-4 bg-surface-container-lowest p-5 rounded-md border border-outline-variant ${phonePreview ? 'p-0 border-0 bg-transparent' : 'lg:col-span-7'}`}>
                <h2 className="font-display text-headline-md">Make an Offering</h2>
                <div>
                  <div className="text-label-md text-on-surface-variant mb-1.5">Select Cause</div>
                  <div className={`grid grid-cols-1 gap-2 ${phonePreview ? '' : 'sm:grid-cols-3'}`}>
                    {['Daily Annadhanam', 'Goshala & Cow Care', 'Gopuram Heritage Restoration'].map((c) => (
                      <button
                        type="button"
                        key={c}
                        onClick={() => setCause(c)}
                        className={`p-3 rounded-DEFAULT border text-left text-label-md ${
                          cause === c ? 'border-primary bg-primary-container text-on-primary-container' : 'border-outline-variant bg-surface-container-lowest'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-label-md text-on-surface-variant mb-1.5">Select Amount</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[251, 501, 1100, 5001].map((amt) => (
                      <button
                        type="button"
                        key={amt}
                        onClick={() => setAmount(amt)}
                        className={`py-2.5 rounded-DEFAULT border font-mono text-label-md ${
                          Number(amount) === amt ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest border-outline-variant'
                        }`}
                      >
                        {formatINR(amt)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className={`flex flex-col gap-4 bg-surface-container-lowest p-5 rounded-md border border-outline-variant ${phonePreview ? 'p-0 border-0 bg-transparent' : 'lg:col-span-5'}`}>
                <div>
                  <div className="text-label-md text-on-surface-variant mb-1.5">Payment Method</div>
                  <div className="grid grid-cols-3 gap-2">
                    {['UPI', 'Card', 'NetBanking'].map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => setMethod(m)}
                        className={`py-2.5 rounded-DEFAULT border text-label-md ${
                          method === m ? 'bg-secondary text-on-secondary border-secondary' : 'bg-surface-container-lowest border-outline-variant'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <button type="submit" className="py-3 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
                  Donate {formatINR(amount)} (80G Receipt)
                </button>
              </div>
            </form>
          )}

          {tab === 'messages' && (
            <div className={`grid grid-cols-1 gap-5 ${phonePreview ? '' : 'lg:grid-cols-12 items-start'}`}>
              <div className={`flex flex-col gap-3 ${phonePreview ? '' : 'lg:col-span-5'}`}>
                <h2 className="font-display text-headline-md">Ask Priest / Seva Desk</h2>
                <form onSubmit={handleSendMessage} className="flex flex-col gap-2.5 bg-surface-container-lowest p-4 rounded-md border border-outline-variant">
                  <input
                    type="text"
                    placeholder="Subject (e.g. Gotra Sankalpa)"
                    value={msgForm.subject}
                    onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })}
                    className="px-3 py-2 rounded-DEFAULT border border-outline"
                    required
                  />
                  <textarea
                    rows={3}
                    placeholder="Ask your question..."
                    value={msgForm.message}
                    onChange={(e) => setMsgForm({ ...msgForm, message: e.target.value })}
                    className="px-3 py-2 rounded-DEFAULT border border-outline"
                    required
                  />
                  <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
                    Send to Temple Desk
                  </button>
                </form>
              </div>

              <div className={`grid grid-cols-1 gap-3 ${phonePreview ? '' : 'lg:col-span-7 xl:grid-cols-2'}`}>
                {messages.map((m) => (
                  <div key={m.id} className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant">
                    <div className="font-title text-label-lg">{m.subject}</div>
                    <p className="text-body-md text-on-surface-variant mt-1">{m.message}</p>
                    {m.reply_text && (
                      <div className="mt-2 p-2.5 rounded bg-status-confirmed-bg/60 text-body-md">
                        <strong className="text-status-confirmed">{m.replied_by}:</strong> {m.reply_text}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation (visible on mobile or Phone Frame preview) */}
        <nav className={`bg-surface-container-lowest border-t border-outline-variant grid grid-cols-3 py-2 ${phonePreview ? '' : 'md:hidden sticky bottom-0'}`}>
          {[
            { id: 'home', icon: 'home', label: 'Home' },
            { id: 'donate', icon: 'volunteer_activism', label: 'Donate' },
            { id: 'messages', icon: 'chat', label: 'Seva Chat' },
          ].map((b) => (
            <button
              key={b.id}
              onClick={() => setTab(b.id)}
              className={`flex flex-col items-center gap-0.5 py-1 text-label-sm ${
                tab === b.id ? 'text-primary-text font-semibold' : 'text-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">{b.icon}</span>
              <span>{b.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
