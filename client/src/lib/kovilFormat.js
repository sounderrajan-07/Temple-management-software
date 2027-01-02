/**
 * Pure formatting and safe-fallback helpers for Kovil Seva public pages.
 * Never fabricates missing temple fields or shows past festivals as upcoming.
 */

export function formatInr(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatLocation(temple) {
  if (!temple) return '';
  const parts = [temple.address, temple.city, temple.state, temple.pincode]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  // Deduplicate exact repeated segments (e.g. if city already includes state).
  return [...new Set(parts)].join(', ');
}

export function getTempleDisplayName(temple, lang = 'en') {
  if (!temple) return '';
  if (lang === 'ta' && typeof temple.name_local === 'string' && temple.name_local.trim()) {
    return temple.name_local.trim();
  }
  return typeof temple.name === 'string' ? temple.name.trim() : '';
}

export function getTodayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Converts an ISO date or timestamp into a local YYYY-MM-DD key
 * (preserving UTC date-only strings directly to avoid off-by-one shifts).
 */
export function toDateOnlyKey(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return str.slice(0, 10);
  // Convert timestamp to IST (Asia/Kolkata, UTC+5:30) date key safely.
  const istMs = parsed.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function parseTimingsSessions(rawTimings, lang = 'en') {
  const text = typeof rawTimings === 'string' ? rawTimings.trim() : '';
  if (!text) return [];
  const parts = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) return [];
  if (parts.length === 1) {
    return [
      {
        label: lang === 'ta' ? 'தரிசன நேரம்' : 'Darshan hours',
        range: parts[0],
      },
    ];
  }

  return parts.map((range, idx) => {
    const firstPart = range.split('-')[0]?.trim() || range;
    const isAm = /\bAM\b/i.test(firstPart);
    const isPm = /\bPM\b/i.test(firstPart);
    let label;
    if (isAm) label = lang === 'ta' ? 'காலை தரிசனம்' : 'Morning session';
    else if (isPm) label = lang === 'ta' ? 'மாலை தரிசனம்' : 'Evening session';
    else label = lang === 'ta' ? `வேளை ${idx + 1}` : `Session ${idx + 1}`;
    return { label, range };
  });
}

/**
 * Returns the nearest genuinely upcoming festival (>= todayIso),
 * excluding unpublished, cancelled, archived, or draft items.
 * Returns null if no future festival exists (never shows negative days).
 */
export function getUpcomingFestival(festivals, todayIso = getTodayIsoLocal()) {
  if (!Array.isArray(festivals) || festivals.length === 0) return null;
  const blocked = new Set(['cancelled', 'archived', 'draft']);

  const candidates = festivals
    .filter((f) => {
      if (!f || f.published === false) return false;
      const st = String(f.status || '').toLowerCase();
      if (blocked.has(st)) return false;
      const startKey = toDateOnlyKey(f.festival_date);
      const endKey = f.end_date ? toDateOnlyKey(f.end_date) : startKey;
      if (!startKey) return false;
      return endKey >= todayIso;
    })
    .sort((a, b) => toDateOnlyKey(a.festival_date).localeCompare(toDateOnlyKey(b.festival_date)));

  const fest = candidates[0];
  if (!fest) return null;

  const startKey = toDateOnlyKey(fest.festival_date);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [fy, fm, fd] = startKey.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const festUtc = Date.UTC(fy, fm - 1, fd);
  const daysAway = Math.max(0, Math.round((festUtc - todayUtc) / 86400000));

  return { festival: fest, dateStr: startKey, daysAway };
}

export function formatDaysAway(daysAway, lang = 'en') {
  if (daysAway === 0) return lang === 'ta' ? 'இன்று' : 'Today';
  if (daysAway === 1) return lang === 'ta' ? 'நாளை' : 'Tomorrow';
  return lang === 'ta' ? `${daysAway} நாட்களில்` : `In ${daysAway} days`;
}

export function formatDisplayDate(dateStr, lang = 'en') {
  const key = toDateOnlyKey(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return dateStr || '';
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function getFestivalDateParts(dateStr, lang = 'en') {
  const key = toDateOnlyKey(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return { day: '--', month: '' };
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const month = new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', {
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return { day: String(d), month: month.toUpperCase() };
}

export function pickBilingual(val, lang = 'en') {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    if (lang === 'ta' && val.ta) return String(val.ta);
    if (val.en) return String(val.en);
    if (val.ta) return String(val.ta);
  }
  return '';
}

export function pickSevaMotif(service) {
  const hay = `${service?.category || ''} ${service?.name || ''}`.toLowerCase();
  if (/abhishek|rudra|kumbha|kalash/.test(hay)) return 'kalash';
  if (/archana|kumkum|lotus|lakshmi|saraswati/.test(hay)) return 'lotus';
  if (/deepam|lamp|aarti|karthigai|vilakku/.test(hay)) return 'diya';
  if (/bell|suprabh|pooja/.test(hay)) return 'bell';
  if (/homam|havan|conch|shanti|sankalp/.test(hay)) return 'conch';
  if (/garland|flower|pushpa|mala/.test(hay)) return 'flower';
  return 'arch';
}
