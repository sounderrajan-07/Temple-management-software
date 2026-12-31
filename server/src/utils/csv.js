const CSV_FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const CSV_PLAIN_NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * RFC 4180 CSV cell serializer with OWASP spreadsheet formula-injection neutralization.
 * Prefixes a leading single quote (`'`) when a raw or leading-whitespace-trimmed string
 * starts with `=`, `+`, `-`, `@`, `\t`, or `\r`. Plain finite numeric values (including
 * PostgreSQL NUMERIC strings like `"-12.50"`) remain unprefixed so finance exports stay numeric.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `"${String(value)}"` : '""';
  }
  if (value instanceof Date) {
    return `"${value.toISOString()}"`;
  }
  const raw = String(value);
  const trimmed = raw.trimStart();
  const isPlainNumeric = CSV_PLAIN_NUMERIC_RE.test(raw);
  const needsPrefix =
    !isPlainNumeric && (CSV_FORMULA_TRIGGER_RE.test(raw) || CSV_FORMULA_TRIGGER_RE.test(trimmed));
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
