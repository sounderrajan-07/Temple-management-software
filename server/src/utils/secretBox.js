import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const ENVELOPE_VERSION = 'v1';

// Dev/test-only ephemeral fallback key (never used in non-dev environments).
const DEV_FALLBACK_KEY = crypto
  .createHash('sha256')
  .update('templeos-dev-only-totp-key-do-not-use-in-prod')
  .digest();

let warnedMissingKey = false;

export function isNonDevEnv(nodeEnv = process.env.NODE_ENV) {
  if (!nodeEnv) return false;
  const normalized = String(nodeEnv).trim().toLowerCase();
  return normalized !== 'development' && normalized !== 'test';
}

function parseMasterKey(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^[a-fA-F0-9]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  try {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === 32) return decoded;
  } catch {
    // Fall through to null
  }
  return null;
}

export function resolveEncryptionKey(env = process.env) {
  const raw = env.TOTP_ENCRYPTION_KEY || env.DATA_ENCRYPTION_KEY || '';
  const parsed = parseMasterKey(raw);
  if (parsed) return parsed;

  if (isNonDevEnv(env.NODE_ENV)) {
    throw new Error(
      'Missing or invalid TOTP_ENCRYPTION_KEY/DATA_ENCRYPTION_KEY in non-dev environment (expected 32-byte base64 or 64-char hex string).'
    );
  }

  if (!warnedMissingKey) {
    warnedMissingKey = true;
    console.warn('[secretBox] Using dev-only fallback encryption key (set TOTP_ENCRYPTION_KEY for non-dev).');
  }
  return DEV_FALLBACK_KEY;
}

export function isEncryptedV1(value) {
  return typeof value === 'string' && value.startsWith(`${ENVELOPE_VERSION}:`);
}

/**
 * Encrypts a string using AES-256-GCM into DATABASE.md format:
 *   v1:<dek_id>:<base64(nonce[12] + ciphertext + auth_tag[16])>
 */
export function encryptSecret(plaintext, { dekId = process.env.TOTP_DEK_ID || 'dek_local_1', env = process.env } = {}) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Cannot encrypt empty secret');
  }
  const safeDekId = String(dekId).trim().replace(/:/g, '_');
  const key = resolveEncryptionKey(env);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, ciphertext, authTag]).toString('base64');
  return `${ENVELOPE_VERSION}:${safeDekId}:${payload}`;
}

/**
 * Decrypts a v1:<dek_id>:<base64(...)> envelope.
 * Safely passes through legacy plaintext rows when allowLegacyPlaintext=true
 * so existing 2FA users are not locked out before backfill completes.
 */
export function decryptSecret(stored, { allowLegacyPlaintext = true, env = process.env } = {}) {
  if (!stored || typeof stored !== 'string') {
    return { plaintext: null, isLegacyPlaintext: false, dekId: null };
  }
  if (!isEncryptedV1(stored)) {
    if (!allowLegacyPlaintext) {
      throw new Error('Expected v1 AES-256-GCM encrypted secret envelope');
    }
    return { plaintext: stored, isLegacyPlaintext: true, dekId: null };
  }

  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== ENVELOPE_VERSION || !parts[1] || !parts[2]) {
    throw new Error('Malformed v1 secret envelope');
  }

  const [, dekId, b64] = parts;
  const buf = Buffer.from(b64, 'base64');
  if (buf.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Corrupt v1 secret envelope payload');
  }

  const iv = buf.subarray(0, IV_LENGTH);
  const authTag = buf.subarray(buf.length - AUTH_TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH, buf.length - AUTH_TAG_LENGTH);

  const key = resolveEncryptionKey(env);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return { plaintext, isLegacyPlaintext: false, dekId };
}
