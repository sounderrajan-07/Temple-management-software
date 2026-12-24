// Deterministic rule-based Hindu Panchangam engine (no AI)
// Computes Sunrise, Sunset, Tithi, Nakshatra, Rahu Kalam, Yamagandam, Kuligai, and Auspicious Observances.

const TITHIS = [
  { en: 'Shukla Pratipada', ta: 'சுக்ல பிரதமை' },
  { en: 'Shukla Dwitiya', ta: 'சுக்ல துவிதியை' },
  { en: 'Shukla Tritiya', ta: 'சுக்ல திருதியை' },
  { en: 'Shukla Chaturthi', ta: 'சுக்ல சதுர்த்தி' },
  { en: 'Shukla Panchami', ta: 'சுக்ல பஞ்சமி' },
  { en: 'Shukla Shashthi', ta: 'சுக்ல சஷ்டி' },
  { en: 'Shukla Saptami', ta: 'சுக்ல சப்தமி' },
  { en: 'Shukla Ashtami', ta: 'சுக்ல அஷ்டமி' },
  { en: 'Shukla Navami', ta: 'சுக்ல நவமி' },
  { en: 'Shukla Dashami', ta: 'சுக்ல தசமி' },
  { en: 'Shukla Ekadashi', ta: 'சுக்ல ஏகாதசி' },
  { en: 'Shukla Dwadashi', ta: 'சுக்ல துவாதசி' },
  { en: 'Shukla Trayodashi', ta: 'சுக்ல திரயோதசி' },
  { en: 'Shukla Chaturdashi', ta: 'சுக்ல சதுர்தசி' },
  { en: 'Pournami (Full Moon)', ta: 'பௌர்ணமி' },
  { en: 'Krishna Pratipada', ta: 'கிருஷ்ண பிரதமை' },
  { en: 'Krishna Dwitiya', ta: 'கிருஷ்ண துவிதியை' },
  { en: 'Krishna Tritiya', ta: 'கிருஷ்ண திருதியை' },
  { en: 'Krishna Chaturthi', ta: 'கிருஷ்ண சதுர்த்தி' },
  { en: 'Krishna Panchami', ta: 'கிருஷ்ண பஞ்சமி' },
  { en: 'Krishna Shashthi', ta: 'கிருஷ்ண சஷ்டி' },
  { en: 'Krishna Saptami', ta: 'கிருஷ்ண சப்தமி' },
  { en: 'Krishna Ashtami', ta: 'கிருஷ்ண அஷ்டமி' },
  { en: 'Krishna Navami', ta: 'கிருஷ்ண நவமி' },
  { en: 'Krishna Dashami', ta: 'கிருஷ்ண தசமி' },
  { en: 'Krishna Ekadashi', ta: 'கிருஷ்ண ஏகாதசி' },
  { en: 'Krishna Dwadashi', ta: 'கிருஷ்ண துவாதசி' },
  { en: 'Krishna Trayodashi', ta: 'கிருஷ்ண திரயோதசி' },
  { en: 'Krishna Chaturdashi', ta: 'கிருஷ்ண சதுர்தசி' },
  { en: 'Amavasya (New Moon)', ta: 'அமாவாசை' },
];

const NAKSHATRAS = [
  { en: 'Ashwini', ta: 'அஸ்வினி' },
  { en: 'Bharani', ta: 'பரணி' },
  { en: 'Krittika', ta: 'கார்த்திகை' },
  { en: 'Rohini', ta: 'ரோகிணி' },
  { en: 'Mrigashirsha', ta: 'மிருகசீரிடம்' },
  { en: 'Ardra', ta: 'திருவாதிரை' },
  { en: 'Punarvasu', ta: 'புனர்பூசம்' },
  { en: 'Pushya', ta: 'பூசம்' },
  { en: 'Ashlesha', ta: 'ஆயில்யம்' },
  { en: 'Magha', ta: 'மகம்' },
  { en: 'Purva Phalguni', ta: 'பூரம்' },
  { en: 'Uttara Phalguni', ta: 'உத்திரம்' },
  { en: 'Hasta', ta: 'அஸ்தம்' },
  { en: 'Chitra', ta: 'சித்திரை' },
  { en: 'Swati', ta: 'சுவாதி' },
  { en: 'Vishakha', ta: 'விசாகம்' },
  { en: 'Anuradha', ta: 'அனுஷம்' },
  { en: 'Jyeshtha', ta: 'கேட்டை' },
  { en: 'Mula', ta: 'மூலம்' },
  { en: 'Purva Ashadha', ta: 'பூராடம்' },
  { en: 'Uttara Ashadha', ta: 'உத்திராடம்' },
  { en: 'Shravana', ta: 'திருவோணம்' },
  { en: 'Dhanishta', ta: 'அவிட்டம்' },
  { en: 'Shatabhisha', ta: 'சதயம்' },
  { en: 'Purva Bhadrapada', ta: 'பூரட்டாதி' },
  { en: 'Uttara Bhadrapada', ta: 'உத்திரட்டாதி' },
  { en: 'Revati', ta: 'ரேவதி' },
];

const WEEKDAYS = [
  { en: 'Sunday', ta: 'ஞாயிறு' },
  { en: 'Monday', ta: 'திங்கள்' },
  { en: 'Tuesday', ta: 'செவ்வாய்' },
  { en: 'Wednesday', ta: 'புதன்' },
  { en: 'Thursday', ta: 'வியாழன்' },
  { en: 'Friday', ta: 'வெள்ளி' },
  { en: 'Saturday', ta: 'சனி' },
];

// 1-indexed 8th-part slots of daytime (Sunrise -> Sunset) for Sun..Sat
const RAHU_SLOT = [8, 2, 7, 5, 6, 4, 3];
const YAMA_SLOT = [5, 4, 3, 2, 1, 7, 6];
const KULIGAI_SLOT = [7, 6, 5, 4, 3, 2, 1];

const CITY_COORDS = {
  chennai: { lat: 13.0827, lon: 80.2707, tzOffset: 5.5 },
  madurai: { lat: 9.9252, lon: 78.1198, tzOffset: 5.5 },
  coimbatore: { lat: 11.0168, lon: 76.9558, tzOffset: 5.5 },
  thanjavur: { lat: 10.787, lon: 79.1378, tzOffset: 5.5 },
  tirupati: { lat: 13.6288, lon: 79.4192, tzOffset: 5.5 },
  bengaluru: { lat: 12.9716, lon: 77.5946, tzOffset: 5.5 },
  singapore: { lat: 1.3521, lon: 103.8198, tzOffset: 8.0 },
  london: { lat: 51.5072, lon: -0.1276, tzOffset: 0.0 },
  'new york': { lat: 40.7128, lon: -74.006, tzOffset: -5.0 },
};

function toRad(d) {
  return (d * Math.PI) / 180;
}
function toDeg(r) {
  return (r * 180) / Math.PI;
}
function norm360(x) {
  return ((x % 360) + 360) % 360;
}

function julianDay(year, month, day, hourUtc = 6) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + hourUtc / 24 + B - 1524.5;
}

function formatClock(hoursFloat) {
  const totalMins = Math.round(hoursFloat * 60);
  const h24 = ((Math.floor(totalMins / 60) % 24) + 24) % 24;
  const m = ((totalMins % 60) + 60) % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}

function computeSunTimes(year, month, day, lat, lon, tzOffset) {
  const start = Date.UTC(year, 0, 1);
  const cur = Date.UTC(year, month - 1, day);
  const doy = Math.floor((cur - start) / 86400000) + 1;
  const gamma = ((2 * Math.PI) / 365) * (doy - 1);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latR = toRad(lat);
  const cosH =
    (Math.cos(toRad(90.833)) / (Math.cos(latR) * Math.cos(decl))) - Math.tan(latR) * Math.tan(decl);
  const clamped = Math.max(-1, Math.min(1, cosH));
  const haDeg = toDeg(Math.acos(clamped));

  const solarNoonMins = 720 - 4 * lon - eqTime + tzOffset * 60;
  const sunriseH = (solarNoonMins - haDeg * 4) / 60;
  const sunsetH = (solarNoonMins + haDeg * 4) / 60;
  return { sunriseH, sunsetH };
}

export function computePanchangam({ dateStr, city = 'Chennai', timezone = 'Asia/Kolkata' } = {}) {
  const target = dateStr ? new Date(`${dateStr}T06:00:00Z`) : new Date();
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth() + 1;
  const day = target.getUTCDate();
  const weekdayIdx = target.getUTCDay();

  const cityKey = String(city || 'Chennai').toLowerCase();
  const coords = CITY_COORDS[cityKey] || CITY_COORDS.chennai;

  // Evaluate at local 06:00 AM
  const jd = julianDay(year, month, day, 6 - coords.tzOffset);
  const d = jd - 2451545.0; // Days since J2000.0

  // Mean Sun & Moon longitudes (Lahiri ayanamsa ~ 24.2 deg for 2026)
  const ayanamsa = 23.85 + 0.01397 * (year - 2000);
  const sunM = norm360(357.5291 + 0.98560028 * d);
  const sunL = norm360(280.46646 + 0.98564736 * d + 1.9146 * Math.sin(toRad(sunM)) + 0.02 * Math.sin(toRad(2 * sunM)));

  const moonL0 = norm360(218.3165 + 13.17639648 * d);
  const moonM = norm360(134.9634 + 13.06499295 * d);
  const moonD = norm360(297.8502 + 12.19074912 * d);
  const moonL = norm360(
    moonL0 +
      6.2886 * Math.sin(toRad(moonM)) +
      1.274 * Math.sin(toRad(2 * moonD - moonM)) +
      0.6583 * Math.sin(toRad(2 * moonD)) +
      0.2136 * Math.sin(toRad(2 * moonM)) -
      0.1856 * Math.sin(toRad(sunM))
  );

  const elongation = norm360(moonL - sunL);
  const tithiIdx = Math.floor(elongation / 12) % 30;
  const siderealMoon = norm360(moonL - ayanamsa);
  const nakshatraIdx = Math.floor(siderealMoon / (360 / 27)) % 27;

  const { sunriseH, sunsetH } = computeSunTimes(year, month, day, coords.lat, coords.lon, coords.tzOffset);
  const partH = (sunsetH - sunriseH) / 8;

  const slotRange = (slot1Based) => {
    const start = sunriseH + (slot1Based - 1) * partH;
    const end = start + partH;
    return `${formatClock(start)} - ${formatClock(end)}`;
  };

  const tithi = TITHIS[tithiIdx];
  const nakshatra = NAKSHATRAS[nakshatraIdx];
  const weekday = WEEKDAYS[weekdayIdx];

  const auspicious = [];
  if (tithiIdx === 10 || tithiIdx === 25) auspicious.push({ en: 'Ekadashi Vratam', ta: 'ஏகாதசி விரதம்' });
  if (tithiIdx === 12 || tithiIdx === 27) auspicious.push({ en: 'Pradosham', ta: 'பிரதோஷம்' });
  if (tithiIdx === 14) auspicious.push({ en: 'Pournami (Full Moon)', ta: 'பௌர்ணமி பூஜை' });
  if (tithiIdx === 29) auspicious.push({ en: 'Amavasya Tarpanam', ta: 'அமாவாசை' });
  if (tithiIdx === 3 || tithiIdx === 18) auspicious.push({ en: 'Sankatahara / Chaturthi', ta: 'சதுர்த்தி' });
  if (tithiIdx === 5) auspicious.push({ en: 'Shashthi Viratham', ta: 'சஷ்டி விரதம்' });
  if (nakshatraIdx === 2) auspicious.push({ en: 'Krittika Star', ta: 'கார்த்திகை நட்சத்திரம்' });
  if (weekdayIdx === 5) auspicious.push({ en: 'Friday Devi Pooja', ta: 'வெள்ளிக்கிழமை அம்மன் பூஜை' });
  if (weekdayIdx === 1) auspicious.push({ en: 'Somavara Shiva Pooja', ta: 'சோமவார சிவ பூஜை' });
  if (auspicious.length === 0) auspicious.push({ en: 'Nitya Seva Auspicious', ta: 'நித்ய சேவை சுப தினம்' });

  return {
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    city: city || 'Chennai',
    timezone: timezone || 'Asia/Kolkata',
    weekday,
    sunrise: formatClock(sunriseH),
    sunset: formatClock(sunsetH),
    tithi: { index: tithiIdx + 1, ...tithi },
    nakshatra: { index: nakshatraIdx + 1, ...nakshatra },
    rahu_kalam: slotRange(RAHU_SLOT[weekdayIdx]),
    yamagandam: slotRange(YAMA_SLOT[weekdayIdx]),
    kuligai: slotRange(KULIGAI_SLOT[weekdayIdx]),
    abhijit_muhurtham: `${formatClock((sunriseH + sunsetH) / 2 - 0.4)} - ${formatClock((sunriseH + sunsetH) / 2 + 0.4)}`,
    auspicious,
  };
}
