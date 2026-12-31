import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { PanchangamCard } from '../../components/ui';

/** Deterministic SVG QR-style matrix for a booking/queue code (works offline). */
function QrPassSvg({ code, className = 'w-28 h-28' }) {
  const cells = useMemo(() => {
    const str = String(code || 'TEMPLEOS');
    const grid = [];
    for (let r = 0; r < 11; r++) {
      for (let c = 0; c < 11; c++) {
        const isCorner =
          (r < 3 && c < 3) || (r < 3 && c >= 8) || (r >= 8 && c < 3);
        const charCode = str.charCodeAt((r * 11 + c) % str.length);
        const on = isCorner || ((charCode + r * 7 + c * 13) % 3 === 0);
        if (on) grid.push({ r, c });
      }
    }
    return grid;
  }, [code]);

  return (
    <svg viewBox="0 0 110 110" className={`${className} bg-white p-1.5 rounded-sm border border-border mx-auto shrink-0`} aria-label={`QR code for ${code}`}>
      {cells.map((cell, i) => (
        <rect key={i} x={cell.c * 10} y={cell.r * 10} width="8.5" height="8.5" rx="1.5" fill="var(--color-text)" />
      ))}
    </svg>
  );
}

export default function DevoteeMobilePage() {
  const { user, login, logout } = useAuth();
  const { lang, setLang } = useI18n();
  const [tab, setTab] = useState('home');
  const [darshan, setDarshan] = useState(null);
  const [panchangam, setPanchangam] = useState(null);
  const [media, setMedia] = useState([]);
  const [truthMeta, setTruthMeta] = useState(null);
  const [temples, setTemples] = useState([]);
  const [services, setServices] = useState([]);
  const [donorWall, setDonorWall] = useState([]);
  const [homeData, setHomeData] = useState(null);
  const [offlinePass, setOfflinePass] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('templeos_offline_pass') || 'null');
    } catch {
      return null;
    }
  });
  const [elderlyMode, setElderlyMode] = useState(() => localStorage.getItem('templeos_elderly_mode') === '1');

  // Forms
  const [cause, setCause] = useState('Daily Annadhanam');
  const [amount, setAmount] = useState(501);
  const [method, setMethod] = useState('UPI');
  const [showOnWall, setShowOnWall] = useState(true);
  const [sponsorDate, setSponsorDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [sponsorReceipt, setSponsorReceipt] = useState(null);
  const [guestDonorName, setGuestDonorName] = useState('');
  const [bookServiceId, setBookServiceId] = useState('');
  const [bookDate, setBookDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bookSlot, setBookSlot] = useState('06:30 AM');
  const [bookGotra, setBookGotra] = useState('');
  const [bookNakshatra, setBookNakshatra] = useState('');
  const [newFamily, setNewFamily] = useState({ name: '', relation: 'Parent', gotra: '', nakshatra: '', occasion_date: '' });
  const [msgForm, setMsgForm] = useState({ subject: '', message: '' });
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [toast, setToast] = useState('');

  function showToast(m) {
    setToast(m);
    setTimeout(() => setToast(''), 4000);
  }

  function loadPublic() {
    api.get('/live-truth').then((res) => {
      if (res?.darshan) setDarshan(res.darshan);
      setTruthMeta(res);
    }).catch(() => {});
    api.get('/panchangam').then(setPanchangam).catch(() => {});
    api.get('/media?templeId=1').then(setMedia).catch(() => {});
    api.get('/temples').then(setTemples).catch(() => {});
    api.get('/services?templeId=1').then((rows) => {
      const active = rows.filter((r) => r.is_active);
      setServices(active);
      if (active[0] && !bookServiceId) setBookServiceId(String(active[0].id));
    }).catch(() => {});
    api.get('/devotee/donor-wall?templeId=1').then(setDonorWall).catch(() => {});
  }

  function loadDevotee() {
    if (!user) {
      setHomeData(null);
      return;
    }
    api.get('/devotee/home').then((res) => {
      setHomeData(res);
      if (res?.profile) {
        setBookGotra((g) => g || res.profile.gotra || '');
        setBookNakshatra((n) => n || res.profile.nakshatra || '');
        if (typeof res.profile.elderly_mode === 'boolean') {
          setElderlyMode(res.profile.elderly_mode);
          localStorage.setItem('templeos_elderly_mode', res.profile.elderly_mode ? '1' : '0');
        }
      }
      if (res?.upcomingBooking) {
        localStorage.setItem('templeos_offline_pass', JSON.stringify(res.upcomingBooking));
        setOfflinePass(res.upcomingBooking);
      }
    }).catch(() => {});
  }

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'karthigai-deepam');
    return () => document.documentElement.setAttribute('data-theme', 'sacred-ivory');
  }, []);

  useEffect(() => {
    loadPublic();
    loadDevotee();
    const timer = setInterval(loadPublic, 30000);
    return () => clearInterval(timer);
  }, [user]);

  async function handleDonate(e) {
    e.preventDefault();
    if (!user) {
      showToast('Please sign in or visit the temple counter to complete a donation.');
      setTab('login');
      return;
    }
    const donorName = user.full_name || guestDonorName.trim();
    if (!donorName) return;
    try {
      const res = await api.post('/devotee/donations/initiate', {
        temple_id: user.temple_id || 1,
        cause,
        amount: Number(amount),
        payment_method: method,
        is_80g: true,
        show_on_donor_wall: Boolean(showOnWall),
        sponsor_date: cause === 'Daily Annadhanam' ? sponsorDate : null,
      });
      showToast(res?.message || `Donation initiated (${res.donation.receipt_no}). Pending payment verification.`);
      loadPublic();
      loadDevotee();
    } catch (err) {
      showToast(err?.message || 'Online donations are currently recorded at the temple counter.');
    }
  }

  async function handleBookSeva(e) {
    e.preventDefault();
    if (!user) {
      showToast('Please sign in to book a seva.');
      setTab('login');
      return;
    }
    const svc = services.find((s) => String(s.id) === String(bookServiceId));
    if (!svc) return;
    try {
      const res = await api.post('/bookings', {
        temple_id: 1,
        service_id: svc.id,
        service_name: svc.name,
        devotee_name: user.full_name,
        devotee_phone: user.phone || '+91 98400 30001',
        gotra: bookGotra,
        nakshatra: bookNakshatra,
        booking_date: bookDate,
        time_slot: bookSlot,
        payment_mode: 'UPI',
      });
      const bk = res.booking;
      const amtLabel = bk?.amount !== undefined ? formatINR(bk.amount) : '';
      localStorage.setItem('templeos_offline_pass', JSON.stringify(bk));
      setOfflinePass(bk);
      if (bk?.status === 'pending') {
        showToast(`Booking ${bk.booking_code} saved (${amtLabel}) — pending payment.`);
      } else if (bk?.status === 'waitlist') {
        showToast(`Added to waitlist: ${bk.booking_code}.`);
      } else {
        showToast(`Booking ${bk.status}: ${bk.booking_code} (${amtLabel}).`);
      }
      loadDevotee();
      setTab('pass');
    } catch (err) {
      if (/auth|token|401/i.test(err?.message || '')) {
        showToast('Please sign in to book a seva.');
        setTab('login');
        return;
      }
      showToast(err?.message || 'Booking request failed. Please try again.');
    }
  }

  async function handleRepeatBooking(bookingId) {
    try {
      const res = await api.post(`/devotee/repeat-booking/${bookingId}`, {});
      const bk = res.booking;
      const amtLabel = bk?.amount !== undefined ? formatINR(bk.amount) : '';
      localStorage.setItem('templeos_offline_pass', JSON.stringify(bk));
      setOfflinePass(bk);
      showToast(`Repeat booking ${bk.booking_code} saved (${amtLabel}) — pending payment.`);
      loadDevotee();
      setTab('pass');
    } catch (err) {
      showToast(err?.message || 'Could not repeat booking. Please try again.');
    }
  }

  async function handleJoinQueue() {
    const tok = await api.post('/devotee/queue/join', { temple_id: 1, party_size: 1 });
    showToast(`Virtual Queue Token: ${tok.token_code} (Pos #${tok.position_number})`);
    loadDevotee();
  }

  async function handleAddFamily(e) {
    e.preventDefault();
    if (!newFamily.name.trim()) return;
    const cur = Array.isArray(homeData?.profile?.family_members) ? homeData.profile.family_members : [];
    const next = [...cur, { ...newFamily, id: Date.now() }];
    await api.put('/devotee/profile', { family_members: next });
    setNewFamily({ name: '', relation: 'Parent', gotra: '', nakshatra: '', occasion_date: '' });
    showToast('Family profile saved to Sankalpa Vault');
    loadDevotee();
  }

  async function toggleElderlyMode() {
    const next = !elderlyMode;
    setElderlyMode(next);
    localStorage.setItem('templeos_elderly_mode', next ? '1' : '0');
    if (user) await api.put('/devotee/profile', { elderly_mode: next }).catch(() => {});
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    if (!user) return;
    await api.post('/communications/messages', {
      devotee_name: user.full_name,
      devotee_phone: user.phone || undefined,
      devotee_email: user.email,
      category: 'Sankalpa Query',
      subject: msgForm.subject,
      message: msgForm.message,
    });
    setMsgForm({ subject: '', message: '' });
    loadDevotee();
    showToast('Message sent to Priest Helpdesk!');
  }

  async function handleMobileLogin(e) {
    e.preventDefault();
    setLoginError('');
    try {
      await login(loginForm.email, loginForm.password);
      setLoginForm({ email: '', password: '' });
      setTab('home');
    } catch (err) {
      setLoginError(err.message || 'Sign in failed');
    }
  }

  const demoEnabled = truthMeta?.demo_mode_enabled !== false;
  const navTabs = user
    ? [
        { id: 'home', icon: 'home', label: lang === 'ta' ? 'முகப்பு' : 'Home' },
        { id: 'book', icon: 'local_fire_department', label: lang === 'ta' ? 'முன்பதிவு' : 'Book' },
        { id: 'pass', icon: 'qr_code_2', label: lang === 'ta' ? 'பாஸ்' : 'Pass' },
        { id: 'donate', icon: 'volunteer_activism', label: lang === 'ta' ? 'நன்கொடை' : 'Donate' },
        { id: 'profile', icon: 'person', label: lang === 'ta' ? 'சுயவிவரம்' : 'Profile' },
      ]
    : [
        { id: 'home', icon: 'home', label: lang === 'ta' ? 'விருந்தினர்' : 'Guest Home' },
        { id: 'donate', icon: 'volunteer_activism', label: lang === 'ta' ? 'நன்கொடை' : 'Donate' },
        { id: 'signin', icon: 'login', label: lang === 'ta' ? 'உள்நுழைக' : 'Sign In' },
      ];

  const activePass = homeData?.upcomingBooking || offlinePass;
  const lastBooking = homeData?.bookings?.[0] || null;
  const familyList = Array.isArray(homeData?.profile?.family_members) ? homeData.profile.family_members : [];

  return (
    <div data-theme="karthigai-deepam" className={`mobile-app-shell min-h-screen bg-canvas text-ink flex flex-col items-center py-4 px-3 sm:py-6 sm:px-4 ${elderlyMode ? 'text-[17px]' : ''}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {user && user.role !== 'devotee' && (
          <Link to="/admin/overview" className="min-h-[44px] inline-flex items-center px-3.5 py-1.5 rounded-pill bg-surface border border-border text-label-md">
            ← Admin
          </Link>
        )}
        <Link to="/website" className="min-h-[44px] inline-flex items-center px-3.5 py-1.5 rounded-pill bg-surface border border-border text-label-md">
          {lang === 'ta' ? 'கோவில் இணையதளம்' : 'Public Website'}
        </Link>
        <button
          type="button"
          onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
          className="min-h-[44px] inline-flex items-center px-3.5 py-1.5 rounded-pill bg-surface border border-border text-label-md"
        >
          {lang === 'en' ? 'தமிழ்' : 'EN'}
        </button>
      </div>

      {/* Mobile App Frame (390px friendly) */}
      <div className="w-full max-w-md bg-surface border border-border rounded-xl shadow-xl overflow-hidden flex flex-col min-h-[740px]">
        <header className="bg-primary text-on-dark px-4 py-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-title-lg truncate">TempleOS Bhakti</h1>
              {demoEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-label shrink-0">Demo Data</span>
              )}
            </div>
            <div className="text-label-sm opacity-90 truncate">
              {user ? `Namaste, ${user.full_name}` : 'Guest Mode • Public Darshan & Temples'}
            </div>
          </div>
          {user ? (
            <button onClick={logout} className="min-h-[44px] inline-flex items-center px-3 py-1 rounded bg-white/15 text-label-sm hover:bg-white/25 shrink-0">
              {lang === 'ta' ? 'வெளியேறு' : 'Sign Out'}
            </button>
          ) : (
            <button onClick={() => setTab('signin')} className="min-h-[44px] inline-flex items-center px-3 py-1 rounded bg-white/15 text-label-sm hover:bg-white/25 shrink-0">
              {lang === 'ta' ? 'உள்நுழைக' : 'Sign In'}
            </button>
          )}
        </header>

        {toast && (
          <div role="status" aria-live="polite" className="mx-4 mt-3 p-3 rounded-sm bg-status-confirmed-bg text-status-confirmed text-label-md animate-celebrate">
            {toast}
          </div>
        )}

        <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4">
          {/* TAB 1: HOME (Guest vs Devotee) */}
          {tab === 'home' && (
            <>
              {darshan && (
                <div className="p-4 rounded-md bg-secondary text-on-secondary">
                  <div className="flex items-center justify-between text-label-sm uppercase">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-on-secondary live-pulse-ring" aria-hidden="true" />
                      <span>{lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan'}</span>
                    </span>
                    {darshan.updated_at && (
                      <span className="tabular-nums">
                        {new Date(darshan.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                  <div className="font-display text-title-lg mt-1">{darshan.darshan_status}</div>
                  <div className="text-label-md mt-1">
                    Wait: ~{darshan.queue_wait_mins} mins • Next: {darshan.next_aarti_name} ({darshan.next_aarti_time})
                  </div>
                </div>
              )}

              {/* Logged-in Devotee Exclusive Home */}
              {user ? (
                <>
                  {/* Upcoming Seva + QR Pass Preview */}
                  {activePass ? (
                    <div className="p-4 rounded-md bg-surface border border-primary/30 shadow-card flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-label-sm">
                          {lang === 'ta' ? 'வரவிருக்கும் சேவை' : 'Upcoming Seva Pass'}
                        </span>
                        <div className="font-display text-title-md mt-1 truncate">{activePass.service_name}</div>
                        <div className="text-label-sm text-text-secondary font-mono mt-0.5 whitespace-nowrap">
                          {activePass.booking_code}
                        </div>
                        <div className="text-label-sm text-text-secondary tabular-nums whitespace-nowrap">
                          {String(activePass.booking_date).slice(0, 10)} • {activePass.time_slot}
                        </div>
                        <button onClick={() => setTab('pass')} className="mt-2 text-label-sm text-primary-text font-semibold underline">
                          {lang === 'ta' ? 'QR பாஸ் திறக்கவும்' : 'Open QR Darshan Pass →'}
                        </button>
                      </div>
                      <QrPassSvg code={activePass.booking_code} className="w-20 h-20" />
                    </div>
                  ) : (
                    <div className="p-4 rounded-md bg-surface border border-border flex items-center justify-between gap-3">
                      <div>
                        <div className="font-title text-title-md">{lang === 'ta' ? 'சேவை முன்பதிவு' : 'Book Your Next Seva'}</div>
                        <div className="text-label-sm text-muted">Get instant Sankalpa &amp; QR Darshan Pass</div>
                      </div>
                      <button onClick={() => setTab('book')} className="px-3 py-1.5 rounded-sm bg-primary text-on-dark text-label-md">
                        Book
                      </button>
                    </div>
                  )}

                  {/* Remote Virtual Queue */}
                  {homeData?.remoteQueueEnabled && (
                    <div className="p-4 rounded-md bg-tertiary-container/40 border border-tertiary/40">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-title text-title-md">{lang === 'ta' ? 'மெய்நிகர் வரிசை' : 'Remote Darshan Queue'}</div>
                          {homeData.queueToken ? (
                            <div className="text-label-sm text-muted mt-0.5">
                              Token <strong className="font-mono text-primary-text">{homeData.queueToken.token_code}</strong> • Pos #{homeData.queueToken.position_number} • ETA ~{homeData.queueToken.estimated_wait_mins}m
                              <div className="text-status-confirmed font-medium mt-1">
                                🔔 Leave-Home Alert: Start when ETA reaches 15 mins!
                              </div>
                            </div>
                          ) : (
                            <div className="text-label-sm text-muted">Join queue remotely &amp; get Leave-Home alert</div>
                          )}
                        </div>
                        {!homeData.queueToken && (
                          <button onClick={handleJoinQueue} className="px-3 py-1.5 rounded-sm bg-primary text-on-dark text-label-md shrink-0">
                            Join Queue
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* One-Tap Repeat Booking */}
                  {lastBooking && (
                    <div className="p-3.5 rounded-md bg-surface border border-border flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-label-sm text-primary-text font-semibold">1-TAP REPEAT SEVA</div>
                        <div className="font-medium truncate">{lastBooking.service_name}</div>
                        <div className="text-label-sm text-muted">{formatINR(lastBooking.amount)} • {lastBooking.gotra || 'Family Sankalpa'}</div>
                      </div>
                      <button
                        onClick={() => handleRepeatBooking(lastBooking.id)}
                        className="px-3 py-1.5 rounded-sm bg-secondary text-on-secondary text-label-md font-label shrink-0"
                      >
                        Repeat
                      </button>
                    </div>
                  )}

                  {/* Notifications Centre */}
                  {homeData?.notifications?.length > 0 && (
                    <div className="p-3.5 rounded-md bg-surface border border-border">
                      <div className="font-title text-label-lg mb-2">{lang === 'ta' ? 'அறிவிப்புகள்' : 'Notifications Centre'}</div>
                      <div className="flex flex-col gap-2">
                        {homeData.notifications.slice(0, 3).map((n) => (
                          <div key={n.id} className="text-label-sm p-2 rounded bg-canvas">
                            <div className="font-semibold text-ink">{n.title}</div>
                            <div className="text-muted">{n.body}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 rounded-md bg-surface border border-border flex items-center justify-between gap-3">
                  <div>
                    <div className="font-title text-title-md">Personal Sankalpa &amp; QR Pass</div>
                    <p className="text-label-sm text-muted">
                      Sign in as a devotee for your QR Darshan Pass, Sankalpa Passport, 1-tap repeat &amp; family vault.
                    </p>
                  </div>
                  <button onClick={() => setTab('signin')} className="px-3 py-1.5 rounded-sm bg-primary text-on-dark text-label-md shrink-0">
                    Sign In
                  </button>
                </div>
              )}

              {panchangam && <PanchangamCard panchangam={panchangam} compact />}

              {media.length > 0 && (
                <div className="rounded-md overflow-hidden border border-border bg-surface">
                  <img
                    src={(media.find((m) => m.category === 'festival') || media[0]).url}
                    alt={(media.find((m) => m.category === 'festival') || media[0]).alt_en}
                    className="w-full h-32 object-cover"
                  />
                  <div className="p-3 font-title text-title-md">
                    {(media.find((m) => m.category === 'festival') || media[0]).title_en}
                  </div>
                </div>
              )}

              <div>
                <h2 className="font-title text-title-md mb-2">Verified Temples</h2>
                <div className="flex flex-col gap-2">
                  {temples.map((t) => (
                    <Link key={t.id} to={`/website/${t.slug}`} className="p-3 rounded-sm bg-surface border border-border hover:border-primary transition">
                      <div className="font-medium">{t.name}</div>
                      <div className="text-label-sm text-muted">{t.city}, {t.state} • {t.deity}</div>
                    </Link>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: BOOK SEVA (Logged-in Devotee) */}
          {tab === 'book' && user && (
            <form onSubmit={handleBookSeva} className="flex flex-col gap-3.5">
              <h2 className="font-display text-headline-md">{lang === 'ta' ? 'சேவை முன்பதிவு' : 'Book Pooja / Seva'}</h2>
              <div>
                <label htmlFor="mobile-book-service" className="block text-label-md text-muted mb-1">Select Seva</label>
                <select id="mobile-book-service" value={bookServiceId} onChange={(e) => setBookServiceId(e.target.value)} className="w-full px-3 py-2 rounded-sm border border-border bg-surface">
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} — {formatINR(s.price)}</option>
                  ))}
                </select>
              </div>
              {familyList.length > 0 && (
                <div>
                  <label htmlFor="mobile-family-profile" className="block text-label-md text-muted mb-1">Auto-fill from Family Profile</label>
                  <select
                    id="mobile-family-profile"
                    onChange={(e) => {
                      const fam = familyList.find((f) => String(f.id) === e.target.value);
                      if (fam) {
                        setBookGotra(fam.gotra || '');
                        setBookNakshatra(fam.nakshatra || '');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-sm border border-border bg-surface"
                  >
                    <option value="">-- Choose Family Member --</option>
                    {familyList.map((f) => (
                      <option key={f.id} value={f.id}>{f.name} ({f.relation})</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <input type="date" aria-label="Booking date" value={bookDate} onChange={(e) => setBookDate(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface" required />
                <select aria-label="Time slot" value={bookSlot} onChange={(e) => setBookSlot(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface">
                  <option>06:30 AM</option>
                  <option>08:30 AM</option>
                  <option>10:30 AM</option>
                  <option>06:30 PM</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="text" aria-label="Gotra" placeholder="Gotra" value={bookGotra} onChange={(e) => setBookGotra(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface" />
                <input type="text" aria-label="Nakshatra" placeholder="Nakshatra" value={bookNakshatra} onChange={(e) => setBookNakshatra(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface" />
              </div>
              <button type="submit" className="py-3 rounded-sm bg-primary text-on-dark font-label text-label-lg">
                Request Seva Booking
              </button>
            </form>
          )}

          {/* TAB 3: PASS & SANKALPA PASSPORT */}
          {tab === 'pass' && user && (
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-headline-md">{lang === 'ta' ? 'தரிசன பாஸ் & பாஸ்போர்ட்' : 'Darshan Pass & Sankalpa Passport'}</h2>
              {activePass ? (
                <div className="p-4 rounded-md bg-surface border-2 border-primary text-center flex flex-col gap-2 shadow-card">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">
                    {activePass.status === 'pending'
                      ? 'Pending Payment — Awaiting Verification'
                      : 'Offline-Ready QR Darshan Pass'}
                  </div>
                  <QrPassSvg code={activePass.booking_code} />
                  <div className="font-mono text-title-md font-bold">{activePass.booking_code}</div>
                  <div className="font-medium">{activePass.service_name}</div>
                  <div className="text-label-sm text-muted tabular-nums">
                    {String(activePass.booking_date).slice(0, 10)} • {activePass.time_slot}
                    {activePass.amount !== undefined ? ` • ${formatINR(activePass.amount)}` : ''}
                  </div>
                  <div className="text-label-sm text-muted">
                    {activePass.status === 'pending'
                      ? 'Complete payment at the temple counter or online to confirm entry.'
                      : 'Scan at Temple Counter'}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-md bg-surface border border-border text-body-md text-muted">
                  No active pass yet. Book a Seva to generate an offline-ready QR pass.
                </div>
              )}

              <div>
                <h3 className="font-title text-title-md mb-2">Sankalpa Passport Timeline</h3>
                <div className="flex flex-col gap-2">
                  {(homeData?.bookings || []).map((b) => (
                    <div key={`b-${b.id}`} className="p-3 rounded-sm bg-surface border border-border flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{b.service_name}</div>
                        <div className="text-label-sm text-muted tabular-nums">
                          <span className="font-mono">{b.booking_code}</span> • {String(b.booking_date).slice(0, 10)} • {formatINR(b.amount)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRepeatBooking(b.id)}
                        className="px-2.5 py-1 rounded bg-secondary-container text-on-secondary-container text-label-sm font-label shrink-0"
                      >
                        1-Tap Repeat
                      </button>
                    </div>
                  ))}
                  {(homeData?.donations || []).map((d) => (
                    <div key={`d-${d.id}`} className="p-3 rounded-sm bg-surface border border-border flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">
                          {d.cause} {d.status === 'pending' ? '(Pending)' : d.status === 'failed' || d.status === 'cancelled' ? `(${d.status})` : '(80G Receipt)'}
                        </div>
                        <div className="text-label-sm text-muted tabular-nums">
                          <span className="font-mono">{d.receipt_no}</span> • {formatINR(d.amount)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-label-sm font-label capitalize shrink-0 ${
                          d.status === 'completed'
                            ? 'bg-status-confirmed-bg text-status-confirmed'
                            : d.status === 'pending'
                            ? 'bg-status-pending-bg text-status-pending'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {d.status || 'completed'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: DONATE (Digital Hundi + Opt-in Donor Wall + Annadhanam Calendar) */}
          {tab === 'donate' && (
            <div className="flex flex-col gap-4">
              <form onSubmit={handleDonate} className="flex flex-col gap-3">
                <h2 className="font-display text-headline-md">{lang === 'ta' ? 'டிஜிட்டல் உண்டியல் & அன்னதானம்' : 'Digital Hundi & Annadhanam'}</h2>
                {!user && (
                  <input type="text" aria-label="Your full name" placeholder="Your Full Name *" value={guestDonorName} onChange={(e) => setGuestDonorName(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface" required />
                )}
                <select aria-label="Donation cause" value={cause} onChange={(e) => setCause(e.target.value)} className="px-3 py-2 rounded-sm border border-border bg-surface">
                  <option>Daily Annadhanam</option>
                  <option>Goshala &amp; Cow Care</option>
                  <option>Gopuram Heritage Restoration</option>
                </select>
                {cause === 'Daily Annadhanam' && (
                  <div>
                    <label htmlFor="mobile-sponsor-date" className="block text-label-sm text-muted mb-1">Annadhanam Sponsor Date</label>
                    <input id="mobile-sponsor-date" type="date" value={sponsorDate} onChange={(e) => setSponsorDate(e.target.value)} className="w-full px-3 py-2 rounded-sm border border-border bg-surface" />
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {[251, 501, 1100].map((v) => (
                    <button type="button" key={v} onClick={() => setAmount(v)} className={`py-2 rounded-sm border tabular-nums ${amount === v ? 'bg-primary text-on-dark border-primary' : 'bg-surface border-border'}`}>
                      ₹{v}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['UPI', 'Card', 'NetBanking'].map((m) => (
                    <button type="button" key={m} onClick={() => setMethod(m)} className={`py-2 rounded-sm border text-label-md ${method === m ? 'bg-secondary text-on-secondary border-secondary' : 'bg-surface border-border'}`}>
                      {m}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-label-md">
                  <input type="checkbox" checked={showOnWall} onChange={(e) => setShowOnWall(e.target.checked)} className="w-4 h-4 accent-primary" />
                  <span>Display my name on Opt-In Donor Wall</span>
                </label>
                <button type="submit" className="py-3 rounded-sm bg-primary text-on-dark font-label text-label-lg">
                  Donate {formatINR(amount)} (80G Receipt)
                </button>
              </form>

              {sponsorReceipt && (
                <div className="p-3.5 rounded-md bg-tertiary-container/50 border border-tertiary text-center animate-celebrate">
                  <div className="font-display text-title-md">Annadhanam Sponsor Card</div>
                  <div className="text-label-sm mt-1">{sponsorReceipt.donor_name} • {sponsorReceipt.sponsor_date} • {sponsorReceipt.receipt_no}</div>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`🙏 Sponsored Daily Annadhanam on ${sponsorReceipt.sponsor_date} at Sri Kapaleeshwarar Temple (${sponsorReceipt.receipt_no}).`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block mt-2 px-3 py-1.5 rounded bg-status-confirmed text-white text-label-sm"
                  >
                    Share Sponsor Card on WhatsApp
                  </a>
                </div>
              )}

              {donorWall.length > 0 && (
                <div className="p-3.5 rounded-md bg-surface border border-border">
                  <div className="font-title text-title-md mb-2">Opt-In Donor Wall</div>
                  <div className="flex flex-col gap-1.5">
                    {donorWall.slice(0, 5).map((d) => (
                      <div key={d.id} className="flex justify-between text-label-sm py-1 border-b border-border/50 last:border-0">
                        <span className="font-medium">{d.donor_name}</span>
                        <span className="tabular-nums text-primary-text">{formatINR(d.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: PROFILE (Family Vault, Elderly Mode, Consent, Priest Helpdesk) */}
          {tab === 'profile' && user && (
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-headline-md">{lang === 'ta' ? 'சுயவிவரம் & குடும்பம்' : 'Profile, Family & Settings'}</h2>

              <div className="p-3.5 rounded-md bg-surface border border-border flex items-center justify-between">
                <div>
                  <div className="font-title text-title-md">Elderly Large-Text Mode</div>
                  <div className="text-label-sm text-muted">Larger, high-legibility text across app</div>
                </div>
                <input type="checkbox" checked={elderlyMode} onChange={toggleElderlyMode} className="w-5 h-5 accent-primary" />
              </div>

              <div className="p-3.5 rounded-md bg-surface border border-border flex flex-col gap-2">
                <div className="font-title text-title-md">Family Sankalpa Profiles ({familyList.length})</div>
                {familyList.map((f) => (
                  <div key={f.id} className="p-2 rounded bg-canvas text-label-sm flex justify-between">
                    <span><strong>{f.name}</strong> ({f.relation}) • {f.gotra} / {f.nakshatra}</span>
                    {f.occasion_date && <span className="tabular-nums">{f.occasion_date}</span>}
                  </div>
                ))}
                <form onSubmit={handleAddFamily} className="grid grid-cols-2 gap-2 pt-2 border-t border-border">
                  <input type="text" aria-label="Family member name" placeholder="Member Name *" value={newFamily.name} onChange={(e) => setNewFamily({ ...newFamily, name: e.target.value })} className="px-2.5 py-1.5 rounded border border-border text-label-md" required />
                  <input type="text" aria-label="Relation" placeholder="Relation" value={newFamily.relation} onChange={(e) => setNewFamily({ ...newFamily, relation: e.target.value })} className="px-2.5 py-1.5 rounded border border-border text-label-md" />
                  <input type="text" aria-label="Family member gotra" placeholder="Gotra" value={newFamily.gotra} onChange={(e) => setNewFamily({ ...newFamily, gotra: e.target.value })} className="px-2.5 py-1.5 rounded border border-border text-label-md" />
                  <input type="text" aria-label="Family member nakshatra" placeholder="Nakshatra" value={newFamily.nakshatra} onChange={(e) => setNewFamily({ ...newFamily, nakshatra: e.target.value })} className="px-2.5 py-1.5 rounded border border-border text-label-md" />
                  <button type="submit" className="col-span-2 py-2 rounded bg-primary text-on-dark text-label-md">Add Family Member</button>
                </form>
              </div>

              <form onSubmit={handleSendMessage} className="p-3.5 rounded-md bg-surface border border-border flex flex-col gap-2">
                <div className="font-title text-title-md">Ask Priest / Seva Desk</div>
                <input type="text" aria-label="Message subject" placeholder="Subject" value={msgForm.subject} onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })} className="px-3 py-1.5 rounded border border-border" required />
                <textarea rows={2} aria-label="Sankalpa question" placeholder="Your Sankalpa question…" value={msgForm.message} onChange={(e) => setMsgForm({ ...msgForm, message: e.target.value })} className="px-3 py-1.5 rounded border border-border" required />
                <button type="submit" className="py-2 rounded bg-secondary text-on-secondary text-label-md font-label">Send to Desk</button>
              </form>
            </div>
          )}

          {/* SIGN IN TAB (Guest) */}
          {tab === 'signin' && !user && (
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-headline-md">Devotee Sign In</h2>
              {loginError && (
                <div role="alert" className="p-2.5 rounded bg-error-container text-on-error-container text-body-md">{loginError}</div>
              )}
              <form onSubmit={handleMobileLogin} className="flex flex-col gap-3 bg-surface p-4 rounded-md border border-border">
                <input type="email" aria-label="Email" autoComplete="email" spellCheck={false} placeholder="Email" value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} className="px-3 py-2 rounded-sm border border-border" required />
                <input type="password" aria-label="Password" autoComplete="current-password" placeholder="Password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} className="px-3 py-2 rounded-sm border border-border" required />
                <button type="submit" className="py-2.5 rounded-sm bg-primary text-on-dark hover:bg-primary-hover transition-colors font-label text-label-md">Sign In</button>
              </form>
              {demoEnabled && (
                <button
                  type="button"
                  onClick={() => login('devotee@templeos.in', 'Temple@123').then(() => setTab('home')).catch(() => {})}
                  className="py-2 rounded-sm border border-border bg-canvas text-label-md"
                >
                  Demo Devotee Sign In (Testing Mode)
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom Navigation */}
        <nav className={`bg-surface border-t border-border grid ${user ? 'grid-cols-5' : 'grid-cols-3'} py-2`}>
          {navTabs.map((b) => (
            <button
              key={b.id}
              onClick={() => setTab(b.id)}
              className={`flex flex-col items-center gap-0.5 py-1 text-label-sm ${
                tab === b.id ? 'text-primary-text font-semibold' : 'text-muted'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">{b.icon}</span>
              <span className="truncate max-w-full px-1">{b.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
