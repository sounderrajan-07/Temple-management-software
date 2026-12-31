/**
 * Exact decimal money formatter for API.md compliance (no binary float drift).
 * Converts integer/numeric string/DB NUMERIC values into fixed-scale decimal strings.
 */

const DECIMAL_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

export function formatMoney(value, scale = 2) {
  if (!Number.isInteger(scale) || scale < 0 || scale > 6) {
    throw new Error(`Invalid money scale: ${scale}`);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid money value: ${value}`);
    }
    value = String(value);
  } else if (typeof value === 'bigint') {
    value = value.toString();
  } else if (typeof value !== 'string') {
    throw new Error(`Invalid money value type: ${typeof value}`);
  }

  const trimmed = value.trim();
  const match = DECIMAL_RE.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal money string: "${trimmed}"`);
  }

  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2].replace(/^0+(?=\d)/, '') || '0';
  const fracRaw = match[3] || '';

  if (fracRaw.length > scale) {
    // Reject excess non-zero precision strictly.
    const extra = fracRaw.slice(scale);
    if (/[1-9]/.test(extra)) {
      throw new Error(`Money value "${trimmed}" exceeds allowed scale of ${scale} decimal places`);
    }
  }

  const fracPart = fracRaw.slice(0, scale).padEnd(scale, '0');
  const isZero = intPart === '0' && /^0*$/.test(fracPart);
  const normalizedSign = isZero ? '' : sign;

  return scale === 0 ? `${normalizedSign}${intPart}` : `${normalizedSign}${intPart}.${fracPart}`;
}

export function toMoneyObject(value, currency = 'INR', scale = 2) {
  return {
    amount: formatMoney(value, scale),
    currency: String(currency || 'INR').toUpperCase(),
  };
}
