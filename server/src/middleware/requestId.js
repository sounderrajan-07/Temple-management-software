import crypto from 'node:crypto';

// Allow only safe identifier characters up to 128 chars to prevent log/header injection.
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isValidRequestId(raw) {
  return typeof raw === 'string' && SAFE_REQUEST_ID_RE.test(raw);
}

export function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId = isValidRequestId(incoming) ? incoming : `req_${crypto.randomUUID()}`;
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
