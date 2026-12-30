// Single-instance in-memory rate limiter for Wave 0 (no Redis client/REDIS_URL configured yet).
// Swap backing store to Redis sliding-window limiter before multi-instance production scaling.
const buckets = new Map();

export function createRateLimiter({
  windowMs = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 60_000),
  max = Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
  message = 'Too many requests, please try again later.',
} = {}) {
  return (req, res, next) => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : null) ||
      req.ip ||
      'unknown';
    const key = `${req.baseUrl}${req.path}:${ip}`;
    const now = Date.now();
    let entry = buckets.get(key);

    if (!entry || now > entry.resetAt) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    const resetSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSec));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(resetSec));
      return res.status(429).json({ error: message, code: 'RATE_LIMITED' });
    }
    next();
  };
}
