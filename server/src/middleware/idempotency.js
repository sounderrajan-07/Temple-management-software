import crypto from 'node:crypto';
import { getPgPool } from '../db/pool.js';
import { sendV1Error } from './apiV1.js';

const SAFE_KEY_RE = /^[A-Za-z0-9_-]{1,128}$/;

function canonicalize(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

export function computeRequestHash(body) {
  const canonicalJson = JSON.stringify(canonicalize(body ?? null));
  return crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
}

function defaultScopeKey(req) {
  const tenant = req.templeId ?? req.user?.temple_id ?? 'public';
  const actor = req.user?.id ?? 'anon';
  return `tenant:${tenant}|actor:${actor}`;
}

/**
 * DB-backed Idempotency-Key middleware for /api/v1 POST/PATCH routes (API.md §5.1).
 * Strictly backed by PostgreSQL `idempotency_keys` (no in-memory Map).
 */
export function requireIdempotencyKey({
  ttlHours = 24,
  getScopeKey = defaultScopeKey,
  routeKey = null,
} = {}) {
  return async (req, res, next) => {
    const rawKey = req.headers['idempotency-key'];
    if (!rawKey) {
      return sendV1Error(
        res,
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        'Idempotency-Key header is required'
      );
    }
    if (typeof rawKey !== 'string' || !SAFE_KEY_RE.test(rawKey)) {
      return sendV1Error(
        res,
        400,
        'IDEMPOTENCY_KEY_INVALID',
        'Idempotency-Key must be 1-128 characters matching [A-Za-z0-9_-]'
      );
    }

    const scopeKey = String(getScopeKey(req));
    const method = req.method.toUpperCase();
    const resolvedRouteKey = routeKey || `${req.baseUrl || ''}${req.path || ''}`;
    const requestHash = computeRequestHash(req.body);
    const interval = `${Number(ttlHours) || 24} hours`;

    let pool;
    let slotId = null;
    try {
      pool = await getPgPool();

      const insertRes = await pool.query(
        `INSERT INTO idempotency_keys (
           scope_key, method, route_key, idempotency_key, request_hash, status, expires_at
         ) VALUES ($1, $2, $3, $4, $5, 'in_progress', NOW() + $6::interval)
         ON CONFLICT (scope_key, method, route_key, idempotency_key) DO NOTHING
         RETURNING id`,
        [scopeKey, method, resolvedRouteKey, rawKey, requestHash, interval]
      );

      if (insertRes.rows[0]) {
        slotId = insertRes.rows[0].id;
      } else {
        const existingRes = await pool.query(
          `SELECT id, request_hash, status, response_status, response_body, expires_at
           FROM idempotency_keys
           WHERE scope_key = $1 AND method = $2 AND route_key = $3 AND idempotency_key = $4`,
          [scopeKey, method, resolvedRouteKey, rawKey]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          return sendV1Error(res, 409, 'IDEMPOTENCY_IN_PROGRESS', 'Concurrent request in progress');
        }

        const isExpired = new Date(existing.expires_at) <= new Date();
        if (isExpired) {
          const reclaimRes = await pool.query(
            `UPDATE idempotency_keys
             SET request_hash = $1,
                 status = 'in_progress',
                 response_status = NULL,
                 response_body = NULL,
                 created_at = NOW(),
                 expires_at = NOW() + $2::interval
             WHERE id = $3 AND expires_at <= NOW()
             RETURNING id`,
            [requestHash, interval, existing.id]
          );
          if (reclaimRes.rows[0]) {
            slotId = reclaimRes.rows[0].id;
          } else {
            return sendV1Error(res, 409, 'IDEMPOTENCY_IN_PROGRESS', 'Concurrent request in progress');
          }
        } else if (existing.request_hash !== requestHash) {
          return sendV1Error(
            res,
            422,
            'IDEMPOTENCY_PAYLOAD_MISMATCH',
            'Idempotency-Key was already used with a different request payload'
          );
        } else if (existing.status === 'in_progress') {
          return sendV1Error(
            res,
            409,
            'IDEMPOTENCY_IN_PROGRESS',
            'A request with this Idempotency-Key is currently in progress'
          );
        } else if (existing.status === 'completed') {
          res.setHeader('X-Idempotency-Replayed', 'true');
          return res.status(existing.response_status || 200).json(existing.response_body);
        }
      }

      let finalized = false;
      const releaseSlot = async () => {
        if (finalized || slotId === null) return;
        finalized = true;
        try {
          await pool.query(
            `DELETE FROM idempotency_keys WHERE id = $1 AND status = 'in_progress'`,
            [slotId]
          );
        } catch {
          // Best-effort cleanup; TTL expires abandoned slots.
        }
      };

      res.on('close', () => {
        if (!res.writableEnded) {
          releaseSlot();
        }
      });

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        const statusCode = res.statusCode || 200;
        if (finalized || slotId === null) {
          return originalJson(body);
        }
        finalized = true;

        if (statusCode >= 500) {
          pool
            .query(`DELETE FROM idempotency_keys WHERE id = $1 AND status = 'in_progress'`, [slotId])
            .catch(() => {})
            .finally(() => originalJson(body));
          return res;
        }

        pool
          .query(
            `UPDATE idempotency_keys
             SET status = 'completed',
                 response_status = $1,
                 response_body = $2::jsonb
             WHERE id = $3`,
            [statusCode, JSON.stringify(body ?? null), slotId]
          )
          .catch(() => {})
          .finally(() => originalJson(body));
        return res;
      };

      next();
    } catch (err) {
      if (pool && slotId !== null) {
        await pool
          .query(`DELETE FROM idempotency_keys WHERE id = $1 AND status = 'in_progress'`, [slotId])
          .catch(() => {});
      }
      next(err);
    }
  };
}
