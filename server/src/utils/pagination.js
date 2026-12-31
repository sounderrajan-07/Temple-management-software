/**
 * Cursor-only pagination helpers (API.md §5.3).
 *
 * Always query `LIMIT (limit + 1)` with parameterized keyset WHERE conditions:
 *   WHERE (sort_col, id) < ($1, $2) ORDER BY sort_col DESC, id DESC LIMIT $3
 * Never interpolate cursor values into SQL strings.
 */

const MAX_CURSOR_BYTES = 512;

function createHttpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export function parseLimit(raw, { defaultLimit = 25, maxLimit = 100 } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return defaultLimit;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw createHttpError(400, 'INVALID_LIMIT', 'limit must be a positive integer');
  }
  const num = Number(str);
  if (!Number.isInteger(num) || num <= 0 || num > maxLimit) {
    throw createHttpError(400, 'INVALID_LIMIT', `limit must be between 1 and ${maxLimit}`);
  }
  return num;
}

export function encodeCursor({ sortValue, id }) {
  if (sortValue === undefined || sortValue === null || id === undefined || id === null) {
    throw new Error('encodeCursor requires both sortValue and id');
  }
  const payload = JSON.stringify({ s: sortValue, id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeCursor(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw !== 'string' || raw.length > MAX_CURSOR_BYTES || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw createHttpError(400, 'INVALID_CURSOR', 'Malformed cursor');
  }
  let parsed;
  try {
    const json = Buffer.from(raw, 'base64url').toString('utf8');
    parsed = JSON.parse(json);
  } catch {
    throw createHttpError(400, 'INVALID_CURSOR', 'Malformed cursor');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.s === undefined ||
    parsed.s === null ||
    parsed.id === undefined ||
    parsed.id === null
  ) {
    throw createHttpError(400, 'INVALID_CURSOR', 'Malformed cursor');
  }
  return { sortValue: parsed.s, id: parsed.id };
}

/**
 * Slices `limit + 1` rows fetched from Postgres and returns `{ items, meta }`
 * matching API.md §4.1 / §5.3.
 */
export function buildCursorPage(rows, limit, getCursorTuple) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && items.length > 0 ? encodeCursor(getCursorTuple(items[items.length - 1])) : null;

  return {
    items,
    meta: {
      next_cursor: nextCursor,
      has_more: hasMore,
      limit,
    },
  };
}
