import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../context/I18nContext';
import KovilLayout from '../../components/kovil/KovilLayout';
import Icon from '../../components/kovil/Icon';
import Motif from '../../components/kovil/Motif';
import GopuramArt from '../../components/kovil/GopuramArt';
import Brand from '../../components/kovil/Brand';
import {
  AvailabilityBadge,
  StatusBadge,
  Skeleton,
  CardSkeleton,
  StatePanel,
  ConfirmDialog,
  LanguageToggle,
  ThemeToggle,
} from '../../components/kovil/Bits';

const ALL_ICONS = [
  'home', 'flame', 'ticket', 'user', 'heart', 'clock', 'calendar', 'map-pin',
  'sun', 'moon', 'globe', 'chevron-right', 'chevron-down', 'plus', 'check',
  'alert', 'info', 'x', 'search', 'printer', 'refresh', 'log-in', 'log-out',
  'arrow-left', 'bell', 'shield', 'sparkles',
];

const ALL_MOTIFS = ['diya', 'lotus', 'kalash', 'bell', 'conch', 'arch', 'flower'];

const SAMPLE_TEMPLE = {
  name: 'TempleOS Preview',
  name_local: 'கோவில் சேவை மாதிரி',
  city: 'Chennai',
  state: 'Tamil Nadu',
  deity: 'Sample Sanctum Preview',
  timings: '06:00 AM – 12:30 PM, 04:00 PM – 09:00 PM',
};

export default function KovilPreviewPage() {
  const { lang } = useI18n();
  const isTa = lang === 'ta';
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState('2027-01-03');
  const [selectedSlot, setSelectedSlot] = useState('06:30 AM');
  const [switchOn, setSwitchOn] = useState(true);
  const [choiceVal, setChoiceVal] = useState('morning');

  const sectionHeadingStyle = {
    fontSize: '1.5rem',
    fontWeight: 600,
    color: 'var(--ink)',
    margin: '0 0 12px',
  };

  return (
    <KovilLayout temple={SAMPLE_TEMPLE} bookSevaTo="/__kovil-preview">
      <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
        {/* 1. Maroon Hero Panel + GopuramArt */}
        <section className="maroon-panel" aria-labelledby="preview-hero-title">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 28,
              alignItems: 'center',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <p className="home-eyebrow" style={{ color: '#ffb400', margin: 0 }}>
                {isTa ? 'வடிவமைப்பு அமைப்பு முன்னோட்டம்' : 'Design System Preview'}
              </p>
              <h1 id="preview-hero-title" className="home-hero-title" style={{ color: '#fff8e7' }}>
                {isTa ? 'கோவில் சேவை ' : 'Kovil Seva '}
                <span className="home-title-accent">
                  {isTa ? 'அமைப்பு' : 'Foundation'}
                </span>
              </h1>
              <p style={{ margin: 0, color: '#f5e6cf', maxWidth: '48ch', fontSize: '1.02rem' }}>
                {isTa
                  ? 'சந்தனம் மற்றும் கோவில் இரவு வண்ணங்கள், தமிழ் எழுத்துரு, SVG சின்னங்கள் மற்றும் கட்டுப்பாட்டு உறுப்புகளின் முழு முன்னோட்டம்.'
                  : 'Dev-only showcase verifying Sandal & Temple Night themes, Fraunces + Anek Tamil + Noto Serif Tamil typography, inline SVGs, and interactive controls.'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-gold btn-lg btn-pill"
                  onClick={() => setDialogOpen(true)}
                >
                  <Icon name="flame" size={18} />
                  <span>{isTa ? 'உறுதிப்படுத்தல் உரையாடல்' : 'Open ConfirmDialog'}</span>
                </button>
                <Link to="/__unmount-check-missing-route" className="btn btn-secondary btn-lg btn-pill">
                  <Icon name="arrow-left" size={18} />
                  <span>{isTa ? 'வெளியேறி சோதனை' : 'Test Unmount Restore'}</span>
                </Link>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <GopuramArt className="w-full max-w-[280px] h-auto" />
            </div>
          </div>
        </section>

        {/* 2. Toggles & Brand */}
        <section aria-labelledby="preview-toggles">
          <h2 id="preview-toggles" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'மொழி, தோற்றம் & சின்னம்' : 'Toggles & Brand'}
          </h2>
          <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
              <Brand to="/__kovil-preview" name={SAMPLE_TEMPLE.name} subtitle={isTa ? 'கோவில் சேவை' : 'Kovil Seva'} variant="header" />
              <LanguageToggle />
              <ThemeToggle compact />
            </div>
            <ThemeToggle compact={false} />
          </div>
        </section>

        {/* 3. Badges, Darshan, Festival Date, Arch Niche & Stepper */}
        <section aria-labelledby="preview-badges">
          <h2 id="preview-badges" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'நிலை வில்லைகள் & அலங்கார வடிவங்கள்' : 'Badges & Decorative Primitives'}
          </h2>
          <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <AvailabilityBadge state="available" />
              <AvailabilityBadge state="limited" />
              <AvailabilityBadge state="soldOut" />
              <AvailabilityBadge state="festivalOnly" />
              <AvailabilityBadge state="pending" />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <StatusBadge status="confirmed" />
              <StatusBadge status="pending" />
              <StatusBadge status="completed" />
              <StatusBadge status="cancelled" />
              <StatusBadge status="failed" />
              <StatusBadge status="waitlist" />
              <StatusBadge status="no_show" />
              <StatusBadge status="refunded" />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
              <span className="darshan-badge">
                <Icon name="clock" size={16} />
                <span>{isTa ? 'தரிசனம் திறந்துள்ளது • ~15 நிமிடம்' : 'Darshan Open • ~15m wait'}</span>
              </span>
              <span className="festival-date">
                <strong style={{ fontSize: '1.25rem' }}>14</strong>
                <span style={{ fontSize: '0.72rem', fontWeight: 600 }}>{isTa ? 'தை' : 'JAN'}</span>
              </span>
              <span className="arch-niche"><Motif name="diya" size={28} /></span>
              <span className="arch-niche arch-niche-sm"><Motif name="lotus" size={22} /></span>
              <span className="arch-niche arch-niche-xs"><Motif name="kalash" size={18} /></span>
              <span className="step-number">1</span>
              <span className="step-number">2</span>
            </div>
          </div>
        </section>

        {/* 4. Hairline Marketing Cards, Steps & FAQ */}
        <section aria-labelledby="preview-marketing" className="home-marketing">
          <h2 id="preview-marketing" className="home-section-title" style={{ marginBottom: 14 }}>
            {isTa ? 'முகப்பு சந்தைப்படுத்தல் அட்டைகள்' : 'Home Hairline Marketing Cards'}
          </h2>
          <div className="quick-access" style={{ marginBottom: 16 }}>
            <div className="marketing-card">
              <p className="home-eyebrow">{isTa ? 'தினசரி சேவை' : 'Daily Seva'}</p>
              <h3 className="marketing-card-title">{isTa ? 'ருத்ர அபிஷேகம்' : 'Rudra Abhishekam'}</h3>
              <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>
                {isTa ? 'காலை 06:30 மணிக்கு நடைபெறும்.' : 'Performed during the morning kalasandhi hour.'}
              </p>
            </div>
            <div className="marketing-card">
              <p className="home-eyebrow">{isTa ? 'அன்னதானம்' : 'Annadhanam'}</p>
              <h3 className="marketing-card-title">{isTa ? 'உச்சிகால அன்னதானம்' : 'Midday Annadhanam'}</h3>
              <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>
                {isTa ? 'பக்தர்களுக்கு தினசரி அன்னதான சேவை.' : 'Daily midday meal sponsorship for pilgrims.'}
              </p>
            </div>
          </div>
          <div className="faq-list">
            <details>
              <summary className="faq-summary">
                <span>{isTa ? 'தமிழ் எழுத்துரு இடைவெளி சரியாக உள்ளதா?' : 'Does Tamil letter-spacing stay at 0?'}</span>
                <span className="faq-plus" aria-hidden="true"><Icon name="plus" size={20} /></span>
              </summary>
              <div className="faq-answer">
                {isTa
                  ? 'ஆம். தமிழ் மொழி தேர்ந்தெடுக்கப்படும்போது letter-spacing எப்போதும் 0 ஆகவும் line-height 1.28 ஆகவும் இருக்கும்.'
                  : 'Yes. Under html[lang="ta"], letter-spacing is forced to 0 with increased display line-height.'}
              </div>
            </details>
          </div>
        </section>

        {/* 5. Buttons & Links */}
        <section aria-labelledby="preview-buttons">
          <h2 id="preview-buttons" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'பொத்தான்கள் & இணைப்புகள்' : 'Buttons & Links'}
          </h2>
          <div className="temple-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <button type="button" className="btn btn-primary">{isTa ? 'முதன்மை' : 'Primary'}</button>
            <button type="button" className="btn btn-secondary">{isTa ? 'இரண்டாம் நிலை' : 'Secondary'}</button>
            <button type="button" className="btn btn-gold">{isTa ? 'தங்கம்' : 'Gold'}</button>
            <button type="button" className="btn btn-ghost">{isTa ? 'மென்மை' : 'Ghost'}</button>
            <button type="button" className="btn btn-danger">{isTa ? 'ஆபத்து' : 'Danger'}</button>
            <button type="button" className="btn btn-danger-outline">{isTa ? 'ரத்து செய்' : 'Cancel Outlined'}</button>
            <button type="button" className="text-link">{isTa ? 'மேலும் அறிக' : 'Text Link'}</button>
          </div>
        </section>

        {/* 6. Forms, Date Chips, Slots, Notices, Choice Cards & Switch */}
        <section aria-labelledby="preview-forms">
          <h2 id="preview-forms" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'படிவங்கள் & நேரத் தேர்வு' : 'Forms, Slots & Notices'}
          </h2>
          <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="stepper">
              {['2027-01-03', '2027-01-04', '2027-01-05'].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="date-chip"
                  aria-pressed={selectedDate === d}
                  onClick={() => setSelectedDate(d)}
                >
                  <span style={{ fontSize: '0.72rem' }}>{d.slice(5)}</span>
                  <strong>{d.slice(8)}</strong>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {['06:30 AM', '08:30 AM', '06:30 PM'].map((s) => (
                <button
                  key={s}
                  type="button"
                  className="slot-button"
                  aria-pressed={selectedSlot === s}
                  onClick={() => setSelectedSlot(s)}
                >
                  <span>{s}</span>
                  <Icon name="check" size={16} />
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="preview-name" className="field-label">
                <span>{isTa ? 'பக்தர் பெயர்' : 'Devotee Name'}</span>
                <span className="field-required" aria-hidden="true">*</span>
              </label>
              <input id="preview-name" className="field-input" type="text" placeholder={isTa ? 'பெயரை உள்ளிடவும்' : 'Enter full name'} />
              <div className="field-hint">{isTa ? 'சங்கல்ப ரசீதில் அச்சிடப்படும்.' : 'Printed on your sankalpa receipt.'}</div>
            </div>
            <div className="phone-field">
              <span className="phone-prefix">+91</span>
              <input className="phone-input" type="tel" aria-label="Phone" placeholder="98400 00000" />
            </div>
            <div className="inline-notice">
              <Icon name="info" size={18} />
              <span>{isTa ? 'பொதுவான தகவல் அறிவிப்பு.' : 'Standard informational notice.'}</span>
            </div>
            <div className="inline-notice inline-notice-warning">
              <Icon name="alert" size={18} />
              <span>{isTa ? 'குறைந்த இடங்களே உள்ளன.' : 'Limited slots remaining for this hour.'}</span>
            </div>
            <div className="inline-error">
              <Icon name="alert" size={18} />
              <span>{isTa ? 'பிழைச் செய்தி மாதிரி.' : 'Sample validation error message.'}</span>
            </div>
            <fieldset className="setting-fieldset" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <legend style={{ fontWeight: 600, padding: '0 6px' }}>{isTa ? 'நேர விருப்பம்' : 'Session Preference'}</legend>
              <div className="choice-grid">
                <button type="button" className="choice-card" aria-pressed={choiceVal === 'morning'} onClick={() => setChoiceVal('morning')}>
                  <Icon name="sun" size={18} />
                  <span>{isTa ? 'காலை' : 'Morning'}</span>
                </button>
                <button type="button" className="choice-card" aria-pressed={choiceVal === 'evening'} onClick={() => setChoiceVal('evening')}>
                  <Icon name="moon" size={18} />
                  <span>{isTa ? 'மாலை' : 'Evening'}</span>
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <span>{isTa ? 'அறிவிப்புகளை இயக்கு' : 'Enable reminders'}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={switchOn}
                  aria-label={isTa ? 'அறிவிப்புகளை இயக்கு' : 'Enable reminders'}
                  className="switch"
                  onClick={() => setSwitchOn((v) => !v)}
                />
              </div>
            </fieldset>
          </div>
        </section>

        {/* 7. Ticket Frame */}
        <section aria-labelledby="preview-ticket">
          <h2 id="preview-ticket" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'சங்கல்ப டிக்கெட்' : 'Ticket Frame'}
          </h2>
          <div className="kovil-ticket kovil-ticket-print" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <div className="home-eyebrow" style={{ marginBottom: 4 }}>{isTa ? 'மாதிரி ரசீது' : 'Sample Receipt'}</div>
              <div className="font-display" style={{ fontSize: '1.25rem', fontWeight: 600 }}>BK-2027-0001</div>
              <div style={{ color: 'var(--muted)' }} className="tabular-nums">{selectedDate} • {selectedSlot}</div>
            </div>
            <StatusBadge status="confirmed" />
          </div>
        </section>

        {/* 8. Skeletons & StatePanels */}
        <section aria-labelledby="preview-states">
          <h2 id="preview-states" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'ஏற்ற நிலைகள் & காலி நிலை' : 'Skeletons & StatePanel'}
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <CardSkeleton rows={3} />
            <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Skeleton width="55%" height={20} />
              <Skeleton width="100%" height={14} />
              <Skeleton width="80%" height={14} />
            </div>
            <StatePanel
              variant="empty"
              actionLabel={isTa ? 'சேவைகளைப் பார்' : 'Browse Sevas'}
              onAction={() => setDialogOpen(true)}
            />
            <StatePanel
              variant="error"
              actionLabel={isTa ? 'மீண்டும் முயற்சி செய்' : 'Try again'}
              onAction={() => setDialogOpen(true)}
            />
          </div>
        </section>

        {/* 9. Icons & Motifs */}
        <section aria-labelledby="preview-svgs">
          <h2 id="preview-svgs" className="font-display" style={sectionHeadingStyle}>
            {isTa ? 'சின்னங்கள் & கோவில் அலங்காரங்கள்' : 'Icons (27) & Motifs (7)'}
          </h2>
          <div className="temple-card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: 10 }}>
              {ALL_ICONS.map((name) => (
                <div
                  key={name}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '10px 6px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    color: 'var(--ink)',
                    fontSize: '0.72rem',
                    textAlign: 'center',
                  }}
                >
                  <Icon name={name} size={20} />
                  <span>{name}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 10 }}>
              {ALL_MOTIFS.map((name) => (
                <div
                  key={name}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '12px 6px',
                    borderRadius: 10,
                    background: 'var(--accent-soft)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                  }}
                >
                  <Motif name={name} size={28} />
                  <span>{name}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={dialogOpen}
        title={isTa ? 'உறுதிப்படுத்தல் மாதிரி' : 'Confirm action preview'}
        body={isTa ? 'பாதுகாப்பான ரத்து பொத்தானில் ஆரம்ப கவனம் (focus) உள்ளதா என சரிபார்க்கவும்.' : 'Initial focus lands safely on the Keep button. Press Escape or click outside to close.'}
        confirmLabel={isTa ? 'உறுதி செய்' : 'Confirm'}
        cancelLabel={isTa ? 'வைத்திரு' : 'Keep'}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => setDialogOpen(false)}
      />
    </KovilLayout>
  );
}
