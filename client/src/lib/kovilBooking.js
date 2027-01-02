/**
 * Pure booking, validation, URL, and .ics calendar helpers for Slice UI-3.
 */
import { toDateOnlyKey } from './kovilFormat';

export const DEFAULT_TEMPLE_SLUG = 'kapaleeshwarar';

export function buildTempleQuery(slug) {
  if (!slug || slug === DEFAULT_TEMPLE_SLUG) return '';
  return `?temple=${encodeURIComponent(slug)}`;
}

export function normalizeIndianMobile(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidIndianMobile(raw) {
  return /^[6-9]\d{9}$/.test(normalizeIndianMobile(raw));
}

export function isValidEmail(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function formatDateChipParts(dateStr, lang = 'en') {
  const key = toDateOnlyKey(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return { weekday: '', day: '--', month: '' };
  }
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const locale = lang === 'ta' ? 'ta-IN' : 'en-IN';
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(dt);
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(dt);
  return { weekday, day: String(d), month };
}

function parseTime12hToHm(timeStr) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return { h: 7, min: 0 };
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ampm = m[3].toUpperCase();
  if (ampm === 'PM' && h !== 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return { h, min };
}

function escapeIcsText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Generates a valid RFC 5545 .ics calendar file string in IST (UTC+5:30 -> UTC).
 */
export function buildBookingIcs(booking) {
  const dateKey = toDateOnlyKey(booking?.booking_date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
  const [y, m, d] = dateKey.split('-').map(Number);
  const { h, min } = parseTime12hToHm(booking?.time_slot);
  const durMins = Math.max(15, Number(booking?.service_duration_mins || 30));

  // Subtract 5h30m to convert IST local time to UTC timestamp.
  const startMs = Date.UTC(y, m - 1, d, h, min) - 5.5 * 60 * 60 * 1000;
  const endMs = startMs + durMins * 60 * 1000;

  const fmtUtc = (ms) => {
    const dt = new Date(ms);
    return (
      `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth() + 1)}${pad2(dt.getUTCDate())}` +
      `T${pad2(dt.getUTCHours())}${pad2(dt.getUTCMinutes())}${pad2(dt.getUTCSeconds())}Z`
    );
  };

  const locParts = [
    booking?.temple_name,
    booking?.temple_address,
    booking?.temple_city,
    booking?.temple_state,
  ].filter(Boolean);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TempleOS//Kovil Seva//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(booking?.booking_code || 'booking')}@templeos.local`,
    `DTSTAMP:${fmtUtc(Date.now())}`,
    `DTSTART:${fmtUtc(startMs)}`,
    `DTEND:${fmtUtc(endMs)}`,
    `SUMMARY:${escapeIcsText(`${booking?.service_name || 'Seva'} (${booking?.booking_code || ''})`)}`,
    `LOCATION:${escapeIcsText(locParts.join(', '))}`,
    `DESCRIPTION:${escapeIcsText(
      `Booking code: ${booking?.booking_code || ''}\nStatus: ${booking?.status || 'pending'}\nDevotee: ${booking?.devotee_name || ''}\nPresent booking code at the temple counter.`
    )}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n');
}

export async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runner() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const count = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: count }, () => runner()));
  return results;
}
