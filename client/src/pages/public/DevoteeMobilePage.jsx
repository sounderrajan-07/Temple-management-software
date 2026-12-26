import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { PanchangamCard } from '../../components/ui';

/** Deterministic SVG QR-style matrix for a booking/queue code (works offline). */
function QrPassSvg({ code }) {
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
    <svg viewBox="0 0 110 110" className="w-28 h-28 bg-white p-2 rounded-DEFAULT border border-outline-variant mx-auto">
      {cells.map((cell, i) => (
        <rect key={i} x={cell.c * 10} y={cell.r * 10} width="8.5" height="8.5" rx="1.5" fill="#1F1A17" />
      ))}
    </svg>
  );
}

export default function DevoteeMobilePage() {
  const { user, login, logout } = useAuth();
  const { lang, setLang } = useI18n();
  const [tab, setTab] = useState('home');
  const [phonePreview, setPhonePreview] = useState(false);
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
    loadPublic();
    loadDevotee();
    const timer = setInterval(loadPublic, 30000);
    return () => clearInterval(timer);
  }, [user]);

  async function handleDonate(e) {
    e.preventDefault();
    const donorName = user?.full_name || guestDonorName.trim();
    if (!donorName) return;
    const res = await api.post('/donations', {
      donor_name: donorName,
      donor_phone: user?.phone || undefined,
      donor_email: user?.email || undefined,
      cause,
      amount: Number(amount),
      payment_method: method,
      is_80g: true,
      show_on_donor_wall: Boolean(showOnWall),
      sponsor_date: cause === 'Daily Annadhanam' ? sponsorDate : null,
    });
    if (cause === 'Daily Annadhanam') {
      setSponsorReceipt({ ...res.donation, sponsor_date: sponsorDate });
    }
    showToast(`Offering received! Receipt: ${res.donation.receipt_no}`);
    if (!user) setGuestDonorName('');
    loadPublic();
    loadDevotee();
  }

  async function handleBookSeva(e) {
    e.preventDefault();
    const svc = services.find((s) => String(s.id) === String(bookServiceId));
    if (!svc) return;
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
      amount: svc.price,
      payment_mode: 'UPI',
    });
    localStorage.setItem('templeos_offline_pass', JSON.stringify(res.booking));
    setOfflinePass(res.booking);
    showToast(`Booked! Pass ${res.booking.booking_code} ready.`);
    loadDevotee();
    setTab('pass');
  }

  async function handleRepeatBooking(bookingId) {
    const res = await api.post(`/devotee/repeat-booking/${bookingId}`, {});
    localStorage.setItem('templeos_offline_pass', JSON.stringify(res.booking));
    setOfflinePass(res.booking);
    showToast(`1-Tap Repeat Confirmed: ${res.booking.booking_code}`);
    loadDevotee();
    setTab('pass');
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
<<<<<<< HEAD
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
=======
    <div className={`min-h-screen bg-surface-container flex flex-col items-center py-4 px-3 sm:py-6 sm:px-4 ${elderlyMode ? 'text-[17px]' : ''}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {user && user.role !== 'devotee' && (
          <Link to="/admin/overview" className="px-3 py-1.5 rounded-DEFAULT bg-surface-container-lowest border border-outline text-label-md">
            ← Admin
          </Link>
        )}
        <Link to="/website" className="px-3 py-1.5 rounded-DEFAULT bg-surface-container-lowest border border-outline text-label-md">
          {lang === 'ta' ? 'கோவில் இணையதளம்' : 'Public Website'}
        </Link>
        <button
          type="button"
          onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
          className="px-3 py-1.5 rounded-DEFAULT bg-surface-container-lowest border border-outline text-label-md"
        >
          {lang === 'en' ? 'தமிழ்' : 'EN'}
        </button>
      </div>

      {/* Mobile App Frame (390px friendly) */}
      <div className="w-full max-w-md bg-surface border border-outline-variant rounded-xl shadow-xl overflow-hidden flex flex-col min-h-[740px]">
        <header className="bg-primary text-on-primary px-4 py-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="font-display text-title-lg truncate">TempleOS Bhakti</div>
              {demoEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-label shrink-0">Seed / Demo</span>
              )}
            </div>
            <div className="text-label-sm opacity-90 truncate">
              {user ? `Namaste, ${user.full_name}` : 'Guest Mode • Public Darshan & Temples'}
            </div>
          </div>
          {user ? (
            <button onClick={logout} className="px-2.5 py-1 rounded bg-white/15 text-label-sm hover:bg-white/25 shrink-0">
              {lang === 'ta' ? 'வெளியேறு' : 'Sign Out'}
            </button>
          ) : (
            <button onClick={() => setTab('signin')} className="px-2.5 py-1 rounded bg-white/15 text-label-sm hover:bg-white/25 shrink-0">
              {lang === 'ta' ? 'உள்நுழைக' : 'Sign In'}
            </button>
          )}
        </header>

        {toast && (
          <div className="mx-4 mt-3 p-3 rounded-DEFAULT bg-status-confirmed-bg text-status-confirmed text-label-md animate-celebrate">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
            {toast}
          </div>
        )}

<<<<<<< HEAD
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
=======
        <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4">
          {/* TAB 1: HOME (Guest vs Devotee) */}
          {tab === 'home' && (
            <>
              {darshan && (
                <div className="p-4 rounded-md bg-secondary text-on-secondary">
                  <div className="flex items-center justify-between text-label-sm uppercase opacity-85">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-green-300 live-pulse-ring" />
                      <span>{lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan'}</span>
                    </span>
                    {darshan.updated_at && (
                      <span className="font-mono">
                        {new Date(darshan.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                  <div className="font-display text-title-lg mt-1">{darshan.darshan_status}</div>
                  <div className="text-label-md mt-1">
                    Wait: ~{darshan.queue_wait_mins} mins • Next: {darshan.next_aarti_name} ({darshan.next_aarti_time})
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
                  </div>
                )}

<<<<<<< HEAD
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
=======
              {/* Logged-in Devotee Exclusive Home */}
              {user ? (
                <>
                  {/* Upcoming Seva + QR Pass Preview */}
                  {activePass ? (
                    <div className="p-4 rounded-md bg-surface-container-lowest border border-primary/30 shadow-card flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-label-sm">
                          {lang === 'ta' ? 'வரவிருக்கும் சேவை' : 'Upcoming Seva Pass'}
                        </span>
                        <div className="font-display text-title-md mt-1 truncate">{activePass.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant font-mono">
                          {activePass.booking_code} • {String(activePass.booking_date).slice(0, 10)} {activePass.time_slot}
                        </div>
                        <button onClick={() => setTab('pass')} className="mt-2 text-label-sm text-primary-text font-semibold underline">
                          {lang === 'ta' ? 'QR பாஸ் திறக்கவும்' : 'Open QR Darshan Pass →'}
                        </button>
                      </div>
                      <div className="shrink-0 scale-75 origin-right">
                        <QrPassSvg code={activePass.booking_code} />
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-md bg-surface-container-lowest border border-outline-variant flex items-center justify-between gap-3">
                      <div>
                        <div className="font-title text-title-md">{lang === 'ta' ? 'சேவை முன்பதிவு' : 'Book Your Next Seva'}</div>
                        <div className="text-label-sm text-on-surface-variant">Get instant Sankalpa &amp; QR Darshan Pass</div>
                      </div>
                      <button onClick={() => setTab('book')} className="px-3 py-1.5 rounded-DEFAULT bg-primary text-on-primary text-label-md">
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
                            <div className="text-label-sm text-on-surface-variant mt-0.5">
                              Token <strong className="font-mono text-primary-text">{homeData.queueToken.token_code}</strong> • Pos #{homeData.queueToken.position_number} • ETA ~{homeData.queueToken.estimated_wait_mins}m
                              <div className="text-status-confirmed font-medium mt-1">
                                🔔 Leave-Home Alert: Start when ETA reaches 15 mins!
                              </div>
                            </div>
                          ) : (
                            <div className="text-label-sm text-on-surface-variant">Join queue remotely &amp; get Leave-Home alert</div>
                          )}
                        </div>
                        {!homeData.queueToken && (
                          <button onClick={handleJoinQueue} className="px-3 py-1.5 rounded-DEFAULT bg-primary text-on-primary text-label-md shrink-0">
                            Join Queue
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* One-Tap Repeat Booking */}
                  {lastBooking && (
                    <div className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-label-sm text-primary-text font-semibold">1-TAP REPEAT SEVA</div>
                        <div className="font-medium truncate">{lastBooking.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant">{formatINR(lastBooking.amount)} • {lastBooking.gotra || 'Family Sankalpa'}</div>
                      </div>
                      <button
                        onClick={() => handleRepeatBooking(lastBooking.id)}
                        className="px-3 py-1.5 rounded-DEFAULT bg-secondary text-on-secondary text-label-md font-label shrink-0"
                      >
                        Repeat
                      </button>
                    </div>
                  )}

                  {/* Notifications Centre */}
                  {homeData?.notifications?.length > 0 && (
                    <div className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant">
                      <div className="font-title text-label-lg mb-2">{lang === 'ta' ? 'அறிவிப்புகள்' : 'Notifications Centre'}</div>
                      <div className="flex flex-col gap-2">
                        {homeData.notifications.slice(0, 3).map((n) => (
                          <div key={n.id} className="text-label-sm p-2 rounded bg-surface-container-low">
                            <div className="font-semibold text-on-surface">{n.title}</div>
                            <div className="text-on-surface-variant">{n.body}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 rounded-md bg-surface-container-lowest border border-outline-variant flex items-center justify-between gap-3">
                  <div>
                    <div className="font-title text-title-md">Personal Sankalpa &amp; QR Pass</div>
                    <p className="text-label-sm text-on-surface-variant">
                      Sign in as a devotee for your QR Darshan Pass, Sankalpa Passport, 1-tap repeat &amp; family vault.
                    </p>
                  </div>
                  <button onClick={() => setTab('signin')} className="px-3 py-1.5 rounded-DEFAULT bg-primary text-on-primary text-label-md shrink-0">
                    Sign In
                  </button>
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
                </div>
              )}

              {panchangam && <PanchangamCard panchangam={panchangam} compact />}

              {media.length > 0 && (
                <div className="rounded-md overflow-hidden border border-outline-variant bg-surface-container-lowest">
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

<<<<<<< HEAD
              <div className={phonePreview ? '' : 'lg:col-span-5'}>
                <h2 className="font-title text-title-lg mb-3">Nearby Verified Temples</h2>
                <div className={`grid grid-cols-1 gap-3 ${phonePreview ? '' : 'sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'}`}>
                  {temples.map((t) => (
                    <div key={t.id} className="p-3.5 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
                      <div className="font-medium text-on-surface">{t.name}</div>
                      <div className="text-label-sm text-on-surface-variant mt-0.5">{t.city}, {t.state} • {t.deity}</div>
                    </div>
=======
              <div>
                <h2 className="font-title text-title-md mb-2">Verified Temples</h2>
                <div className="flex flex-col gap-2">
                  {temples.map((t) => (
                    <Link key={t.id} to={`/website/${t.slug}`} className="p-3 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant hover:border-primary transition">
                      <div className="font-medium">{t.name}</div>
                      <div className="text-label-sm text-on-surface-variant">{t.city}, {t.state} • {t.deity}</div>
                    </Link>
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
                  ))}
                </div>
              </div>
            </div>
          )}

<<<<<<< HEAD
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
=======
          {/* TAB 2: BOOK SEVA (Logged-in Devotee) */}
          {tab === 'book' && user && (
            <form onSubmit={handleBookSeva} className="flex flex-col gap-3.5">
              <h2 className="font-display text-headline-md">{lang === 'ta' ? 'சேவை முன்பதிவு' : 'Book Pooja / Seva'}</h2>
              <div>
                <label className="block text-label-md text-on-surface-variant mb-1">Select Seva</label>
                <select value={bookServiceId} onChange={(e) => setBookServiceId(e.target.value)} className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest">
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} — {formatINR(s.price)}</option>
                  ))}
                </select>
              </div>
              {familyList.length > 0 && (
                <div>
                  <label className="block text-label-md text-on-surface-variant mb-1">Auto-fill from Family Profile</label>
                  <select
                    onChange={(e) => {
                      const fam = familyList.find((f) => String(f.id) === e.target.value);
                      if (fam) {
                        setBookGotra(fam.gotra || '');
                        setBookNakshatra(fam.nakshatra || '');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest"
                  >
                    <option value="">-- Choose Family Member --</option>
                    {familyList.map((f) => (
                      <option key={f.id} value={f.id}>{f.name} ({f.relation})</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={bookDate} onChange={(e) => setBookDate(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest" required />
                <select value={bookSlot} onChange={(e) => setBookSlot(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest">
                  <option>06:30 AM</option>
                  <option>08:30 AM</option>
                  <option>10:30 AM</option>
                  <option>06:30 PM</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="text" placeholder="Gotra" value={bookGotra} onChange={(e) => setBookGotra(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest" />
                <input type="text" placeholder="Nakshatra" value={bookNakshatra} onChange={(e) => setBookNakshatra(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest" />
              </div>
              <button type="submit" className="py-3 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
                Confirm Seva &amp; Generate QR Pass
              </button>
            </form>
          )}

          {/* TAB 3: PASS & SANKALPA PASSPORT */}
          {tab === 'pass' && user && (
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-headline-md">{lang === 'ta' ? 'தரிசன பாஸ் & பாஸ்போர்ட்' : 'Darshan Pass & Sankalpa Passport'}</h2>
              {activePass ? (
                <div className="p-4 rounded-md bg-surface-container-lowest border-2 border-primary text-center flex flex-col gap-2 shadow-card">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">Offline-Ready QR Darshan Pass</div>
                  <QrPassSvg code={activePass.booking_code} />
                  <div className="font-mono text-title-md font-bold">{activePass.booking_code}</div>
                  <div className="font-medium">{activePass.service_name}</div>
                  <div className="text-label-sm text-on-surface-variant">
                    {String(activePass.booking_date).slice(0, 10)} • {activePass.time_slot} • Scan at Temple Counter
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-md bg-surface-container-lowest border border-outline-variant text-body-md text-on-surface-variant">
                  No active pass yet. Book a Seva to generate an offline-ready QR pass.
                </div>
              )}

              <div>
                <h3 className="font-title text-title-md mb-2">Sankalpa Passport Timeline</h3>
                <div className="flex flex-col gap-2">
                  {(homeData?.bookings || []).map((b) => (
                    <div key={`b-${b.id}`} className="p-3 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{b.service_name}</div>
                        <div className="text-label-sm text-on-surface-variant font-mono">
                          {b.booking_code} • {String(b.booking_date).slice(0, 10)} • {formatINR(b.amount)}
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
                    <div key={`d-${d.id}`} className="p-3 rounded-DEFAULT bg-surface-container-lowest border border-outline-variant">
                      <div className="font-medium">{d.cause} (80G Receipt)</div>
                      <div className="text-label-sm text-on-surface-variant font-mono">
                        {d.receipt_no} • {formatINR(d.amount)}
                      </div>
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
                  <input type="text" placeholder="Your Full Name *" value={guestDonorName} onChange={(e) => setGuestDonorName(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest" required />
                )}
                <select value={cause} onChange={(e) => setCause(e.target.value)} className="px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest">
                  <option>Daily Annadhanam</option>
                  <option>Goshala &amp; Cow Care</option>
                  <option>Gopuram Heritage Restoration</option>
                </select>
                {cause === 'Daily Annadhanam' && (
                  <div>
                    <label className="block text-label-sm text-on-surface-variant mb-1">Annadhanam Sponsor Date</label>
                    <input type="date" value={sponsorDate} onChange={(e) => setSponsorDate(e.target.value)} className="w-full px-3 py-2 rounded-DEFAULT border border-outline bg-surface-container-lowest" />
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {[251, 501, 1100].map((v) => (
                    <button type="button" key={v} onClick={() => setAmount(v)} className={`py-2 rounded-DEFAULT border font-mono ${amount === v ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest border-outline-variant'}`}>
                      ₹{v}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['UPI', 'Card', 'NetBanking'].map((m) => (
                    <button type="button" key={m} onClick={() => setMethod(m)} className={`py-2 rounded-DEFAULT border text-label-md ${method === m ? 'bg-secondary text-on-secondary border-secondary' : 'bg-surface-container-lowest border-outline-variant'}`}>
                      {m}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-label-md">
                  <input type="checkbox" checked={showOnWall} onChange={(e) => setShowOnWall(e.target.checked)} className="w-4 h-4 accent-primary" />
                  <span>Display my name on Opt-In Donor Wall</span>
                </label>
                <button type="submit" className="py-3 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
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
                <div className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant">
                  <div className="font-title text-title-md mb-2">Opt-In Donor Wall</div>
                  <div className="flex flex-col gap-1.5">
                    {donorWall.slice(0, 5).map((d) => (
                      <div key={d.id} className="flex justify-between text-label-sm py-1 border-b border-outline-variant/50 last:border-0">
                        <span className="font-medium">{d.donor_name}</span>
                        <span className="font-mono text-primary-text">{formatINR(d.amount)}</span>
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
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

              <div className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant flex items-center justify-between">
                <div>
                  <div className="font-title text-title-md">Elderly Large-Text Mode</div>
                  <div className="text-label-sm text-on-surface-variant">Larger, high-legibility text across app</div>
                </div>
                <input type="checkbox" checked={elderlyMode} onChange={toggleElderlyMode} className="w-5 h-5 accent-primary" />
              </div>

              <div className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant flex flex-col gap-2">
                <div className="font-title text-title-md">Family Sankalpa Profiles ({familyList.length})</div>
                {familyList.map((f) => (
                  <div key={f.id} className="p-2 rounded bg-surface-container-low text-label-sm flex justify-between">
                    <span><strong>{f.name}</strong> ({f.relation}) • {f.gotra} / {f.nakshatra}</span>
                    {f.occasion_date && <span className="font-mono">{f.occasion_date}</span>}
                  </div>
                ))}
                <form onSubmit={handleAddFamily} className="grid grid-cols-2 gap-2 pt-2 border-t border-outline-variant">
                  <input type="text" placeholder="Member Name *" value={newFamily.name} onChange={(e) => setNewFamily({ ...newFamily, name: e.target.value })} className="px-2.5 py-1.5 rounded border border-outline text-label-md" required />
                  <input type="text" placeholder="Relation" value={newFamily.relation} onChange={(e) => setNewFamily({ ...newFamily, relation: e.target.value })} className="px-2.5 py-1.5 rounded border border-outline text-label-md" />
                  <input type="text" placeholder="Gotra" value={newFamily.gotra} onChange={(e) => setNewFamily({ ...newFamily, gotra: e.target.value })} className="px-2.5 py-1.5 rounded border border-outline text-label-md" />
                  <input type="text" placeholder="Nakshatra" value={newFamily.nakshatra} onChange={(e) => setNewFamily({ ...newFamily, nakshatra: e.target.value })} className="px-2.5 py-1.5 rounded border border-outline text-label-md" />
                  <button type="submit" className="col-span-2 py-2 rounded bg-primary text-on-primary text-label-md">Add Family Member</button>
                </form>
              </div>

              <form onSubmit={handleSendMessage} className="p-3.5 rounded-md bg-surface-container-lowest border border-outline-variant flex flex-col gap-2">
                <div className="font-title text-title-md">Ask Priest / Seva Desk</div>
                <input type="text" placeholder="Subject" value={msgForm.subject} onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })} className="px-3 py-1.5 rounded border border-outline" required />
                <textarea rows={2} placeholder="Your Sankalpa question..." value={msgForm.message} onChange={(e) => setMsgForm({ ...msgForm, message: e.target.value })} className="px-3 py-1.5 rounded border border-outline" required />
                <button type="submit" className="py-2 rounded bg-secondary text-on-secondary text-label-md font-label">Send to Desk</button>
              </form>
            </div>
          )}

          {/* SIGN IN TAB (Guest) */}
          {tab === 'signin' && !user && (
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-headline-md">Devotee Sign In</h2>
              {loginError && (
                <div className="p-2.5 rounded bg-error-container text-on-error-container text-body-md">{loginError}</div>
              )}
              <form onSubmit={handleMobileLogin} className="flex flex-col gap-3 bg-surface-container-lowest p-4 rounded-md border border-outline-variant">
                <input type="email" placeholder="Email" value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
                <input type="password" placeholder="Password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
                <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">Sign In</button>
              </form>
              {demoEnabled && (
                <button
                  type="button"
                  onClick={() => login('devotee@templeos.in', 'Temple@123').then(() => setTab('home')).catch(() => {})}
                  className="py-2 rounded-DEFAULT border border-outline bg-surface-container-low text-label-md"
                >
                  Demo Devotee Sign In (Testing Mode)
                </button>
              )}
            </div>
          )}
        </div>

<<<<<<< HEAD
        {/* Bottom Navigation (visible on mobile or Phone Frame preview) */}
        <nav className={`bg-surface-container-lowest border-t border-outline-variant grid grid-cols-3 py-2 ${phonePreview ? '' : 'md:hidden sticky bottom-0'}`}>
          {[
            { id: 'home', icon: 'home', label: 'Home' },
            { id: 'donate', icon: 'volunteer_activism', label: 'Donate' },
            { id: 'messages', icon: 'chat', label: 'Seva Chat' },
          ].map((b) => (
=======
        {/* Bottom Navigation */}
        <nav className={`bg-surface-container-lowest border-t border-outline-variant grid ${user ? 'grid-cols-5' : 'grid-cols-3'} py-2`}>
          {navTabs.map((b) => (
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
            <button
              key={b.id}
              onClick={() => setTab(b.id)}
              className={`flex flex-col items-center gap-0.5 py-1 text-label-sm ${
                tab === b.id ? 'text-primary-text font-semibold' : 'text-on-surface-variant'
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
