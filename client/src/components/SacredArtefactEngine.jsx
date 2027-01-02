import React, { useState, useMemo } from 'react';
import { formatINR } from '../api';
import { useI18n } from '../context/I18nContext';
import { Button } from './ui';

const ARTEFACT_TYPES = [
  { id: 'festival_poster', en: 'Festival Poster', ta: 'திருவிழா போஸ்டர்', icon: 'celebration' },
  { id: 'qr_pass', en: 'QR Darshan Pass', ta: 'QR தரிசன பாஸ்', icon: 'qr_code_2' },
  { id: 'receipt_card', en: '80G / Seva Receipt', ta: '80G / சேவை ரசீது', icon: 'receipt_long' },
  { id: 'sponsor_card', en: 'Annadhanam Sponsor', ta: 'அன்னதான உபயதாரர்', icon: 'restaurant' },
  { id: 'donor_thanks', en: 'Donor Thank-You', ta: 'நன்கொடையாளர் நன்றி', icon: 'volunteer_activism' },
];

function QrSvg({ code }) {
  const cells = useMemo(() => {
    const str = String(code || 'TEMPLEOS');
    const out = [];
    for (let r = 0; r < 11; r++) {
      for (let c = 0; c < 11; c++) {
        const corner = (r < 3 && c < 3) || (r < 3 && c >= 8) || (r >= 8 && c < 3);
        const on = corner || ((str.charCodeAt((r * 11 + c) % str.length) + r * 7 + c * 13) % 3 === 0);
        if (on) out.push({ r, c });
      }
    }
    return out;
  }, [code]);
  return (
    <svg viewBox="0 0 110 110" className="w-28 h-28 bg-white p-2 rounded border border-outline mx-auto">
      {cells.map((cell, i) => (
        <rect key={i} x={cell.c * 10} y={cell.r * 10} width="8.5" height="8.5" rx="1.5" fill="#1F1A17" />
      ))}
    </svg>
  );
}

export default function SacredArtefactEngine({ festival, templeName = 'Sri Kapaleeshwarar Temple' }) {
  const { lang } = useI18n();
  const [type, setType] = useState('festival_poster');
  const [devoteeName, setDevoteeName] = useState('Ananya Krishnan');
  const [amount, setAmount] = useState(1100);
  const [code, setCode] = useState(() => `PASS-${Math.floor(1000 + Math.random() * 9000)}`);

  const festTitle = festival?.title || 'Karthigai Deepam Mahotsavam';
  const festDate = festival?.festival_date
    ? new Date(festival.festival_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Upcoming Festival';

  const whatsappText = (() => {
    if (type === 'festival_poster') return `🙏 *${templeName}*\n✨ *${festTitle}* (${festDate})\nJoin us for Maha Deeparadhana & Annadhanam!`;
    if (type === 'qr_pass') return `🙏 *${templeName}* — QR Pass *${code}* for ${devoteeName} (${festTitle}, ${festDate}).`;
    if (type === 'receipt_card') return `🙏 *${templeName}* — Seva/80G Receipt *${code}* for ${devoteeName}: ${formatINR(amount)}.`;
    if (type === 'sponsor_card') return `🙏 *${templeName}* — ${devoteeName} sponsored Annadhanam for *${festTitle}* (${formatINR(amount)}).`;
    return `🙏 *${templeName}* — Heartfelt thanks to *${devoteeName}* for your generous offering (${formatINR(amount)}) toward ${festTitle}!`;
  })();

  return (
    <div className="portal-card p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          <h2 className="font-title text-title-lg">Sacred Artefact Generator (5-in-1 Bilingual Engine)</h2>
          <p className="text-label-sm text-on-surface-variant">
            Generates Festival Posters, QR Passes, Receipts, Sponsor Cards &amp; Donor Thank-You Cards with Tamil + English branding
          </p>
        </div>
      </div>

      {/* 5 Artefact Selector Pills */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {ARTEFACT_TYPES.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setType(a.id)}
            className={`min-h-[44px] px-3.5 py-2 rounded-DEFAULT border text-label-md font-label inline-flex items-center gap-1.5 ${
              type === a.id ? 'bg-primary text-on-primary border-primary' : 'bg-surface border-outline-variant text-ink hover:bg-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{a.icon}</span>
            <span>{lang === 'ta' ? a.ta : a.en}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Inputs */}
        <div className="lg:col-span-5 flex flex-col gap-3 p-4 rounded-md bg-surface-container-low border border-outline-variant print:hidden">
          <div>
            <label htmlFor="artefact-devotee-name" className="block text-label-sm text-on-surface-variant mb-1">Devotee / Sponsor Name</label>
            <input id="artefact-devotee-name" aria-label="Devotee / Sponsor Name" type="text" value={devoteeName} onChange={(e) => setDevoteeName(e.target.value)} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline bg-surface text-ink" />
          </div>
          <div>
            <label htmlFor="artefact-ref-code" className="block text-label-sm text-on-surface-variant mb-1">Reference / Pass Code</label>
            <input id="artefact-ref-code" aria-label="Reference / Pass Code" type="text" value={code} onChange={(e) => setCode(e.target.value)} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline font-mono bg-surface text-ink" />
          </div>
          <div>
            <label htmlFor="artefact-amount" className="block text-label-sm text-on-surface-variant mb-1">Amount (INR)</label>
            <input id="artefact-amount" aria-label="Amount (INR)" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full min-h-[44px] px-3 py-2 rounded border border-outline font-mono tabular-nums bg-surface text-ink" />
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-DEFAULT bg-status-confirmed text-on-status-confirmed font-label text-label-md font-semibold"
            >
              Share to WhatsApp
            </a>
            <Button variant="outline" size="md" icon="print" onClick={() => window.print()}>
              Print Artefact
            </Button>
          </div>
        </div>

        {/* Live Bilingual Artefact Preview */}
        <div className="lg:col-span-7">
          <div className="a4-receipt-print rounded-lg overflow-hidden border-2 border-tertiary bg-warm-ivory text-ink shadow-md max-w-md mx-auto">
            <div className="bg-primary text-on-primary px-5 py-3 text-center">
              <div className="text-[11px] uppercase tracking-wider opacity-85">{templeName} • திருக்கோவில்</div>
              <div className="font-display text-title-lg mt-0.5">{festTitle}</div>
            </div>

            {type === 'festival_poster' && (
              <div>
                <img src="/images/festival-deepam.png" alt={festTitle} className="w-full h-40 object-cover" />
                <div className="p-5 text-center flex flex-col gap-1.5">
                  <div className="font-mono text-label-md text-secondary font-bold">{festDate}</div>
                  <div className="font-display text-headline-md">திருவிழா அழைப்பிதழ் • Festival Invitation</div>
                  <p className="text-body-md text-on-surface-variant">
                    {festival?.description || 'Join us for sacred Deeparadhana, Sankalpa & Annadhanam.'}
                  </p>
                </div>
              </div>
            )}

            {type === 'qr_pass' && (
              <div className="p-5 text-center flex flex-col gap-2">
                <div className="text-label-sm uppercase text-primary-text font-semibold">QR Darshan Pass • தரிசன பாஸ்</div>
                <QrSvg code={code} />
                <div className="font-mono text-title-md font-bold">{code}</div>
                <div className="font-medium">{devoteeName} • {festDate}</div>
              </div>
            )}

            {type === 'receipt_card' && (
              <div className="p-5 flex flex-col gap-2 font-mono text-body-md">
                <div className="text-center font-sans font-semibold text-primary-text">80G / Seva Receipt • சேவை ரசீது</div>
                <div className="flex justify-between"><span>Receipt No:</span><strong>{code}</strong></div>
                <div className="flex justify-between"><span>Devotee:</span><span>{devoteeName}</span></div>
                <div className="flex justify-between"><span>Festival:</span><span>{festTitle}</span></div>
                <div className="flex justify-between border-t border-outline-variant pt-2"><span>Amount:</span><strong>{formatINR(amount)}</strong></div>
              </div>
            )}

            {type === 'sponsor_card' && (
              <div>
                <img src="/images/annadhanam-prasad.png" alt="Annadhanam" className="w-full h-36 object-cover" />
                <div className="p-5 text-center flex flex-col gap-1.5">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">Annadhanam Sponsor • அன்னதான உபயதாரர்</div>
                  <div className="font-display text-headline-md">{devoteeName}</div>
                  <div className="font-mono text-title-md text-secondary font-bold">{formatINR(amount)} • {festDate}</div>
                </div>
              </div>
            )}

            {type === 'donor_thanks' && (
              <div>
                <img src="/images/deity-sanctum.png" alt="Sanctum Blessings" className="w-full h-36 object-cover" />
                <div className="p-5 text-center flex flex-col gap-1.5">
                  <div className="text-label-sm uppercase text-primary-text font-semibold">நன்றி • With Sacred Blessings</div>
                  <div className="font-display text-headline-md">Thank You, {devoteeName}</div>
                  <p className="text-body-md text-on-surface-variant">
                    May the Presiding Deity bless your family for your {formatINR(amount)} offering ({code}).
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
