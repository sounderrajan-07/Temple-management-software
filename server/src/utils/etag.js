import crypto from 'node:crypto';
import { sendV1Error } from '../middleware/apiV1.js';

/**
 * Generates a quoted strong ETag.
 * - For numeric version inputs: `"v<version>"` (matching API.md §5.2).
 * - For objects/strings: deterministic SHA-256 hex slice `"<hash>"`.
 */
export function computeEtag(input) {
  if (typeof input === 'number' && Number.isInteger(input) && input >= 0) {
    return `"v${input}"`;
  }
  if (typeof input === 'string' && /^v\d+$/.test(input)) {
    return `"${input}"`;
  }
  const serialized = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  const hash = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex').slice(0, 16);
  return `"${hash}"`;
}

export function setEtag(res, etag) {
  res.setHeader('ETag', etag);
  return etag;
}

/**
 * Verifies If-Match against the resource's current strong ETag.
 * Returns true when matching; otherwise sends 428 / 409 and returns false.
 */
export function assertIfMatch(req, res, currentEtag) {
  const rawIfMatch = req.headers['if-match'];
  if (!rawIfMatch || typeof rawIfMatch !== 'string' || !rawIfMatch.trim()) {
    sendV1Error(res, 428, 'PRECONDITION_REQUIRED', 'If-Match header is required');
    return false;
  }

  const candidate = rawIfMatch.trim();
  if (candidate !== currentEtag) {
    sendV1Error(
      res,
      409,
      'VERSION_CONFLICT',
      'Resource has been modified by another request. Refresh and retry.'
    );
    return false;
  }
  return true;
}

export function requireIfMatch() {
  return (req, res, next) => {
    const rawIfMatch = req.headers['if-match'];
    if (!rawIfMatch || typeof rawIfMatch !== 'string' || !rawIfMatch.trim()) {
      return sendV1Error(res, 428, 'PRECONDITION_REQUIRED', 'If-Match header is required');
    }
    req.ifMatch = rawIfMatch.trim();
    next();
  };
}
