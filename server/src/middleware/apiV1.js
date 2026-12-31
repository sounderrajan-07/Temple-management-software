import express from 'express';
import { getDb } from '../db/pool.js';
import { isNonDevEnv } from '../utils/secretBox.js';

function getRequestId(res) {
  return res.req?.requestId || null;
}

export function sendV1Data(res, data, meta = undefined, status = 200) {
  const payload = { data };
  if (meta !== undefined) payload.meta = meta;
  payload.request_id = getRequestId(res);
  return res.status(status).json(payload);
}

export function sendV1Error(res, status, code, message, details = undefined) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return res.status(status).json({ error, request_id: getRequestId(res) });
}

export function sendV1NotFound(res, message = 'Resource not found') {
  return sendV1Error(res, 404, 'RESOURCE_NOT_FOUND', message);
}

export function v1NotFoundHandler(_req, res) {
  return sendV1NotFound(res);
}

export function v1ErrorHandler(err, _req, res, _next) {
  const nonDev = isNonDevEnv(process.env.NODE_ENV);
  const status = Number(err?.status || err?.statusCode) || 500;
  const isServerError = status >= 500;

  let code = err?.code && typeof err.code === 'string' && /^[A-Z0-9_]+$/.test(err.code)
    ? err.code
    : isServerError
      ? 'INTERNAL_ERROR'
      : 'BAD_REQUEST';

  // Never leak raw Postgres SQLSTATE details or stack traces outside local dev/test.
  const isPgError = typeof err?.severity === 'string' || typeof err?.routine === 'string';
  if (isServerError || (nonDev && isPgError)) {
    code = isServerError ? 'INTERNAL_ERROR' : 'DATABASE_ERROR';
    return sendV1Error(
      res,
      status,
      code,
      isServerError ? 'Internal server error' : 'Request could not be processed'
    );
  }

  const message = err?.message || 'Request failed';
  const details = !nonDev && err?.stack ? { stack: err.stack } : undefined;
  return sendV1Error(res, status, code, message, details);
}

export function createV1Router({ checkDb = async () => getDb() } = {}) {
  const router = express.Router();

  router.get('/health', async (_req, res, next) => {
    try {
      const db = await checkDb();
      const ping = await db.query('SELECT 1 AS ok');
      return sendV1Data(res, {
        ok: ping.rows[0]?.ok === 1,
        service: 'TempleOS API',
        version: 'v1',
        db_mode: db.mode,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Incremental /api/v1 resource routes mount here (Task 10 adds Idempotency, If-Match & cursor pagination).
  router.use(v1NotFoundHandler);
  router.use(v1ErrorHandler);

  return router;
}
