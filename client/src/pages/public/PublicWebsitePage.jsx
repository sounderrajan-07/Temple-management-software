import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatINR } from '../../api';

export default function PublicWebsitePage() {
  const { slug } = useParams();
  const [temple, setTemple] = useState(null);
  const [services, setServices] = useState([]);
  const [festivals, setFestivals] = useState([]);
  const [darshan, setDarshan] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [bookingService, setBookingService] = useState(null);
  const [bookForm, setBookForm] = useState({ devotee_name: '', devotee_phone: '', gotra: '', nakshatra: '', booking_date: new Date().toISOString().slice(0, 10), time_slot: '06:30 AM' });
  const [enquiry, setEnquiry] = useState({ devotee_name: '', devotee_phone: '', category: 'Seva Enquiry', subject: '', message: '' });
  const [donationForm, setDonationForm] = useState({ donor_name: '', donor_phone: '', cause: 'Daily Annadhanam', amount: 1100 });
  const [platformCfg, setPlatformCfg] = useState(null);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regForm, setRegForm] = useState({ name: '', deity: '', city: '', state: '', phone: '', email: '' });
  const [bannerMsg, setBannerMsg] = useState('');

  useEffect(() => {
    api.get('/public/platform-config').then(setPlatformCfg).catch(() => {});
    const targetSlug = slug || 'kapaleeshwarar';
    api.get(`/temples/by-slug/${encodeURIComponent(targetSlug)}`)
      .then((t) => {
        setTemple(t);
        const tid = t.id;
        api.get(`/services?templeId=${tid}`).then((rows) => setServices(rows.filter((r) => r.is_active)));
        api.get(`/festivals?templeId=${tid}`).then(setFestivals);
        api.get(`/communications/darshan?templeId=${tid}`).then(setDarshan);
        api.get(`/communications/announcements?templeId=${tid}`).then(setAnnouncements);
      })
      .catch(() => {});
  }, [slug]);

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

  const primaryColor = temple?.branding?.primary_color || '#E8751A';

  return (
    <div className="min-h-screen bg-surface text-on-surface" style={{ '--temple-primary': primaryColor }}>
      {/* Top Navbar */}
      <header className="bg-surface-container-lowest border-b border-outline-variant sticky top-0 z-30">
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
            </Link>
            {platformCfg?.new_registrations_open && (
              <button
                onClick={() => setShowRegModal(true)}
                className="px-3 py-1.5 rounded-DEFAULT border border-primary text-primary-text text-label-md hover:bg-primary-container/40"
              >
                Register Temple
              </button>
            )}
            <Link
              to="/admin/overview"
              style={{ backgroundColor: primaryColor, color: '#FFFFFF' }}
              className="px-3.5 py-1.5 rounded-DEFAULT font-label text-label-md"
            >
              Admin Portal
            </Link>
          </div>
        </div>
      </header>

      {/* Live Darshan Banner */}
      {darshan && (
        <div className="bg-secondary text-on-secondary py-2.5 px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20">
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-label-md">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-green-400 animate-pulse" />
              <span>LIVE: {darshan.darshan_status}</span>
              <span className="opacity-80">• Queue Wait: ~{darshan.queue_wait_mins} mins</span>
            </div>
            <div>
              Next Aarti: <strong>{darshan.next_aarti_name}</strong> ({darshan.next_aarti_time}) • {darshan.prasad_status}
            </div>
          </div>
        </div>
      )}

      {bannerMsg && (
        <div className="w-full mt-4 px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20">
          <div className="p-3.5 rounded-md bg-status-confirmed-bg text-status-confirmed border border-status-confirmed/30 flex justify-between">
            <span>{bannerMsg}</span>
            <button onClick={() => setBannerMsg('')} className="font-bold">✕</button>
          </div>
        </div>
      )}

      <main className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 2xl:px-20 py-6 sm:py-8 lg:py-10 flex flex-col gap-10 lg:gap-12">
        {/* Hero */}
        <section className="rounded-lg overflow-hidden bg-surface-container-lowest border border-outline-variant shadow-sm grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-7 xl:col-span-7 p-6 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-center gap-4">
            <span className="inline-block w-fit px-3 py-1 rounded-full bg-primary-container text-on-primary-container text-label-sm">
              Official Devasthanam Portal
            </span>
            <h1 className="font-display text-headline-lg sm:text-display-md 2xl:text-display-lg text-on-surface">
              {temple?.name || 'Sacred Heritage, Daily Sevas & Live Darshan'}
            </h1>
            <p className="text-body-lg text-on-surface-variant max-w-3xl">
              {temple
                ? `${temple.deity} • Timings: ${temple.timings || '06:00 AM - 09:00 PM'}${temple.phone ? ` • ${temple.phone}` : ''}`
                : 'Book Rudra Abhishekam, Navagraha Archana, or sponsor Daily Annadhanam online with instant Sankalpa confirmation.'}
            </p>
            {darshan?.advisory_note && (
              <div className="p-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant text-body-md max-w-3xl">
                <strong>Temple Advisory:</strong> {darshan.advisory_note}
              </div>
            )}
          </div>
          <div className="md:col-span-5 xl:col-span-5 min-h-[240px] lg:min-h-[340px] xl:min-h-[400px]">
            <img src="/images/asset_1.png" alt="Sri Kapaleeshwarar" className="w-full h-full object-cover" />
          </div>
        </section>

        {/* Announcements */}
        {announcements.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-headline-md">Temple Announcements</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 3xl:grid-cols-4 gap-4 lg:gap-5">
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

        {/* Featured Poojas & Sevas */}
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-headline-lg">Featured Poojas &amp; Sevas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 3xl:grid-cols-5 gap-5">
            {services.map((s) => (
              <div key={s.id} className="bg-surface-container-lowest border border-outline-variant rounded-md p-5 shadow-sm flex flex-col justify-between gap-4">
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
                    Book Seva
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Annadhanam Donation + Contact & Seva Enquiry */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 xl:gap-8">
          <form onSubmit={submitDonation} className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-3">
            <h2 className="font-display text-headline-md">Support Daily Annadhanam &amp; Heritage Upkeep</h2>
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
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <button type="submit" className="py-2.5 rounded-DEFAULT bg-secondary text-on-secondary font-label text-label-lg">
              Donate Now
            </button>
          </form>

          <form onSubmit={submitEnquiry} className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-3">
            <h2 className="font-display text-headline-md">Contact &amp; Seva Enquiry</h2>
            <p className="text-body-md text-on-surface-variant">Direct message to Temple Priests &amp; Admin Desk.</p>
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
              placeholder="Phone / WhatsApp"
              value={enquiry.devotee_phone}
              onChange={(e) => setEnquiry({ ...enquiry, devotee_phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
            />
            <input
              type="text"
              placeholder="Subject (e.g. Marriage Pooja / Sankalpa) *"
              value={enquiry.subject}
              onChange={(e) => setEnquiry({ ...enquiry, subject: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <textarea
              rows={3}
              placeholder="Your message *"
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
      </main>

      {/* Online Seva Booking Modal */}
      {bookingService && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={submitBooking} className="bg-surface-container-lowest rounded-md p-6 max-w-md w-full flex flex-col gap-3">
            <h3 className="font-display text-headline-md">Book {bookingService.name}</h3>
            <div className="text-label-md text-primary-text font-mono">{formatINR(bookingService.price)}</div>
            <input
              type="text"
              placeholder="Devotee Name *"
              value={bookForm.devotee_name}
              onChange={(e) => setBookForm({ ...bookForm, devotee_name: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <input
              type="text"
              placeholder="Phone (+91...) *"
              value={bookForm.devotee_phone}
              onChange={(e) => setBookForm({ ...bookForm, devotee_phone: e.target.value })}
              className="px-3 py-2 rounded-DEFAULT border border-outline"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Gotra"
                value={bookForm.gotra}
                onChange={(e) => setBookForm({ ...bookForm, gotra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
              <input
                type="text"
                placeholder="Nakshatra"
                value={bookForm.nakshatra}
                onChange={(e) => setBookForm({ ...bookForm, nakshatra: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={bookForm.booking_date}
                onChange={(e) => setBookForm({ ...bookForm, booking_date: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              />
              <select
                value={bookForm.time_slot}
                onChange={(e) => setBookForm({ ...bookForm, time_slot: e.target.value })}
                className="px-3 py-2 rounded-DEFAULT border border-outline"
              >
                <option>06:30 AM</option>
                <option>09:30 AM</option>
                <option>06:00 PM</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setBookingService(null)} className="px-4 py-2 rounded-DEFAULT border border-outline">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">
                Confirm Booking
              </button>
            </div>
          </form>
        </div>
      )}

      {showRegModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.post('/public/temple-registration', regForm);
                setShowRegModal(false);
                setRegForm({ name: '', deity: '', city: '', state: '', phone: '', email: '' });
                setBannerMsg('Temple registration submitted! Super Admin will review your application.');
              } catch (err) {
                setBannerMsg(err.message);
                setShowRegModal(false);
              }
            }}
            className="bg-surface-container-lowest rounded-md p-6 max-w-md w-full flex flex-col gap-3"
          >
            <h3 className="font-display text-headline-md">Register Your Temple on TempleOS</h3>
            <input type="text" placeholder="Temple Name *" value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            <input type="text" placeholder="Presiding Deity" value={regForm.deity} onChange={(e) => setRegForm({ ...regForm, deity: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="City *" value={regForm.city} onChange={(e) => setRegForm({ ...regForm, city: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
              <input type="text" placeholder="State *" value={regForm.state} onChange={(e) => setRegForm({ ...regForm, state: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" required />
            </div>
            <input type="text" placeholder="Phone" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <input type="email" placeholder="Email" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="px-3 py-2 rounded-DEFAULT border border-outline" />
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setShowRegModal(false)} className="px-4 py-2 rounded-DEFAULT border border-outline">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-DEFAULT bg-primary text-on-primary font-label">Submit Application</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
