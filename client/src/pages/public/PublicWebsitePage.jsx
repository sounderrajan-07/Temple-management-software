import React, { useEffect, useState, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatINR } from '../../api';
import { PanchangamCard } from '../../components/ui';
import { useI18n } from '../../context/I18nContext';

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

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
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
    const res = await api.post('/bookings', {
      ...bookForm,
      temple_id: temple?.id || 1,
      service_id: bookingService.id,
      service_name: bookingService.name,
      amount: bookingService.price,
      payment_mode: 'UPI',
    });
    setBookingService(null);
    setBannerMsg(`Booking Confirmed (${res.booking.booking_code})! WhatsApp confirmation logged.`);
  }

  async function submitDonation(e) {
    e.preventDefault();
    const res = await api.post('/donations', { ...donationForm, temple_id: temple?.id || 1, amount: Number(donationForm.amount), payment_method: 'UPI', is_80g: true });
    setDonationForm({ donor_name: '', donor_phone: '', cause: 'Daily Annadhanam', amount: 1100 });
    setBannerMsg(`Thank you! 80G Receipt ${res.donation.receipt_no} generated.`);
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
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 max-w-md text-center">
          <h1 className="font-display text-headline-md text-on-surface">{temple.name}</h1>
          <p className="text-body-md text-on-surface-variant mt-2">{temple.maintenance_note}</p>
        </div>
      </div>
    );
  }

  if (temple && Array.isArray(temple.enabled_modules) && !temple.enabled_modules.includes('website')) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 max-w-md text-center">
          <h1 className="font-display text-headline-md text-on-surface">{temple.name}</h1>
          <p className="text-body-md text-on-surface-variant mt-2">
            Public Website module is currently disabled for this temple.
          </p>
        </div>
      </div>
    );
  }

  const primaryColor = (festTheme?.published && festTheme?.accent) || temple?.branding?.primary_color || '#E8751A';
  const heroMedia = media.find((m) => m.is_hero) || media[0];
  const heroUrl = heroMedia?.url || '/images/temple-hero.png';
  const heroAlt = (lang === 'ta' && heroMedia?.alt_ta) ? heroMedia.alt_ta : (heroMedia?.alt_en || temple?.name || 'Temple');
  const galleryItems = media.filter((m) => m.is_gallery && (galleryCat === 'all' || m.category === galleryCat));
  const crowd = getCrowdLevel(darshan?.queue_wait_mins);
  const aartiCountdown = computeAartiCountdown(darshan?.next_aarti_time, nowMs);
  const mapQuery = encodeURIComponent(`${temple?.name || 'Sri Kapaleeshwarar Temple'}, ${temple?.address || ''}, ${temple?.city || 'Chennai'}, ${temple?.state || 'Tamil Nadu'}`);

  return (
    <div className="min-h-screen bg-surface text-on-surface" style={{ '--temple-primary': primaryColor }}>
      {/* Top Navbar */}
      <header className="bg-surface-container-lowest border-b border-outline-variant sticky top-0 z-30">
<<<<<<< HEAD
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img src={temple?.branding?.logo_url || '/images/asset_1.png'} alt={temple?.name || 'Temple'} className="w-10 h-10 rounded-full object-cover border border-outline-variant shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-title-lg truncate">{temple?.name || 'Sri Kapaleeshwarar Temple'}</div>
              <div className="text-label-sm text-on-surface-variant truncate">
                {temple ? `${temple.city}, ${temple.state}` : 'Mylapore, Chennai'} • Official Portal • {(temple?.branding?.language || 'en').toUpperCase()}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link to="/mobile" className="px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md hover:bg-surface-container-low">
              Mobile App
=======
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img src={temple?.branding?.logo_url || '/images/temple-hero.png'} alt={temple?.name || 'Temple'} className="w-10 h-10 rounded-full object-cover border border-outline-variant shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-title-lg truncate">
                {lang === 'ta' && temple?.name_local ? temple.name_local : (temple?.name || 'Sri Kapaleeshwarar Temple')}
              </div>
              <div className="text-label-sm text-on-surface-variant truncate">
                {temple ? `${temple.city}, ${temple.state}` : 'Mylapore, Chennai'} • {lang === 'ta' ? 'அதிகாரப்பூர்வ தளம்' : 'Official Portal'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="px-2.5 py-1.5 rounded-DEFAULT border border-outline text-label-sm font-label hover:bg-surface-container-low"
            >
              {lang === 'en' ? 'தமிழ்' : 'EN'}
            </button>
            <Link to="/mobile" className="hidden sm:inline-flex px-3 py-1.5 rounded-DEFAULT border border-outline text-label-md hover:bg-surface-container-low">
              {lang === 'ta' ? 'மொபைல் செயலி' : 'Mobile App'}
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
            </Link>
            {platformCfg?.new_registrations_open && (
              <button
                onClick={() => setShowRegModal(true)}
                className="hidden md:inline-flex px-3 py-1.5 rounded-DEFAULT border border-primary text-primary-text text-label-md hover:bg-primary-container/40"
              >
                {lang === 'ta' ? 'கோவில் பதிவு' : 'Register Temple'}
              </button>
            )}
            <Link
              to="/admin/overview"
              style={{ backgroundColor: primaryColor, color: '#FFFFFF' }}
              className="px-3.5 py-1.5 rounded-DEFAULT font-label text-label-md"
            >
              {lang === 'ta' ? 'நிர்வாகம்' : 'Admin Portal'}
            </Link>
          </div>
        </div>
      </header>

      {/* Active Festival Theme Banner */}
      {festTheme?.published && (festTheme.banner_en || festTheme.banner_ta) && (
        <div className="py-2 px-4 text-center text-white text-label-md font-label" style={{ backgroundColor: festTheme.primary || '#7A1F2B' }}>
          ✨ {lang === 'ta' && festTheme.banner_ta ? festTheme.banner_ta : festTheme.banner_en}
        </div>
      )}

      {/* Live Darshan Banner */}
      {darshan && (
<<<<<<< HEAD
        <div className="bg-secondary text-on-secondary py-2.5 px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20">
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-label-md">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-green-400 animate-pulse" />
=======
        <div className="bg-secondary text-on-secondary py-2.5 px-4">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-label-md">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-green-400 live-pulse-ring" />
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
              <span>LIVE: {darshan.darshan_status}</span>
              <span className="opacity-85">• {lang === 'ta' ? 'காத்திருப்பு' : 'Queue Wait'}: ~{darshan.queue_wait_mins} mins</span>
              {darshan.updated_at && (
                <span className="opacity-80 text-label-sm font-mono">
                  (Updated {new Date(darshan.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})
                </span>
              )}
              {truthMeta?.demo_mode_enabled && (
                <span className="px-2 py-0.5 rounded bg-black/20 text-label-sm">Seed / Demo</span>
              )}
            </div>
            <div className="font-mono text-label-sm sm:text-label-md">
              {lang === 'ta' ? 'அடுத்த ஆரத்தி' : 'Next Aarti'}: <strong>{darshan.next_aarti_name}</strong> ({darshan.next_aarti_time} • {aartiCountdown})
            </div>
          </div>
        </div>
      )}

      {bannerMsg && (
<<<<<<< HEAD
        <div className="w-full mt-4 px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20">
=======
        <div className="max-w-6xl mx-auto mt-4 px-4 animate-celebrate">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
          <div className="p-3.5 rounded-md bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/30 flex justify-between">
            <span>{bannerMsg}</span>
            <button onClick={() => setBannerMsg('')} className="font-bold">✕</button>
          </div>
        </div>
      )}

<<<<<<< HEAD
      <main className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 py-6 sm:py-8 lg:py-10 flex flex-col gap-10 lg:gap-12">
        {/* Hero */}
        <section className="rounded-lg overflow-hidden bg-surface-container-lowest border border-outline-variant shadow-sm grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-7 xl:col-span-7 p-6 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-center gap-4">
=======
      <main className="max-w-6xl mx-auto px-4 py-8 flex flex-col gap-12 animate-page-enter">
        {/* Photo / Video Hero */}
        <section className="rounded-lg overflow-hidden bg-surface-container-lowest border border-outline-variant shadow-sm grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center gap-4">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
            <span className="inline-block w-fit px-3 py-1 rounded-full bg-primary-container text-on-primary-container text-label-sm">
              {lang === 'ta' ? 'அதிகாரப்பூர்வ தேவஸ்தான தளம்' : 'Official Devasthanam Portal'}
            </span>
<<<<<<< HEAD
            <h1 className="font-display text-headline-lg sm:text-display-md 2xl:text-display-lg text-on-surface">
              {temple?.name || 'Sacred Heritage, Daily Sevas & Live Darshan'}
=======
            <h1 className="font-display text-display-md text-on-surface">
              {lang === 'ta' && temple?.name_local ? temple.name_local : (temple?.name || 'Sacred Heritage, Daily Sevas & Live Darshan')}
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
            </h1>
            <p className="text-body-lg text-on-surface-variant max-w-3xl">
              {temple
                ? `${temple.deity} • ${lang === 'ta' ? 'நேரம்' : 'Timings'}: ${temple.timings || '06:00 AM - 09:00 PM'}${temple.phone ? ` • ${temple.phone}` : ''}`
                : 'Book Rudra Abhishekam, Navagraha Archana, or sponsor Daily Annadhanam online with instant Sankalpa confirmation.'}
            </p>
            {darshan?.advisory_note && (
<<<<<<< HEAD
              <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md max-w-3xl">
                <strong>Temple Advisory:</strong> {darshan.advisory_note}
=======
              <div className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md">
                <strong>{lang === 'ta' ? 'கோவில் அறிவிப்பு' : 'Temple Advisory'}:</strong> {darshan.advisory_note}
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
              </div>
            )}
            <div className="flex flex-wrap gap-3 pt-1">
              <a href="#sevas" className="px-4 py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md">
                {lang === 'ta' ? 'சேவை முன்பதிவு' : 'Discover & Book Sevas'}
              </a>
              <a href="#darshan-theatre" className="px-4 py-2.5 rounded-DEFAULT border border-outline bg-surface-container-low font-label text-label-md">
                {lang === 'ta' ? 'நேரடி தரிசனம்' : 'Live Darshan Theatre'}
              </a>
            </div>
          </div>
<<<<<<< HEAD
          <div className="md:col-span-5 xl:col-span-5 min-h-[240px] lg:min-h-[340px] xl:min-h-[400px]">
            <img src="/images/asset_1.png" alt="Sri Kapaleeshwarar" className="w-full h-full object-cover" />
=======
          <div className="md:col-span-5 min-h-[260px] bg-black/5">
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
                className={`w-full h-full object-cover object-${heroMedia?.crop_focus || 'center'}`}
              />
            )}
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
          </div>
        </section>

        {/* Panchangam Strip */}
        {panchangam && <PanchangamCard panchangam={panchangam} />}

        {/* Live Darshan Theatre (Stream + Crowd Meter + Next Aarti Countdown) */}
        {darshan && (
          <section id="darshan-theatre" className="rounded-lg border border-outline-variant bg-surface-container-lowest shadow-card overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-7 bg-charcoal text-white relative min-h-[240px] flex items-center justify-center">
              {details.live_stream_url ? (
                <iframe
                  src={details.live_stream_url}
                  title="Live Darshan Stream"
                  className="w-full h-full min-h-[260px]"
                  allowFullScreen
                />
              ) : (
                <>
                  <img
                    src={media.find((m) => m.category === 'deity')?.url || '/images/deity-sanctum.png'}
                    alt="Sanctum Live Status"
                    className="w-full h-full max-h-[300px] object-cover opacity-80"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent p-5 flex flex-col justify-between">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full bg-error text-white text-label-sm font-semibold flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                        {lang === 'ta' ? 'நேரடி சன்னதி நிலை' : 'LIVE SANCTUM STATUS'}
                      </span>
                    </div>
                    <div>
                      <div className="font-display text-headline-md text-white">{darshan.darshan_status}</div>
                      <div className="text-label-md text-white/85 mt-1">{darshan.prasad_status}</div>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-headline-md text-on-surface">
                    {lang === 'ta' ? 'நேரடி தரிசன அரங்கம்' : 'Live Darshan Theatre'}
                  </h2>
                  {darshan.updated_at && (
                    <span className="text-label-sm font-mono text-on-surface-variant">
                      {new Date(darshan.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
                <div className="mt-4 p-3.5 rounded-md bg-surface-container-low border border-outline-variant">
                  <div className="flex justify-between text-label-md mb-1.5">
                    <span>{lang === 'ta' ? 'கூட்ட அளவு' : 'Crowd Meter'}</span>
                    <span className="font-semibold">{lang === 'ta' ? crowd.ta : crowd.en}</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-500 ${crowd.bar}`} style={{ width: `${crowd.pct}%` }} />
                  </div>
                  <div className="text-label-sm text-on-surface-variant mt-1.5">
                    {lang === 'ta' ? 'தற்போதைய வரிசை நேரம்' : 'Current Queue Wait'}: <strong>~{darshan.queue_wait_mins} mins</strong>
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-md bg-primary-container/50 border border-primary/25 flex items-center justify-between">
                <div>
                  <div className="text-label-sm text-primary-text font-semibold uppercase">
                    {lang === 'ta' ? 'அடுத்த ஆரத்தி' : 'Next Aarti Countdown'}
                  </div>
                  <div className="font-title text-title-md text-on-surface">{darshan.next_aarti_name}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-title-lg font-bold text-primary">{aartiCountdown}</div>
                  <div className="text-label-sm text-on-surface-variant">{darshan.next_aarti_time}</div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Festival Theme + Countdown + Poster Share */}
        {nextFestival && (
          <section className="rounded-lg overflow-hidden border border-tertiary/40 bg-gradient-to-r from-primary to-primary/90 text-on-primary shadow-md grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-4 min-h-[200px]">
              <img src="/images/festival-deepam.png" alt={nextFestival.title} className="w-full h-full object-cover" />
            </div>
            <div className="md:col-span-8 p-6 flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-label-sm font-label">
                    {lang === 'ta' ? 'வரவிருக்கும் திருவிழா' : 'Upcoming Mahotsavam'}
                  </span>
                  <h2 className="font-display text-headline-lg mt-1.5">{nextFestival.title}</h2>
                  <p className="text-body-md opacity-90 mt-1">{nextFestival.description}</p>
                </div>
                {festivalCountdown && (
                  <div className="flex gap-2 text-center">
                    {[
                      { v: festivalCountdown.days, l: lang === 'ta' ? 'நாள்' : 'Days' },
                      { v: festivalCountdown.hrs, l: lang === 'ta' ? 'மணி' : 'Hrs' },
                      { v: festivalCountdown.mins, l: lang === 'ta' ? 'நிமி' : 'Min' },
                    ].map((c) => (
                      <div key={c.l} className="px-3 py-2 rounded-DEFAULT bg-black/25 min-w-[54px]">
                        <div className="font-mono text-title-lg font-bold">{c.v}</div>
                        <div className="text-[10px] uppercase opacity-80">{c.l}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/20">
                <div className="text-label-md">
                  {new Date(nextFestival.festival_date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPosterFestival(nextFestival)}
                    className="px-3.5 py-2 rounded-DEFAULT bg-white text-primary font-label text-label-md"
                  >
                    {lang === 'ta' ? 'போஸ்டர் பகிர்' : 'Preview & Share Poster'}
                  </button>
                  <a
                    href={getWhatsAppPosterUrl(nextFestival)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 rounded-DEFAULT bg-secondary text-on-secondary font-label text-label-md"
                  >
                    {lang === 'ta' ? 'WhatsApp பகிர்வு' : 'Share on WhatsApp'}
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Announcements */}
        {announcements.length > 0 && (
          <section className="flex flex-col gap-3">
<<<<<<< HEAD
            <h2 className="font-display text-headline-md">Temple Announcements</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 3xl:grid-cols-4 gap-4 lg:gap-5">
=======
            <h2 className="font-display text-headline-md">{lang === 'ta' ? 'கோவில் அறிவிப்புகள்' : 'Temple Announcements'}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
              {announcements.slice(0, 4).map((a) => (
                <div key={a.id} className="p-4 lg:p-5 rounded-md bg-tertiary-container/40 border border-tertiary/30">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">{a.priority} • {a.language}</div>
                  <div className="font-title text-title-md mt-1">{a.title}</div>
                  <p className="text-body-md text-on-surface-variant mt-1">{a.body}</p>
                </div>
              ))}
            </div>
          </section>
        )}

<<<<<<< HEAD
        {/* Featured Poojas & Sevas */}
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-headline-lg">Featured Poojas &amp; Sevas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 3xl:grid-cols-5 gap-5">
            {services.map((s) => (
              <div key={s.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between gap-4">
=======
        {/* Seva Discovery by Need + Auspicious-Day Suggestions */}
        <section id="sevas" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-headline-lg">
                {lang === 'ta' ? 'தேவைக்கேற்ப சேவைகள்' : 'Discover Poojas & Sevas by Need'}
              </h2>
              {auspiciousSuggestion && (
                <p className="text-body-md text-primary-text font-medium mt-0.5">
                  ✨ {lang === 'ta' ? auspiciousSuggestion.ta : auspiciousSuggestion.en}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {NEED_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setNeedFilter(f.id)}
                className={`px-3.5 py-1.5 rounded-full border text-label-md font-label transition ${
                  needFilter === f.id
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-lowest border-outline-variant hover:border-primary'
                }`}
              >
                {lang === 'ta' ? f.ta : f.en}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 animate-stagger">
            {filteredServices.map((s) => (
              <div key={s.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between gap-4 hover:shadow-card-hover transition">
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
                <div>
                  <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-label-sm">{s.category}</span>
                  <h3 className="font-display text-title-lg mt-2">{s.name}</h3>
                  <p className="text-body-md text-on-surface-variant mt-1">{s.description}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-outline-variant">
                  <span className="font-mono text-title-md text-primary-text">{formatINR(s.price)}</span>
                  <button
                    onClick={() => setBookingService(s)}
                    className="px-3.5 py-1.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md"
                  >
                    {lang === 'ta' ? 'முன்பதிவு' : 'Book Seva'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Daily Timings Timeline + Priest Profiles */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-card">
            <h2 className="font-display text-headline-md mb-4">
              {lang === 'ta' ? 'தினசரி பூஜை நேரங்கள்' : 'Daily Temple Timings Timeline'}
            </h2>
            <div className="flex flex-col gap-3">
              {DAILY_TIMELINE.map((slot) => (
                <div key={slot.time} className="flex items-center gap-3 p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant">
                  <span className="w-9 h-9 rounded-DEFAULT bg-primary-container text-primary flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[18px]">{slot.icon}</span>
                  </span>
                  <div className="font-mono text-label-md font-semibold text-primary-text w-24 shrink-0">{slot.time}</div>
                  <div className="text-body-md font-medium">{lang === 'ta' ? slot.ta : slot.en}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-card">
              <h2 className="font-display text-headline-md mb-3">
                {lang === 'ta' ? 'அர்ச்சகர்கள்' : 'Temple Priests (Archakas)'}
              </h2>
              {details.priests.length === 0 ? (
                <p className="text-body-md text-on-surface-variant">Sanctum priest roster maintained by Temple Office.</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {details.priests.map((p) => (
                    <div key={p.id} className="p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex items-center justify-between">
                      <div>
                        <div className="font-title text-title-md">{p.full_name}</div>
                        <div className="text-label-sm text-on-surface-variant">Agama &amp; Veda Sankalpa</div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container text-label-sm uppercase">
                        {p.preferred_language || 'ta'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-card flex flex-col gap-3">
              <h2 className="font-display text-headline-md">
                {lang === 'ta' ? 'வழித்தடம் & முகவரி' : 'Location & Directions'}
              </h2>
              <p className="text-body-md text-on-surface-variant">
                {temple?.address || '12 North Mada Street, Mylapore'}, {temple?.city || 'Chennai'}, {temple?.state || 'Tamil Nadu'} {temple?.pincode || '600004'}
              </p>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                target="_blank"
                rel="noreferrer"
                className="w-fit px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px]">directions</span>
                <span>{lang === 'ta' ? 'Google Maps-ல் திறக்கவும்' : 'Open in Google Maps'}</span>
              </a>
            </div>
          </div>
        </section>

        {/* Sacred Media Gallery */}
        {media.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-headline-md">
                {lang === 'ta' ? 'திருக்கோவில் காட்சிகள்' : 'Sacred Temple Gallery'}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {['all', 'temple', 'deity', 'festival', 'annadhanam'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setGalleryCat(cat)}
                    className={`px-3 py-1 rounded-full text-label-sm border capitalize ${
                      galleryCat === cat ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest border-outline-variant'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 animate-stagger">
              {galleryItems.map((m) => (
                <div key={m.id} className="rounded-md overflow-hidden border border-outline-variant bg-surface-container-lowest shadow-card">
                  <img
                    src={m.url}
                    alt={(lang === 'ta' && m.alt_ta) ? m.alt_ta : m.alt_en}
                    className={`w-full h-40 object-cover object-${m.crop_focus || 'center'}`}
                  />
                  <div className="p-3">
                    <div className="text-label-sm uppercase text-primary-text font-semibold">{m.category}</div>
                    <div className="font-title text-title-md mt-0.5">
                      {(lang === 'ta' && m.title_ta) ? m.title_ta : m.title_en}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Annadhanam Donation + Contact & Seva Enquiry */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 xl:gap-8">
          <form onSubmit={submitDonation} className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-3">
            <h2 className="font-display text-headline-md">
              {lang === 'ta' ? 'அன்னதானம் & திருப்பணி நன்கொடை' : 'Support Daily Annadhanam & Heritage Upkeep'}
            </h2>
            <p className="text-body-md text-on-surface-variant">Receive instant 80G tax-exempt receipt.</p>
            <input
              type="text"
              placeholder="Your Full Name *"
              value={donationForm.donor_name}
              onChange={(e) => setDonationForm({ ...donationForm, donor_name: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="text"
              placeholder="Phone (+91...)"
              value={donationForm.donor_phone}
              onChange={(e) => setDonationForm({ ...donationForm, donor_phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <select
              value={donationForm.cause}
              onChange={(e) => setDonationForm({ ...donationForm, cause: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            >
              <option>Daily Annadhanam</option>
              <option>Goshala &amp; Cow Care</option>
              <option>Gopuram Heritage Restoration</option>
            </select>
            <input
              type="number"
              min="101"
              value={donationForm.amount}
              onChange={(e) => setDonationForm({ ...donationForm, amount: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline font-mono"
              required
            />
            <button type="submit" className="py-2.5 rounded-DEFAULT bg-secondary text-on-secondary font-label text-label-lg">
              Donate {formatINR(donationForm.amount)} (80G)
            </button>
          </form>

          <form onSubmit={submitEnquiry} className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-3">
            <h2 className="font-display text-headline-md">
              {lang === 'ta' ? 'சேவை & சங்கல்ப விசாரணை' : 'Ask the Priest / Seva Enquiry'}
            </h2>
            <p className="text-body-md text-on-surface-variant">Direct two-way helpdesk connected to the Temple Office.</p>
            <input
              type="text"
              placeholder="Your Name *"
              value={enquiry.devotee_name}
              onChange={(e) => setEnquiry({ ...enquiry, devotee_name: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="text"
              placeholder="Phone (+91...)"
              value={enquiry.devotee_phone}
              onChange={(e) => setEnquiry({ ...enquiry, devotee_phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <input
              type="text"
              placeholder="Subject *"
              value={enquiry.subject}
              onChange={(e) => setEnquiry({ ...enquiry, subject: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <textarea
              rows={2}
              placeholder="Your message or Sankalpa question... *"
              value={enquiry.message}
              onChange={(e) => setEnquiry({ ...enquiry, message: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <button type="submit" className="py-2.5 rounded-DEFAULT bg-primary text-on-primary font-label text-label-lg">
              Send Enquiry
            </button>
          </form>
        </section>
<<<<<<< HEAD

        {/* Upcoming Festivals */}
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-headline-md">Upcoming Festivals</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 lg:gap-5">
            {festivals.map((f) => (
              <div key={f.id} className="p-4 rounded-md bg-surface-container-lowest border border-outline-variant">
                <div className="font-mono text-label-sm text-primary-text">
                  {new Date(f.festival_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                </div>
                <div className="font-title text-title-md mt-1">{f.title}</div>
                <p className="text-body-md text-on-surface-variant mt-1">{f.description}</p>
              </div>
            ))}
          </div>
        </section>
=======
>>>>>>> 86956507ab58bc052d0386c73a498a4985fdd0eb
      </main>

      {/* Festival Poster Share Modal */}
      {posterFestival && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest border-2 border-tertiary rounded-lg max-w-md w-full overflow-hidden shadow-2xl animate-celebrate">
            <img src="/images/festival-deepam.png" alt={posterFestival.title} className="w-full h-44 object-cover" />
            <div className="p-6 text-center flex flex-col gap-3">
              <div className="text-label-sm uppercase tracking-wider text-primary-text font-semibold">
                {temple?.name || 'Sri Kapaleeshwarar Temple'}
              </div>
              <h3 className="font-display text-headline-md text-on-surface">{posterFestival.title}</h3>
              <div className="font-mono text-label-md text-secondary">
                {new Date(posterFestival.festival_date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              <p className="text-body-md text-on-surface-variant">{posterFestival.description}</p>
              <div className="flex flex-wrap justify-center gap-2 pt-3 border-t border-outline-variant">
                <a
                  href={getWhatsAppPosterUrl(posterFestival)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 rounded-DEFAULT bg-status-confirmed text-white font-label text-label-md"
                >
                  Share to WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-DEFAULT border border-outline font-label text-label-md"
                >
                  Print Poster
                </button>
                <button
                  type="button"
                  onClick={() => setPosterFestival(null)}
                  className="px-4 py-2 rounded-DEFAULT border border-outline font-label text-label-md"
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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={submitBooking} className="bg-surface-container-lowest border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl flex flex-col gap-3">
            <h3 className="font-display text-headline-md">Book {bookingService.name}</h3>
            <p className="text-body-md text-on-surface-variant">Amount: {formatINR(bookingService.price)}</p>
            <input type="text" placeholder="Devotee Name *" value={bookForm.devotee_name} onChange={(e) => setBookForm({ ...bookForm, devotee_name: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            <input type="text" placeholder="WhatsApp Phone *" value={bookForm.devotee_phone} onChange={(e) => setBookForm({ ...bookForm, devotee_phone: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="Gotra" value={bookForm.gotra} onChange={(e) => setBookForm({ ...bookForm, gotra: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
              <input type="text" placeholder="Nakshatra" value={bookForm.nakshatra} onChange={(e) => setBookForm({ ...bookForm, nakshatra: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            </div>
            <input type="date" value={bookForm.booking_date} onChange={(e) => setBookForm({ ...bookForm, booking_date: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setBookingService(null)} className="px-4 py-2 rounded-DEFAULT border border-outline">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">Confirm Booking</button>
            </div>
          </form>
        </div>
      )}

      {/* Public Temple Self-Registration Modal */}
      {showRegModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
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
            className="bg-surface-container-lowest border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl flex flex-col gap-3"
          >
            <h3 className="font-display text-headline-md">Register Your Temple on TempleOS</h3>
            <input type="text" placeholder="Temple Name *" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            <input type="text" placeholder="Presiding Deity" value={regForm.deity} onChange={(e) => setRegForm({ ...regForm, deity: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="City *" value={regForm.city} onChange={(e) => setRegForm({ ...regForm, city: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
              <input type="text" placeholder="State *" value={regForm.state} onChange={(e) => setRegForm({ ...regForm, state: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            </div>
            <input type="text" placeholder="Contact Phone" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <input type="email" placeholder="Official Email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setShowRegModal(false)} className="px-4 py-2 rounded-DEFAULT border border-outline">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">Submit Registration</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
