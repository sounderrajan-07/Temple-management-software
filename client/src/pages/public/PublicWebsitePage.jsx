import React, { useEffect, useState, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { PanchangamCard } from '../../components/ui';
import { useI18n } from '../../context/I18nContext';
import { useAuth } from '../../context/AuthContext';

const NEED_FILTERS = [
  { id: 'all', en: 'All Sevas', ta: 'அனைத்து சேவைகள்', keywords: [] },
  { id: 'peace', en: 'Health & Peace', ta: 'ஆரோக்கியம் & அமைதி', keywords: ['rudra', 'abhishekam', 'shanti', 'mrityunjaya', 'pradosham'] },
  { id: 'education', en: 'Education & Career', ta: 'கல்வி & தொழில்', keywords: ['saraswati', 'vidya', 'archana', 'ganapathi', 'homam'] },
  { id: 'prosperity', en: 'Prosperity', ta: 'செல்வம் & வளம்', keywords: ['lakshmi', 'navagraha', 'kubera', 'annadhanam', 'deepam'] },
  { id: 'family', en: 'Family & Marriage', ta: 'குடும்பம் & திருமணம்', keywords: ['kalyana', 'parvati', 'sankalpa', 'archana'] },
  { id: 'ancestors', en: 'Ancestors / Tarpanam', ta: 'முன்னோர் வழிபாடு', keywords: ['tarpanam', 'amavasya', 'pitru', 'homam'] },
];

const DAILY_TIMELINE = [
  { time: '06:00 AM', en: 'Suprabhatham & Viswaroopa Darshan', ta: 'சுப்ரபாதம் & விஸ்வரூப தரிசனம்', icon: 'wb_twilight' },
  { time: '08:30 AM', en: 'Kalasandhi Pooja & Rudra Abhishekam', ta: 'காலசந்தி பூஜை & ருத்ர அபிஷேகம்', icon: 'local_fire_department' },
  { time: '12:00 PM', en: 'Uchikalam Pooja & Annadhanam', ta: 'உச்சிகால பூஜை & அன்னதானம்', icon: 'restaurant' },
  { time: '06:30 PM', en: 'Sayarakshai Deeparadhana', ta: 'சாயரக்ஷை தீபாராதனை', icon: 'light_mode' },
  { time: '08:45 PM', en: 'Arthajamam & Palliarai Pooja', ta: 'அர்த்தஜாமம் & பள்ளியறை பூஜை', icon: 'bedtime' },
];

const HERO_KEYWORDS = [
  { en: 'Online Seva', ta: 'ஆன்லைன் சேவை' },
  { en: 'Annadhanam', ta: 'அன்னதானம்' },
  { en: 'Donations', ta: 'நன்கொடைகள்' },
];

const FAQS = [
  {
    q: { en: 'How do I book a seva or pooja online?', ta: 'ஆன்லைனில் சேவை அல்லது பூஜை எப்படி முன்பதிவு செய்வது?' },
    a: {
      en: 'Browse the seva cards below, sign in with your devotee account when prompted, then choose your date and slot. A WhatsApp confirmation and sankalpa receipt are generated instantly.',
      ta: 'கீழே உள்ள சேவை அட்டைகளைப் பார்த்து, உள்நுழைந்து தேதி மற்றும் நேரத்தைத் தேர்ந்தெடுத்து உறுதி செய்யுங்கள். WhatsApp உறுதிப்படுத்தல் மற்றும் சங்கல்ப ரசீது உடனே கிடைக்கும்.',
    },
  },
  {
    q: { en: 'Are donations eligible for 80G tax exemption?', ta: 'நன்கொடைகளுக்கு 80G வரி விலக்கு உண்டா?' },
    a: {
      en: 'Yes. Eligible donations generate an instant 80G receipt with the temple registration number once you sign in and complete the donation.',
      ta: 'ஆம். தகுதியான நன்கொடைகள் உள்நுழைந்து முடித்தவுடன் கோவில் பதிவு எண்ணுடன் உடனடி 80G ரசீது வழங்கப்படும்.',
    },
  },
  {
    q: { en: 'What does Annadhanam sponsorship cover?', ta: 'அன்னதான நிதி எதற்குப் பயன்படும்?' },
    a: {
      en: 'Annadhanam sponsorship funds the daily midday sacred meal for visiting devotees and pilgrims, prepared in the temple kitchen with full transparency in the trust ledger.',
      ta: 'அன்னதான நிதி தினசரி உச்சிகால பிரசாதத்திற்கும் வந்த திருத்தொண்டர்களுக்கு உணவிற்கும் பயன்படுகிறது; கோவில் கருவூலத்தில் முழு வெளிப்படைத்தன்மையுடன் பதிவு செய்யப்படும்.',
    },
  },
  {
    q: { en: 'Can I reschedule or cancel a booking?', ta: 'முன்பதிவை மறுநாள் மாற்றவோ ரத்து செய்யவோ முடியுமா?' },
    a: {
      en: 'Yes, subject to the temple booking policy. Contact the temple office or use the enquiry form with your booking code and our team will assist with rescheduling or refunds.',
      ta: 'கோவில் முன்பதிவு விதிகளின்படி முடியும். உங்கள் முன்பதிவு எண்ணுடன் கோவில் அலுவலகத்தைத் தொடர்பு கொள்ளவும் அல்லது விசாரணை படிவத்தை அனுப்பவும்.',
    },
  },
  {
    q: { en: 'What are the darshan timings and live queue updates?', ta: 'தரிசன நேரம் மற்றும் நேரடி வரிசை நிலை என்ன?' },
    a: {
      en: 'Darshan is open from 06:00 AM to 09:00 PM with special poojas through the day. The live darshan strip updates queue wait and the next aarti countdown every 30 seconds.',
      ta: 'தரிசனம் காலை 6:00 முதல் இரவு 9:00 வரை; நாள் முழுவதும் சிறப்பு பூஜைகள் நடக்கும். நேரடி வரிசை காத்திருப்பு மற்றும் அடுத்த ஆரத்தி கவுண்டவுன் 30 விநாடிக்கு ஒருமுறை புதுப்பிக்கப்படும்.',
    },
  },
  {
    q: { en: 'Do I need an account for every seva and donation?', ta: 'ஒவ்வொரு சேவை மற்றும் நன்கொடைக்கும் கணக்கு தேவையா?' },
    a: {
      en: 'Browsing is always open, but booking sevas and making donations require a devotee sign-in so that receipts, sankalpa details and 80G records stay securely linked to you.',
      ta: 'பார்வைக்கு கணக்கு தேவையில்லை; ஆனால் சேவை முன்பதிவு மற்றும் நன்கொடைக்கு தேவகோட்டை உள்நுழைவு தேவை — ரசீது, சங்கல்பம் மற்றும் 80G பதிவுகள் பாதுகாப்பாக இணைக்கப்படும்.',
    },
  },
];

function computeAartiCountdown(nextAartiTime, nowMs) {
  if (!nextAartiTime) return '--:--:--';
  const match = String(nextAartiTime).match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return nextAartiTime;
  let h = Number(match[1]);
  const m = Number(match[2]);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && h !== 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;

  const now = new Date(nowMs);
  const target = new Date(nowMs);
  target.setHours(h, m, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function getCrowdLevel(waitMins) {
  const w = Number(waitMins || 0);
  if (w <= 15) return { en: 'Low Crowd • Smooth Flow', ta: 'குறைந்த கூட்டம் • எளிய தரிசனம்', pct: 28, bar: 'bg-status-confirmed' };
  if (w <= 35) return { en: 'Moderate Crowd', ta: 'மிதமான கூட்டம்', pct: 60, bar: 'bg-status-pending' };
  return { en: 'Heavy Crowd • Expect Wait', ta: 'அதிக கூட்டம்', pct: 90, bar: 'bg-error' };
}

export default function PublicWebsitePage() {
  const { slug } = useParams();
  const { lang, setLang } = useI18n();
  const { user, login } = useAuth();
  const [temple, setTemple] = useState(null);
  const [services, setServices] = useState([]);
  const [festivals, setFestivals] = useState([]);
  const [media, setMedia] = useState([]);
  const [panchangam, setPanchangam] = useState(null);
  const [details, setDetails] = useState({ priests: [], live_stream_url: '', hero_video_url: '' });
  const [darshan, setDarshan] = useState(null);
  const [festTheme, setFestTheme] = useState(null);
  const [truthMeta, setTruthMeta] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [needFilter, setNeedFilter] = useState('all');
  const [galleryCat, setGalleryCat] = useState('all');
  const [posterFestival, setPosterFestival] = useState(null);
  const [bookingService, setBookingService] = useState(null);
  const [bookForm, setBookForm] = useState({ devotee_name: '', devotee_phone: '', gotra: '', nakshatra: '', booking_date: new Date().toISOString().slice(0, 10), time_slot: '06:30 AM' });
  const [enquiry, setEnquiry] = useState({ devotee_name: '', devotee_phone: '', category: 'Seva Enquiry', subject: '', message: '' });
  const [donationForm, setDonationForm] = useState({ donor_name: '', donor_phone: '', cause: 'Daily Annadhanam', amount: 1100 });
  const [platformCfg, setPlatformCfg] = useState(null);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regForm, setRegForm] = useState({ name: '', deity: '', city: '', state: '', phone: '', email: '' });
  const [bannerMsg, setBannerMsg] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [scrolled, setScrolled] = useState(false);
  const [heroKeywordIdx, setHeroKeywordIdx] = useState(0);
  const [openFaq, setOpenFaq] = useState(0);
  const [authPrompt, setAuthPrompt] = useState(null);
  const [promptLogin, setPromptLogin] = useState({ email: '', password: '' });
  const [promptError, setPromptError] = useState('');
  const [promptLoading, setPromptLoading] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'karthigai-deepam');
    return () => document.documentElement.setAttribute('data-theme', 'sacred-ivory');
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setAuthPrompt(null);
        setPosterFestival(null);
        setBookingService(null);
        setShowRegModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setHeroKeywordIdx((i) => (i + 1) % HERO_KEYWORDS.length), 2300);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    api.get('/public/platform-config').then(setPlatformCfg).catch(() => {});
    const targetSlug = slug || 'kapaleeshwarar';
    let pollTimer = null;
    api.get(`/temples/by-slug/${encodeURIComponent(targetSlug)}`)
      .then((t) => {
        setTemple(t);
        const tid = t.id;
        api.get(`/services?templeId=${tid}`).then((rows) => setServices(rows.filter((r) => r.is_active)));
        api.get(`/festivals?templeId=${tid}`).then(setFestivals);
        api.get(`/media?templeId=${tid}`).then(setMedia).catch(() => {});
        api.get(`/panchangam?templeId=${tid}`).then(setPanchangam).catch(() => {});
        api.get(`/public/festival-theme?templeId=${tid}`).then(setFestTheme).catch(() => {});
        api.get(`/public/temple-details?templeId=${tid}`).then(setDetails).catch(() => {});
        const fetchTruth = () => {
          api.get(`/live-truth?templeId=${tid}`).then((res) => {
            if (res?.darshan) setDarshan(res.darshan);
            setTruthMeta(res);
          }).catch(() => {});
        };
        fetchTruth();
        pollTimer = setInterval(fetchTruth, 30000);
        api.get(`/communications/announcements?templeId=${tid}`).then(setAnnouncements);
      })
      .catch(() => {});
    return () => {
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [slug]);

  const filteredServices = useMemo(() => {
    if (needFilter === 'all') return services;
    const f = NEED_FILTERS.find((x) => x.id === needFilter);
    if (!f) return services;
    const matched = services.filter((s) => {
      const hay = `${s.name} ${s.category} ${s.description || ''}`.toLowerCase();
      return f.keywords.some((kw) => hay.includes(kw));
    });
    return matched.length > 0 ? matched : services;
  }, [services, needFilter]);

  const auspiciousSuggestion = useMemo(() => {
    if (!panchangam) return null;
    const tithiEn = panchangam.tithi?.en || '';
    const nakEn = panchangam.nakshatra?.en || '';
    const wkEn = panchangam.weekday?.en || '';
    if (tithiEn.includes('Pournami')) {
      return {
        en: `Pournami Special (${nakEn}): Recommended — Rudra Abhishekam & Deepa Archana`,
        ta: `பௌர்ணமி சிறப்பு (${panchangam.nakshatra?.ta}): பரிந்துரை — ருத்ர அபிஷேகம் & தீப அர்ச்சனை`,
      };
    }
    if (tithiEn.includes('Ekadashi')) {
      return {
        en: 'Ekadashi Vratam: Recommended — Sahasranama Archana & Annadhanam',
        ta: 'ஏகாதசி விரதம்: பரிந்துரை — சஹஸ்ரநாம அர்ச்சனை & அன்னதானம்',
      };
    }
    return {
      en: `${wkEn} (${nakEn}): Recommended — Nitya Archana & Daily Annadhanam`,
      ta: `${panchangam.weekday?.ta} (${panchangam.nakshatra?.ta}): பரிந்துரை — நித்ய அர்ச்சனை & அன்னதானம்`,
    };
  }, [panchangam]);

  const nextFestival = useMemo(() => {
    if (!festivals.length) return null;
    const future = festivals.find((f) => new Date(f.festival_date).getTime() >= nowMs - 86400000);
    return future || festivals[0];
  }, [festivals, nowMs]);

  const festivalCountdown = useMemo(() => {
    if (!nextFestival) return null;
    const diff = Math.max(0, new Date(nextFestival.festival_date).getTime() - nowMs);
    const days = Math.floor(diff / 86400000);
    const hrs = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    return { days, hrs, mins };
  }, [nextFestival, nowMs]);

  async function submitBooking(e) {
    e.preventDefault();
    try {
      const res = await api.post('/bookings', {
        ...bookForm,
        temple_id: temple?.id || 1,
        service_id: bookingService.id,
        service_name: bookingService.name,
        payment_mode: 'UPI',
      });
      const bk = res.booking;
      const amtLabel = bk?.amount !== undefined ? formatINR(bk.amount) : '';
      setBookingService(null);
      if (bk?.status === 'pending') {
        setBannerMsg(
          `Booking request saved (${bk.booking_code})${amtLabel ? ` — ${amtLabel}` : ''}. Payment pending before confirmation.`
        );
      } else if (bk?.status === 'waitlist') {
        setBannerMsg(`Added to waitlist (${bk.booking_code}). We will notify you if a slot opens.`);
      } else {
        setBannerMsg(`Booking ${bk?.status || 'received'} (${bk?.booking_code || ''})${amtLabel ? ` — ${amtLabel}` : ''}.`);
      }
    } catch (err) {
      if (/auth|token|401/i.test(err?.message || '')) {
        const pendingSvc = bookingService;
        setBookingService(null);
        setPromptError('Please sign in to complete your booking.');
        setPromptLogin({ email: '', password: '' });
        setAuthPrompt({ type: 'booking', service: pendingSvc });
        return;
      }
      setBannerMsg(err?.message || 'Booking request failed. Please try again.');
    }
  }

  async function submitDonation(e) {
    e.preventDefault();
    try {
      const res = await api.post('/devotee/donations/initiate', {
        temple_id: user?.temple_id || temple?.id || 1,
        cause: donationForm.cause,
        amount: Number(donationForm.amount),
        payment_method: 'UPI',
        is_80g: true,
      });
      setDonationForm({ donor_name: '', donor_phone: '', cause: 'Daily Annadhanam', amount: 1100 });
      setBannerMsg(
        res?.message || `Donation request saved (${res.donation.receipt_no}). Pending payment verification before receipt is issued.`
      );
    } catch (err) {
      setBannerMsg(err?.message || 'Online donations are currently recorded at the temple counter.');
    }
  }

  function handleBookSeva(service) {
    if (user) {
      setBookingService(service);
      return;
    }
    setPromptError('');
    setPromptLogin({ email: '', password: '' });
    setAuthPrompt({ type: 'booking', service });
  }

  function handleDonationIntent(e) {
    e.preventDefault();
    if (!user) {
      setPromptError('');
      setPromptLogin({ email: '', password: '' });
      setAuthPrompt({ type: 'donation' });
      return;
    }
    submitDonation(e);
  }

  async function handlePromptLogin(e) {
    e.preventDefault();
    setPromptLoading(true);
    setPromptError('');
    try {
      await login(promptLogin.email, promptLogin.password);
      const pending = authPrompt;
      setAuthPrompt(null);
      setPromptLogin({ email: '', password: '' });
      if (pending?.type === 'booking' && pending.service) {
        setBookingService(pending.service);
      } else if (pending?.type === 'donation') {
        await submitDonation({ preventDefault() {} });
      }
    } catch (err) {
      setPromptError(err.message || 'Sign in failed. Please check your credentials.');
    } finally {
      setPromptLoading(false);
    }
  }

  async function submitEnquiry(e) {
    e.preventDefault();
    await api.post('/communications/messages', { ...enquiry, temple_id: temple?.id || 1 });
    setEnquiry({ devotee_name: '', devotee_phone: '', category: 'Seva Enquiry', subject: '', message: '' });
    setBannerMsg('Your enquiry has been sent to the Temple Office & Priest Helpdesk!');
  }

  function getWhatsAppPosterUrl(fest) {
    const tName = temple?.name || 'Sri Kapaleeshwarar Temple';
    const dStr = new Date(fest.festival_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const text = `🙏 *${tName}*\n✨ *${fest.title}*\n📅 ${dStr}\n${fest.description || ''}\n\nBook Sevas & Sponsor Lamps: ${window.location.href}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  if (temple?.maintenance_note) {
    return (
      <div data-theme="karthigai-deepam" className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="bg-surface border border-border rounded-md p-8 max-w-md text-center shadow-card">
          <h1 className="font-display text-heading-md text-ink">{temple.name}</h1>
          <p className="text-body-md text-muted mt-2">{temple.maintenance_note}</p>
        </div>
      </div>
    );
  }

  if (temple && Array.isArray(temple.enabled_modules) && !temple.enabled_modules.includes('website')) {
    return (
      <div data-theme="karthigai-deepam" className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="bg-surface border border-border rounded-md p-8 max-w-md text-center shadow-card">
          <h1 className="font-display text-heading-md text-ink">{temple.name}</h1>
          <p className="text-body-md text-muted mt-2">
            Public Website module is currently disabled for this temple.
          </p>
        </div>
      </div>
    );
  }

  const activeKeyword = HERO_KEYWORDS[heroKeywordIdx];
  const heroMedia = media.find((m) => m.is_hero) || media[0];
  const heroUrl = heroMedia?.url || '/images/temple-hero.png';
  const heroAlt = (lang === 'ta' && heroMedia?.alt_ta) ? heroMedia.alt_ta : (heroMedia?.alt_en || temple?.name || 'Temple');
  const galleryItems = media.filter((m) => m.is_gallery && (galleryCat === 'all' || m.category === galleryCat));
  const crowd = getCrowdLevel(darshan?.queue_wait_mins);
  const aartiCountdown = computeAartiCountdown(darshan?.next_aarti_time, nowMs);
  const mapQuery = encodeURIComponent(`${temple?.name || 'Sri Kapaleeshwarar Temple'}, ${temple?.address || ''}, ${temple?.city || 'Chennai'}, ${temple?.state || 'Tamil Nadu'}`);
  const containerCls = 'mx-auto w-full max-w-[1360px] px-4 sm:px-6 lg:px-10 xl:px-14';
  const pillPrimary = 'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-pill bg-accent-cta text-on-dark font-label text-label-lg hover:bg-primary-hover transition-colors shadow-sm';
  const pillOutlineDark = 'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-pill border border-white/35 text-on-dark font-label text-label-lg hover:bg-white/10 transition-colors';
  const inputCls = 'min-h-[44px] px-3.5 py-2.5 rounded-sm border border-border bg-canvas text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

  return (
    <div data-theme="karthigai-deepam" className="min-h-screen bg-canvas text-ink font-body antialiased overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-pill focus:bg-primary focus:text-on-dark focus:shadow-popover"
      >
        Skip to main content
      </a>

      {/* Transparent-to-opaque sticky header */}
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-[background-color,border-color,box-shadow] duration-300 ${
          scrolled
            ? 'bg-primary/95 backdrop-blur-md border-b border-white/10 shadow-popover'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <div className={`${containerCls} h-[72px] flex items-center justify-between gap-4`}>
          <Link to="/website" className="flex items-center gap-3 min-w-0 group">
            <img
              src={temple?.branding?.logo_url || '/images/temple-hero.png'}
              alt={temple?.name || 'Temple'}
              className="w-11 h-11 rounded-full object-cover border-2 border-accent/70 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-title-lg text-on-dark truncate">
                {lang === 'ta' && temple?.name_local ? temple.name_local : (temple?.name || 'Sri Kapaleeshwarar Temple')}
              </div>
              <div className="text-label-sm text-on-dark-muted truncate">
                {temple ? `${temple.city}, ${temple.state}` : 'Mylapore, Chennai'} • {lang === 'ta' ? 'அதிகாரப்பூர்வ தளம்' : 'Official Portal'}
              </div>
            </div>
          </Link>
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-pill border border-white/25 text-on-dark text-label-md font-label hover:bg-white/10 transition-colors"
            >
              {lang === 'en' ? 'தமிழ்' : 'EN'}
            </button>
            <Link
              to="/mobile"
              className="hidden sm:inline-flex px-3.5 py-2 rounded-pill border border-white/25 text-on-dark text-label-md font-label hover:bg-white/10 transition-colors"
            >
              {lang === 'ta' ? 'மொபைல் செயலி' : 'Mobile App'}
            </Link>
            {platformCfg?.new_registrations_open && (
              <button
                type="button"
                onClick={() => setShowRegModal(true)}
                className="hidden md:inline-flex px-3.5 py-2 rounded-pill border border-white/25 text-on-dark text-label-md font-label hover:bg-white/10 transition-colors"
              >
                {lang === 'ta' ? 'கோவில் பதிவு' : 'Register Temple'}
              </button>
            )}
            <Link
              to="/admin/overview"
              className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-pill bg-accent-cta text-on-dark text-label-md font-label hover:bg-primary-hover transition-colors"
            >
              {lang === 'ta' ? 'நிர்வாகம்' : 'Admin Portal'}
            </Link>
          </div>
        </div>
      </header>

      {/* Active Festival Theme Banner */}
      {festTheme?.published && (festTheme.banner_en || festTheme.banner_ta) && (
        <div className="fixed top-[72px] inset-x-0 z-30 py-2 px-4 text-center text-white text-label-md font-label" style={{ backgroundColor: festTheme.primary || 'var(--color-primary)' }}>
          ✨ {lang === 'ta' && festTheme.banner_ta ? festTheme.banner_ta : festTheme.banner_en}
        </div>
      )}

      {bannerMsg && (
        <div role="status" aria-live="polite" className="fixed top-24 left-1/2 -translate-x-1/2 z-50 w-full max-w-xl px-4 animate-celebrate">
          <div className="p-3.5 rounded-md bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/30 shadow-popover flex items-center justify-between gap-3">
            <span className="text-label-md">{bannerMsg}</span>
            <button onClick={() => setBannerMsg('')} className="font-bold px-1.5" aria-label="Dismiss notification">✕</button>
          </div>
        </div>
      )}

      <main id="main-content" className="flex flex-col animate-page-enter">
        {/* ============================================================
            BAND 1 — DARK HERO (50/50 highlight split)
           ============================================================ */}
        <section className="relative w-full bg-primary text-on-dark overflow-hidden">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-accent/15 blur-3xl" />
            <div className="absolute bottom-0 right-0 w-[520px] h-[520px] rounded-full bg-black/30 blur-3xl" />
          </div>
          <div className={`${containerCls} relative pt-32 pb-16 lg:pt-40 lg:pb-24`}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-center">
              <div className="flex flex-col gap-5">
                <p className="font-serif text-subheading-accent text-sacred-gold italic">
                  {lang === 'ta' ? 'அதிகாரப்பூர்வ தேவஸ்தான தளம்' : 'Official Devasthanam Portal'}
                </p>
                <h1 className="font-display text-4xl sm:text-5xl xl:text-display-xl text-on-dark leading-tight">
                  {lang === 'ta' && temple?.name_local ? temple.name_local : (temple?.name || 'Sacred Heritage, Daily Sevas & Live Darshan')}
                </h1>
                <div className="text-heading-md sm:text-heading-lg font-display text-on-dark/95">
                  {lang === 'ta' ? 'இன்று ' : 'Today: '}
                  <span key={activeKeyword.en} className="text-sacred-gold animate-page-enter inline-block">
                    {lang === 'ta' ? activeKeyword.ta : activeKeyword.en}
                  </span>
                </div>
                <p className="text-body-lg text-on-dark-muted max-w-xl">
                  {temple
                    ? `${temple.deity} • ${lang === 'ta' ? 'நேரம்' : 'Timings'}: ${temple.timings || '06:00 AM - 09:00 PM'}${temple.phone ? ` • ${temple.phone}` : ''}`
                    : 'Book Rudra Abhishekam, Navagraha Archana, or sponsor Daily Annadhanam online with instant Sankalpa confirmation.'}
                </p>
                {darshan?.advisory_note && (
                  <div className="p-3.5 rounded-md bg-white/10 border border-white/15 text-body-md text-on-dark max-w-xl">
                    <strong className="font-label">{lang === 'ta' ? 'கோவில் அறிவிப்பு' : 'Temple Advisory'}:</strong> {darshan.advisory_note}
                  </div>
                )}
                <div className="flex flex-wrap gap-3 pt-1">
                  <a href="#sevas" className={pillPrimary}>
                    <span className="material-symbols-outlined text-[18px]">spa</span>
                    <span>{lang === 'ta' ? 'சேவை முன்பதிவு' : 'Discover & Book Sevas'}</span>
                  </a>
                  <a href="#darshan-theatre" className={pillOutlineDark}>
                    <span className="relative flex w-2 h-2">
                      <span className="absolute inline-flex w-full h-full rounded-full bg-status-cancelled opacity-75 animate-ping" />
                      <span className="relative inline-flex w-2 h-2 rounded-full bg-status-cancelled" />
                    </span>
                    <span>{lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan Theatre'}</span>
                  </a>
                </div>
              </div>

              <div className="relative">
                <div className="relative rounded-lg overflow-hidden border border-white/15 shadow-popover aspect-[4/3] lg:aspect-[5/4] bg-black/30">
                  {details.hero_video_url ? (
                    <video
                      src={details.hero_video_url}
                      poster={heroUrl}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={heroUrl}
                      alt={heroAlt}
                      fetchpriority="high"
                      className={`w-full h-full object-cover object-${heroMedia?.crop_focus || 'center'}`}
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                  <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="px-3 py-1.5 rounded-pill bg-black/55 backdrop-blur-sm text-on-dark text-label-sm font-label border border-white/15">
                      {lang === 'ta' ? 'ஸ்ரீ கபாலீஸ்வரர் ஆலயம்' : 'Shri Kapaleeshwarar Temple'}
                    </span>
                    <span className="px-3 py-1.5 rounded-pill bg-accent-cta text-on-dark text-label-sm font-label">
                      {lang === 'ta' ? 'தினசரி சேவைகள்' : 'Daily Sevas Open'}
                    </span>
                  </div>
                </div>
                {/* Live darshan floating strip */}
                {darshan && (
                  <div className="mt-4 lg:mt-0 lg:absolute lg:-bottom-8 lg:-left-6 flex flex-wrap items-center gap-3 px-4 py-3 rounded-md bg-surface text-ink border border-border shadow-popover max-w-sm">
                    <span className="w-9 h-9 rounded-full bg-status-cancelled-bg text-status-cancelled flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[18px]">sensors</span>
                    </span>
                    <div className="min-w-0">
                      <div className="text-label-sm text-status-cancelled font-label uppercase tracking-wide">{lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan'}</div>
                      <div className="text-label-md text-ink truncate">{darshan.darshan_status}</div>
                    </div>
                    <div className="ml-auto text-right shrink-0">
                      <div className="text-label-sm text-muted">{lang === 'ta' ? 'காத்திருப்பு' : 'Queue'}</div>
                      <div className="tabular-nums text-label-md text-ink font-bold">~{darshan.queue_wait_mins}m</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            BAND 2 — LIGHT: Panchangam + Announcements
           ============================================================ */}
        <section className="w-full bg-canvas py-12 lg:py-16">
          <div className={`${containerCls} flex flex-col gap-8`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'இன்றைய பஞ்சாங்கம்' : 'Today’s Almanac'}
                </p>
                <h2 className="font-display text-heading-md text-ink mt-1">
                  {lang === 'ta' ? 'நாளின் சுப நேரங்கள்' : 'Auspicious Day & Temple Notices'}
                </h2>
              </div>
              {auspiciousSuggestion && (
                <p className="text-body-md text-muted max-w-xl">
                  ✨ {lang === 'ta' ? auspiciousSuggestion.ta : auspiciousSuggestion.en}
                </p>
              )}
            </div>
            {panchangam && <PanchangamCard panchangam={panchangam} />}

            {announcements.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {announcements.slice(0, 4).map((a) => (
                  <div key={a.id} className="p-4 rounded-md bg-surface border border-accent/35 shadow-card flex flex-col gap-1">
                    <div className="inline-flex items-center gap-1.5 text-label-sm uppercase text-accent-text font-label">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" aria-hidden="true" />
                      <span>{a.priority} • {a.language}</span>
                    </div>
                    <div className="font-title text-title-md text-ink mt-0.5">{a.title}</div>
                    <p className="text-body-sm text-muted mt-1">{a.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ============================================================
            BAND 3 — DARK: Live Darshan Theatre
           ============================================================ */}
        {darshan && (
          <section id="darshan-theatre" className="scroll-mt-24 w-full bg-primary text-on-dark py-12 lg:py-16">
            <div className={`${containerCls} flex flex-col gap-6`}>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-serif text-subheading-accent text-sacred-gold italic">
                    {lang === 'ta' ? 'சன்னதி நேரடி நிலை' : 'Sanctum Live Status'}
                  </p>
                  <h2 className="font-display text-heading-md text-on-dark mt-1">
                    {lang === 'ta' ? 'நேரடி தரிசன அரங்கம்' : 'Live Darshan Theatre'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-label-md text-on-dark-muted">
                  <span className="w-2.5 h-2.5 rounded-full bg-status-cancelled live-pulse-ring" />
                  <span>{darshan.darshan_status}</span>
                  <span>• {lang === 'ta' ? 'காத்திருப்பு' : 'Queue Wait'}: ~{darshan.queue_wait_mins} mins</span>
                  {darshan.updated_at && (
                    <span className="tabular-nums text-label-sm">
                      (Updated {new Date(darshan.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})
                    </span>
                  )}
                  {truthMeta?.demo_mode_enabled && (
                    <span className="px-2 py-0.5 rounded-pill bg-white/15 text-label-sm">Demo Data</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-7 rounded-lg overflow-hidden border border-white/15 bg-black relative min-h-[280px] flex items-center justify-center">
                  {details.live_stream_url ? (
                    <iframe
                      src={details.live_stream_url}
                      title="Live Darshan Stream"
                      className="w-full h-full min-h-[300px]"
                      allowFullScreen
                    />
                  ) : (
                    <>
                      <img
                        src={media.find((m) => m.category === 'deity')?.url || '/images/deity-sanctum.png'}
                        alt="Sanctum Live Status"
                        className="w-full h-full max-h-[400px] object-cover opacity-80"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent p-5 flex flex-col justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 rounded-pill bg-status-cancelled text-white text-label-sm font-label flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                            {lang === 'ta' ? 'நேரடி சன்னதி நிலை' : 'LIVE SANCTUM STATUS'}
                          </span>
                        </div>
                        <div>
                          <div className="font-display text-heading-md text-white">{darshan.darshan_status}</div>
                          <div className="text-label-md text-white/85 mt-1">{darshan.prasad_status}</div>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="lg:col-span-5 flex flex-col gap-4">
                  <div className="p-5 rounded-lg bg-white/5 border border-white/10">
                    <div className="flex justify-between text-label-md mb-2 text-on-dark">
                      <span>{lang === 'ta' ? 'கூட்ட அளவு' : 'Crowd Meter'}</span>
                      <span className="font-label text-sacred-gold">{lang === 'ta' ? crowd.ta : crowd.en}</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden">
                      <div className={`h-full rounded-full transition-[width] duration-500 ${crowd.bar}`} style={{ width: `${crowd.pct}%` }} />
                    </div>
                    <div className="text-label-sm text-on-dark-muted mt-2">
                      {lang === 'ta' ? 'தற்போதைய வரிசை நேரம்' : 'Current Queue Wait'}: <strong className="text-on-dark">~{darshan.queue_wait_mins} mins</strong>
                    </div>
                  </div>

                  <div className="p-5 rounded-lg bg-accent/15 border border-accent/35 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-serif text-subheading-accent text-sacred-gold">
                        {lang === 'ta' ? 'அடுத்த ஆரத்தி' : 'Next Aarti Countdown'}
                      </div>
                      <div className="font-title text-title-md text-on-dark mt-0.5">{darshan.next_aarti_name}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular-nums text-heading-md font-bold text-on-dark">{aartiCountdown}</div>
                      <div className="text-label-sm text-on-dark-muted">{darshan.next_aarti_time}</div>
                    </div>
                  </div>

                  <div className="p-5 rounded-lg bg-white/5 border border-white/10 flex-1">
                    <div className="text-label-sm uppercase tracking-wider text-on-dark-muted font-label">
                      {lang === 'ta' ? 'பிரசாதம்' : 'Prasadam Status'}
                    </div>
                    <div className="text-body-lg text-on-dark mt-1">{darshan.prasad_status}</div>
                    <p className="text-body-sm text-on-dark-muted mt-3">
                      {lang === 'ta'
                        ? 'நேரடி வரிசை மற்றும் ஆரத்தி நேரம் 30 விநாடிக்கு ஒருமுறை புதுப்பிக்கப்படும்.'
                        : 'Live queue wait and next aarti countdown refresh automatically every 30 seconds.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================
            BAND 4 — LIGHT: Seva Discovery (3-column cards)
           ============================================================ */}
        <section id="sevas" className="scroll-mt-24 w-full bg-canvas py-12 lg:py-16">
          <div className={`${containerCls} flex flex-col gap-6`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'தேவைக்கேற்ப சேவைகள்' : 'Sacred Sevas & Poojas'}
                </p>
                <h2 className="font-display text-heading-md text-ink mt-1">
                  {lang === 'ta' ? 'தேவைக்கேற்ப சேவைகள்' : 'Discover Poojas & Sevas by Need'}
                </h2>
                <p className="text-body-md text-muted mt-1">
                  {lang === 'ta'
                    ? 'பார்வையிட எந்த கட்டணமும் இல்லை. முன்பதிவு செய்ய உள்நுழைவு தேவை.'
                    : 'Browse freely — sign in when you are ready to book a seva or sponsor an offering.'}
                </p>
              </div>
              {auspiciousSuggestion && (
                <p className="text-body-sm text-accent-text font-label max-w-md">
                  ✨ {lang === 'ta' ? auspiciousSuggestion.ta : auspiciousSuggestion.en}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {NEED_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setNeedFilter(f.id)}
                  className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-pill border text-label-md font-label transition-colors ${
                    needFilter === f.id
                      ? 'bg-primary text-on-dark border-primary'
                      : 'bg-surface border-border text-ink hover:border-primary hover:text-primary'
                  }`}
                >
                  {lang === 'ta' ? f.ta : f.en}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-stagger">
              {filteredServices.map((s) => (
                <article key={s.id} className="bg-surface border border-border rounded-md p-5 shadow-card hover:shadow-card-hover transition-shadow flex flex-col justify-between gap-4">
                  <div>
                    <span className="inline-block px-2.5 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm font-label">
                      {s.category}
                    </span>
                    <h3 className="font-display text-title-lg text-ink mt-3">{s.name}</h3>
                    <p className="text-body-sm text-muted mt-1.5 leading-relaxed">{s.description}</p>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-4 border-t border-border">
                    <div>
                      <div className="text-label-sm text-muted">{lang === 'ta' ? 'காணிக்கை' : 'Offering'}</div>
                      <span className="tabular-nums text-title-lg text-primary font-bold">{formatINR(s.price)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBookSeva(s)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-pill bg-accent-cta text-on-dark font-label text-label-md hover:bg-primary-hover transition-colors"
                    >
                      <span>{lang === 'ta' ? 'முன்பதிவு' : 'Book Seva'}</span>
                      <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                    </button>
                  </div>
                </article>
              ))}
              {filteredServices.length === 0 && (
                <div className="col-span-full p-8 rounded-md bg-surface border border-border text-center text-muted text-body-md">
                  {lang === 'ta' ? 'சேவைகள் ஏற்றப்படுகின்றன…' : 'Sevas will be listed here shortly.'}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ============================================================
            BAND 5 — DARK: Upcoming Festival (50/50 highlight split)
           ============================================================ */}
        {nextFestival && (
          <section className="w-full bg-primary text-on-dark py-12 lg:py-16">
            <div className={`${containerCls}`}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center">
                <div className="relative rounded-lg overflow-hidden border border-white/15 shadow-popover aspect-[4/3]">
                  <img src="/images/festival-deepam.png" alt={nextFestival.title} loading="lazy" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
                  {festivalCountdown && (
                    <div className="absolute bottom-4 left-4 right-4 flex gap-2">
                      {[
                        { v: festivalCountdown.days, l: lang === 'ta' ? 'நாள்' : 'Days' },
                        { v: festivalCountdown.hrs, l: lang === 'ta' ? 'மணி' : 'Hrs' },
                        { v: festivalCountdown.mins, l: lang === 'ta' ? 'நிமி' : 'Min' },
                      ].map((c) => (
                        <div key={c.l} className="flex-1 px-3 py-2.5 rounded-md bg-black/55 backdrop-blur-sm border border-white/15 text-center">
                          <div className="tabular-nums text-title-lg font-bold text-on-dark">{c.v}</div>
                          <div className="text-[10px] uppercase tracking-wider text-on-dark-muted">{c.l}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-4">
                  <p className="font-serif text-subheading-accent text-sacred-gold italic">
                    {lang === 'ta' ? 'வரவிருக்கும் திருவிழா' : 'Upcoming Mahotsavam'}
                  </p>
                  <h2 className="font-display text-heading-lg text-on-dark">{nextFestival.title}</h2>
                  <p className="text-body-lg text-on-dark-muted">{nextFestival.description}</p>
                  <div className="text-label-md text-sacred-gold font-label">
                    {new Date(nextFestival.festival_date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  </div>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setPosterFestival(nextFestival)}
                      className="px-5 py-2.5 rounded-pill bg-surface text-primary font-label text-label-md hover:bg-canvas transition-colors"
                    >
                      {lang === 'ta' ? 'போஸ்டர் பகிர்' : 'Preview & Share Poster'}
                    </button>
                    <a
                      href={getWhatsAppPosterUrl(nextFestival)}
                      target="_blank"
                      rel="noreferrer"
                      className={pillOutlineDark}
                    >
                      {lang === 'ta' ? 'WhatsApp பகிர்வு' : 'Share on WhatsApp'}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================
            BAND 6 — LIGHT: Timings + Priests & Location (50/50)
           ============================================================ */}
        <section className="w-full bg-canvas py-12 lg:py-16">
          <div className={`${containerCls} grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 items-start`}>
            <div className="bg-surface border border-border rounded-lg p-6 lg:p-8 shadow-card">
              <p className="font-serif text-subheading-accent text-accent-text italic">
                {lang === 'ta' ? 'நித்திய பூஜைகள்' : 'Nithya Pooja Schedule'}
              </p>
              <h2 className="font-display text-heading-md text-ink mt-1 mb-5">
                {lang === 'ta' ? 'தினசரி பூஜை நேரங்கள்' : 'Daily Temple Timings Timeline'}
              </h2>
              <div className="flex flex-col gap-3">
                {DAILY_TIMELINE.map((slot) => (
                  <div key={slot.time} className="flex items-center gap-3 p-3.5 rounded-md bg-canvas border border-border">
                    <span className="w-10 h-10 rounded-full bg-primary-container text-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">{slot.icon}</span>
                    </span>
                    <div className="tabular-nums text-label-md font-bold text-primary w-24 shrink-0 whitespace-nowrap">{slot.time}</div>
                    <div className="text-body-md font-medium text-ink">{lang === 'ta' ? slot.ta : slot.en}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-6">
              <div className="bg-surface border border-border rounded-lg p-6 lg:p-8 shadow-card">
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'சிவாச்சார்யார்கள்' : 'Our Archakas'}
                </p>
                <h2 className="font-display text-heading-md text-ink mt-1 mb-4">
                  {lang === 'ta' ? 'அர்ச்சகர்கள்' : 'Temple Priests (Archakas)'}
                </h2>
                {details.priests.length === 0 ? (
                  <p className="text-body-md text-muted">Sanctum priest roster maintained by Temple Office.</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {details.priests.map((p) => (
                      <div key={p.id} className="p-3.5 rounded-md bg-canvas border border-border flex items-center justify-between gap-3">
                        <div>
                          <div className="font-title text-title-md text-ink">{p.full_name}</div>
                          <div className="text-label-sm text-muted">Agama &amp; Veda Sankalpa</div>
                        </div>
                        <span className="px-2.5 py-1 rounded-pill bg-primary-container text-on-primary-container text-label-sm uppercase font-label">
                          {p.preferred_language || 'ta'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-surface border border-border rounded-lg p-6 lg:p-8 shadow-card flex flex-col gap-3">
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'திசை & முகவரி' : 'Visit the Sanctum'}
                </p>
                <h2 className="font-display text-heading-md text-ink">
                  {lang === 'ta' ? 'வழித்தடம் & முகவரி' : 'Location & Directions'}
                </h2>
                <p className="text-body-md text-muted">
                  {temple?.address || '12 North Mada Street, Mylapore'}, {temple?.city || 'Chennai'}, {temple?.state || 'Tamil Nadu'} {temple?.pincode || '600004'}
                </p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-fit inline-flex items-center gap-2 px-5 py-2.5 rounded-pill bg-primary text-on-dark font-label text-label-md hover:bg-primary-hover transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">directions</span>
                  <span>{lang === 'ta' ? 'Google Maps-ல் திறக்கவும்' : 'Open in Google Maps'}</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            BAND 7 — DARK: Annadhanam Donation + Seva Enquiry (50/50)
           ============================================================ */}
        <section className="w-full bg-primary text-on-dark py-12 lg:py-16">
          <div className={`${containerCls} grid grid-cols-1 lg:grid-cols-2 gap-8 items-start`}>
            <form onSubmit={handleDonationIntent} className="bg-surface text-ink border border-border rounded-lg p-6 lg:p-8 shadow-popover flex flex-col gap-3.5">
              <p className="font-serif text-subheading-accent text-accent-text italic">
                {lang === 'ta' ? 'அன்னதானம்' : 'Daily Annadhanam'}
              </p>
              <h2 className="font-display text-heading-md text-ink">
                {lang === 'ta' ? 'அன்னதானம் & திருப்பணி நன்கொடை' : 'Support Daily Annadhanam & Heritage Upkeep'}
              </h2>
              <p className="text-body-md text-muted">Receive instant 80G tax-exempt receipt.</p>
              <input
                type="text"
                aria-label="Full Name"
                placeholder="Your Full Name *"
                value={donationForm.donor_name}
                onChange={(e) => setDonationForm({ ...donationForm, donor_name: e.target.value })}
                className={inputCls}
                required
              />
              <input
                type="tel"
                aria-label="Phone number"
                placeholder="Phone (+91…)"
                value={donationForm.donor_phone}
                onChange={(e) => setDonationForm({ ...donationForm, donor_phone: e.target.value })}
                className={inputCls}
              />
              <select
                aria-label="Donation cause"
                value={donationForm.cause}
                onChange={(e) => setDonationForm({ ...donationForm, cause: e.target.value })}
                className={inputCls}
              >
                <option>Daily Annadhanam</option>
                <option>Goshala &amp; Cow Care</option>
                <option>Gopuram Heritage Restoration</option>
              </select>
              <input
                type="number"
                aria-label="Donation amount in INR"
                min="101"
                value={donationForm.amount}
                onChange={(e) => setDonationForm({ ...donationForm, amount: e.target.value })}
                className={`${inputCls} tabular-nums`}
                required
              />
              <button type="submit" className="mt-1 inline-flex items-center justify-center gap-2 py-3 rounded-pill bg-accent-cta text-on-dark font-label text-label-lg hover:bg-primary-hover transition-colors">
                <span className="material-symbols-outlined text-[18px]">volunteer_activism</span>
                <span>
                  {user
                    ? `Donate ${formatINR(donationForm.amount)} (80G)`
                    : `Sign in & Donate ${formatINR(donationForm.amount)} (80G)`}
                </span>
              </button>
              {!user && (
                <p className="text-label-sm text-muted text-center">
                  Browsing is open to all. Sign in is required only to generate your 80G receipt.
                </p>
              )}
            </form>

            <form onSubmit={submitEnquiry} className="bg-surface text-ink border border-border rounded-lg p-6 lg:p-8 shadow-popover flex flex-col gap-3.5">
              <p className="font-serif text-subheading-accent text-accent-text italic">
                {lang === 'ta' ? 'ஆலய அலுவலகம்' : 'Temple Helpdesk'}
              </p>
              <h2 className="font-display text-heading-md text-ink">
                {lang === 'ta' ? 'சேவை & சங்கல்ப விசாரணை' : 'Ask the Priest / Seva Enquiry'}
              </h2>
              <p className="text-body-md text-muted">Direct two-way helpdesk connected to the Temple Office.</p>
              <input
                type="text"
                aria-label="Your Name"
                placeholder="Your Name *"
                value={enquiry.devotee_name}
                onChange={(e) => setEnquiry({ ...enquiry, devotee_name: e.target.value })}
                className={inputCls}
                required
              />
              <input
                type="tel"
                aria-label="Phone number"
                placeholder="Phone (+91…)"
                value={enquiry.devotee_phone}
                onChange={(e) => setEnquiry({ ...enquiry, devotee_phone: e.target.value })}
                className={inputCls}
              />
              <input
                type="text"
                aria-label="Subject"
                placeholder="Subject *"
                value={enquiry.subject}
                onChange={(e) => setEnquiry({ ...enquiry, subject: e.target.value })}
                className={inputCls}
                required
              />
              <textarea
                rows={3}
                aria-label="Message or Sankalpa question"
                placeholder="Your message or Sankalpa question… *"
                value={enquiry.message}
                onChange={(e) => setEnquiry({ ...enquiry, message: e.target.value })}
                className={`${inputCls} min-h-[92px] py-2.5`}
                required
              />
              <button type="submit" className="mt-1 inline-flex items-center justify-center gap-2 py-3 rounded-pill bg-primary text-on-dark font-label text-label-lg hover:bg-primary-hover transition-colors">
                <span>Send Enquiry</span>
                <span className="material-symbols-outlined text-[18px]">send</span>
              </button>
            </form>
          </div>
        </section>

        {/* ============================================================
            BAND 8 — LIGHT: Gallery + FAQ (2-column accordions)
           ============================================================ */}
        <section className="w-full bg-canvas py-12 lg:py-16">
          <div className={`${containerCls} flex flex-col gap-14`}>
            {media.length > 0 && (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="font-serif text-subheading-accent text-accent-text italic">
                      {lang === 'ta' ? 'திருக்கோவில் காட்சிகள்' : 'Darshan Gallery'}
                    </p>
                    <h2 className="font-display text-heading-md text-ink mt-1">
                      {lang === 'ta' ? 'திருக்கோவில் காட்சிகள்' : 'Sacred Temple Gallery'}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {['all', 'temple', 'deity', 'festival', 'annadhanam'].map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setGalleryCat(cat)}
                        className={`min-h-[44px] inline-flex items-center px-3.5 py-1.5 rounded-pill text-label-md font-label border capitalize transition-colors ${
                          galleryCat === cat
                            ? 'bg-primary text-on-dark border-primary'
                            : 'bg-surface border-border text-ink hover:border-primary'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 animate-stagger">
                  {galleryItems.map((m) => (
                    <div key={m.id} className="rounded-md overflow-hidden border border-border bg-surface shadow-card">
                      <img
                        src={m.url}
                        alt={(lang === 'ta' && m.alt_ta) ? m.alt_ta : m.alt_en}
                        loading="lazy"
                        className={`w-full h-48 object-cover object-${m.crop_focus || 'center'}`}
                      />
                      <div className="p-4">
                        <div className="text-label-sm uppercase text-accent-text font-label">{m.category}</div>
                        <div className="font-title text-title-md text-ink mt-0.5">
                          {(lang === 'ta' && m.title_ta) ? m.title_ta : m.title_en}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FAQ — 2-column accordions */}
            <div className="flex flex-col gap-5">
              <div className="text-center max-w-2xl mx-auto">
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'அடிக்கடி கேட்கப்படும் கேள்விகள்' : 'Devotee Questions'}
                </p>
                <h2 className="font-display text-heading-md text-ink mt-1">
                  {lang === 'ta' ? 'அறிய வேண்டியவை' : 'Frequently Asked Questions'}
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {FAQS.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={idx} className="rounded-md border border-border bg-surface shadow-card overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                        aria-expanded={isOpen}
                        className="w-full flex items-center justify-between gap-3 p-4 text-left"
                      >
                        <span className="font-title text-title-md text-ink">{lang === 'ta' ? faq.q.ta : faq.q.en}</span>
                        <span aria-hidden="true" className={`material-symbols-outlined text-primary transition-transform ${isOpen ? 'rotate-180' : ''}`}>
                          expand_more
                        </span>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 text-body-sm text-muted border-t border-border pt-3">
                          {lang === 'ta' ? faq.a.ta : faq.a.en}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="w-full bg-primary text-on-dark py-10 border-t border-white/10">
          <div className={`${containerCls} flex flex-col md:flex-row items-start md:items-center justify-between gap-6`}>
            <div>
              <div className="font-display text-title-lg text-on-dark">
                {lang === 'ta' && temple?.name_local ? temple.name_local : (temple?.name || 'Sri Kapaleeshwarar Temple')}
              </div>
              <p className="text-body-sm text-on-dark-muted mt-1 max-w-md">
                {lang === 'ta'
                  ? 'பக்தர்களுக்கான ஆன்லைன் சேவை, திருவிழா மற்றும் தான தளம்.'
                  : 'Online seva booking, festival darshan and Annadhanam donations for devotees.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-label-md">
              <a href="#sevas" className="min-h-[44px] inline-flex items-center text-on-dark-muted hover:text-sacred-gold transition-colors">{lang === 'ta' ? 'சேவைகள்' : 'Sevas'}</a>
              <a href="#darshan-theatre" className="min-h-[44px] inline-flex items-center text-on-dark-muted hover:text-sacred-gold transition-colors">{lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan'}</a>
              <Link to="/mobile" className="min-h-[44px] inline-flex items-center text-on-dark-muted hover:text-sacred-gold transition-colors">{lang === 'ta' ? 'மொபைல் செயலி' : 'Devotee App'}</Link>
              <Link to="/admin/overview" className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-pill border border-white/25 text-on-dark hover:bg-white/10 transition-colors">
                {lang === 'ta' ? 'நிர்வாகம்' : 'Admin Portal'}
              </Link>
            </div>
          </div>
        </footer>
      </main>

      {/* Sign-in prompt before Booking / Donation */}
      {authPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Devotee Sign In"
          onClick={() => setAuthPrompt(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <form onClick={(e) => e.stopPropagation()} onSubmit={handlePromptLogin} className="bg-surface border border-border rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 shadow-popover flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-serif text-subheading-accent text-accent-text italic">
                  {lang === 'ta' ? 'தேவகோட்டை உள்நுழைவு' : 'Devotee Sign In'}
                </p>
                <h3 className="font-display text-heading-md text-ink mt-0.5">
                  {authPrompt.type === 'booking'
                    ? `Sign in to book ${authPrompt.service?.name || 'Seva'}`
                    : 'Sign in to complete your Donation'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAuthPrompt(null)}
                className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted hover:bg-canvas"
                aria-label="Close sign in prompt"
              >
                ✕
              </button>
            </div>
            <p className="text-body-sm text-muted">
              {lang === 'ta'
                ? 'பார்வையிட எந்த கட்டணமும் இல்லை. முன்பதிவு / நன்கொடைக்கு மட்டும் உள்நுழைவு தேவை.'
                : 'Browsing is always open. Sign in only to confirm your booking receipt or 80G donation receipt.'}
            </p>
            {authPrompt.type === 'booking' && authPrompt.service && (
              <div className="p-3 rounded-md bg-canvas border border-border flex items-center justify-between gap-3">
                <div>
                  <div className="font-title text-title-md text-ink">{authPrompt.service.name}</div>
                  <div className="text-label-sm text-muted">{authPrompt.service.category}</div>
                </div>
                <span className="tabular-nums text-title-md font-bold text-primary">{formatINR(authPrompt.service.price)}</span>
              </div>
            )}
            <input
              type="email"
              aria-label="Email address"
              spellCheck={false}
              placeholder="Email address *"
              value={promptLogin.email}
              onChange={(e) => setPromptLogin({ ...promptLogin, email: e.target.value })}
              className={inputCls}
              autoComplete="email"
              required
            />
            <input
              type="password"
              aria-label="Password"
              placeholder="Password *"
              value={promptLogin.password}
              onChange={(e) => setPromptLogin({ ...promptLogin, password: e.target.value })}
              className={inputCls}
              autoComplete="current-password"
              required
            />
            {promptError && (
              <div role="alert" className="p-2.5 rounded-sm bg-status-cancelled-bg text-status-cancelled border border-status-cancelled/30 text-body-sm">
                {promptError}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAuthPrompt(null)}
                className="px-4 py-2.5 rounded-pill border border-border text-ink font-label text-label-md hover:bg-canvas transition-colors"
              >
                {lang === 'ta' ? 'ரத்து' : 'Not now'}
              </button>
              <button
                type="submit"
                disabled={promptLoading}
                className="px-5 py-2.5 rounded-pill bg-primary text-on-dark font-label text-label-md hover:bg-primary-hover transition-colors disabled:opacity-60"
              >
                {promptLoading
                  ? 'Signing in…'
                  : authPrompt.type === 'booking'
                  ? 'Sign in & Continue Booking'
                  : 'Sign in & Continue Donation'}
              </button>
            </div>
            <p className="text-label-sm text-muted text-center">
              New devotee?{' '}
              <Link to="/mobile" className="text-primary font-label underline" onClick={() => setAuthPrompt(null)}>
                Open the Devotee App
              </Link>
            </p>
          </form>
        </div>
      )}

      {/* Festival Poster Share Modal */}
      {posterFestival && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={posterFestival.title}
          onClick={() => setPosterFestival(null)}
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="bg-surface border border-border rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto overscroll-contain shadow-popover animate-celebrate">
            <img src="/images/festival-deepam.png" alt={posterFestival.title} className="w-full h-44 object-cover" />
            <div className="p-6 text-center flex flex-col gap-3">
              <p className="font-serif text-subheading-accent text-accent-text italic">
                {temple?.name || 'Sri Kapaleeshwarar Temple'}
              </p>
              <h3 className="font-display text-heading-md text-ink">{posterFestival.title}</h3>
              <div className="tabular-nums text-label-md text-accent-text">
                {new Date(posterFestival.festival_date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              <p className="text-body-md text-muted">{posterFestival.description}</p>
              <div className="flex flex-wrap justify-center gap-2 pt-3 border-t border-border">
                <a
                  href={getWhatsAppPosterUrl(posterFestival)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 rounded-pill bg-status-confirmed text-white font-label text-label-md"
                >
                  Share to WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-pill border border-border text-ink font-label text-label-md hover:bg-canvas transition-colors"
                >
                  Print Poster
                </button>
                <button
                  type="button"
                  onClick={() => setPosterFestival(null)}
                  className="px-4 py-2 rounded-pill border border-border text-ink font-label text-label-md hover:bg-canvas transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Booking Modal */}
      {bookingService && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Book ${bookingService.name}`}
          onClick={() => setBookingService(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <form onClick={(e) => e.stopPropagation()} onSubmit={submitBooking} className="bg-surface border border-border rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 shadow-popover flex flex-col gap-3">
            <p className="font-serif text-subheading-accent text-accent-text italic">Seva Booking</p>
            <h3 className="font-display text-heading-md text-ink">Book {bookingService.name}</h3>
            <p className="text-body-md text-muted">Amount: <strong className="tabular-nums text-primary">{formatINR(bookingService.price)}</strong></p>
            <input type="text" aria-label="Devotee Name" placeholder="Devotee Name *" value={bookForm.devotee_name} onChange={(e) => setBookForm({ ...bookForm, devotee_name: e.target.value })} className={inputCls} required />
            <input type="tel" aria-label="WhatsApp Phone" placeholder="WhatsApp Phone *" value={bookForm.devotee_phone} onChange={(e) => setBookForm({ ...bookForm, devotee_phone: e.target.value })} className={inputCls} required />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" aria-label="Gotra" placeholder="Gotra" value={bookForm.gotra} onChange={(e) => setBookForm({ ...bookForm, gotra: e.target.value })} className={inputCls} />
              <input type="text" aria-label="Nakshatra" placeholder="Nakshatra" value={bookForm.nakshatra} onChange={(e) => setBookForm({ ...bookForm, nakshatra: e.target.value })} className={inputCls} />
            </div>
            <input type="date" aria-label="Booking date" value={bookForm.booking_date} onChange={(e) => setBookForm({ ...bookForm, booking_date: e.target.value })} className={inputCls} required />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setBookingService(null)} className="px-4 py-2.5 rounded-pill border border-border text-ink font-label text-label-md hover:bg-canvas transition-colors">Cancel</button>
              <button type="submit" className="px-5 py-2.5 rounded-pill bg-accent-cta text-on-dark font-label text-label-md hover:bg-primary-hover transition-colors">Confirm Booking</button>
            </div>
          </form>
        </div>
      )}

      {/* Public Temple Self-Registration Modal */}
      {showRegModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Register Your Temple on TempleOS"
          onClick={() => setShowRegModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await api.post('/public/temple-registration', regForm);
                setShowRegModal(false);
                setRegForm({ name: '', deity: '', city: '', state: '', phone: '', email: '' });
                setBannerMsg(res.message || 'Temple registration submitted!');
              } catch (err) {
                setBannerMsg(err.message);
              }
            }}
            className="bg-surface border border-border rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 shadow-popover flex flex-col gap-3"
          >
            <p className="font-serif text-subheading-accent text-accent-text italic">TempleOS Onboarding</p>
            <h3 className="font-display text-heading-md text-ink">Register Your Temple on TempleOS</h3>
            <input type="text" aria-label="Temple Name" placeholder="Temple Name *" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} className={inputCls} required />
            <input type="text" aria-label="Presiding Deity" placeholder="Presiding Deity" value={regForm.deity} onChange={(e) => setRegForm({ ...regForm, deity: e.target.value })} className={inputCls} />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" aria-label="City" placeholder="City *" value={regForm.city} onChange={(e) => setRegForm({ ...regForm, city: e.target.value })} className={inputCls} required />
              <input type="text" aria-label="State" placeholder="State *" value={regForm.state} onChange={(e) => setRegForm({ ...regForm, state: e.target.value })} className={inputCls} required />
            </div>
            <input type="tel" aria-label="Contact Phone" placeholder="Contact Phone" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className={inputCls} />
            <input type="email" aria-label="Official Email" spellCheck={false} placeholder="Official Email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setShowRegModal(false)} className="px-4 py-2.5 rounded-pill border border-border text-ink font-label text-label-md hover:bg-canvas transition-colors">Cancel</button>
              <button type="submit" className="px-5 py-2.5 rounded-pill bg-primary text-on-dark font-label text-label-md hover:bg-primary-hover transition-colors">Submit Registration</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
