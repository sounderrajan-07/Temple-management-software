import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getPgPool } from '../db/pool.js';
import { withTenantContext } from '../db/tenantContext.js';
import { signToken, requireAuth, PLATFORM_ROLES, resolveJwtSecret } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { verifyTotp } from '../utils/totp.js';
import { decryptSecret } from '../utils/secretBox.js';
import { DEFAULT_PLATFORM_GENERAL, getSetting } from '../utils/platformSettings.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();
const authLimiter = createRateLimiter({
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 60_000),
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 35),
  message: 'Too many authentication attempts. Please try again in a minute.',
});

function hashRefreshToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function resolveRoleScope(role) {
  if (PLATFORM_ROLES.includes(role)) return 'platform';
  if (role === 'devotee') return 'devotee';
  return 'tenant';
}

function checkTempleAccessStatus(temple) {
  if (!temple) return null;
  if (temple.status === 'suspended') {
    return `Temple suspended: ${temple.suspended_reason || 'Please contact TempleOS Super Admin.'}`;
  }
  if (temple.status === 'inactive') {
    return 'Temple account is currently deactivated. Please contact TempleOS Super Admin.';
  }
  if (temple.status === 'archived') {
    return 'Temple account has been archived. Please contact TempleOS Super Admin to restore.';
  }
  return null;
}

function getAuditHmacKey() {
  const key = (process.env.AUDIT_HMAC_SECRET || '').trim();
  return key || resolveJwtSecret();
}

/**
 * Masks failed-login identifiers before writing to immutable `audit_logs.actor_email`.
 * - Valid-looking emails become `a***@d***.tld [hmac:<12hex>]`.
 * - Non-email input (e.g., an accidentally pasted password) becomes `[redacted] [hmac:<12hex>]`.
 */
export function maskFailedLoginIdentifier(rawInput) {
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) return 'anonymous';
  const normalized = trimmed.toLowerCase();
  const mac = crypto
    .createHmac('sha256', getAuditHmacKey())
    .update(normalized, 'utf8')
    .digest('hex')
    .slice(0, 12);

  const atIdx = normalized.indexOf('@');
  if (atIdx > 0 && atIdx === normalized.lastIndexOf('@') && atIdx < normalized.length - 1) {
    const local = normalized.slice(0, atIdx);
    const domain = normalized.slice(atIdx + 1);
    const dotIdx = domain.lastIndexOf('.');
    if (dotIdx > 0 && dotIdx < domain.length - 1 && !/\s/.test(normalized)) {
      const tld = domain.slice(dotIdx + 1).slice(0, 16);
      const maskedLocal = `${local[0]}***`;
      const maskedDomain = `${domain[0]}***.${tld}`;
      return `${maskedLocal}@${maskedDomain} [hmac:${mac}]`.slice(0, 140);
    }
  }
  return `[redacted] [hmac:${mac}]`;
}

function getClientIp(req) {
  return (
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : null) ||
    req.ip ||
    null
  );
}

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password, totp_code } = req.body;
    const ip = getClientIp(req);
    const pool = await getPgPool();

    const maskedIdentifier = maskFailedLoginIdentifier(email);
    const { rows } = await pool.query('SELECT * FROM public.auth_lookup_user_by_email($1)', [email]);
    const user = rows[0];
    if (!user) {
      await pool.query('SELECT public.auth_log_failed_login($1, $2, $3)', [maskedIdentifier, 'unknown_email', ip]);
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (!user.is_active) {
      return res.status(403).json({ error: 'Your user account is deactivated. Contact your administrator.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      await pool.query('SELECT public.auth_log_failed_login($1, $2, $3)', [maskedIdentifier, 'invalid_password', ip]);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (user.two_fa_enabled && user.two_fa_secret) {
      if (!totp_code) {
        return res.json({ requires2FA: true });
      }
      const { plaintext: totpSecret } = decryptSecret(user.two_fa_secret, { allowLegacyPlaintext: true });
      if (!totpSecret || !verifyTotp(totpSecret, totp_code)) {
        return res.status(401).json({ error: 'Invalid 2FA authenticator code' });
      }
    }

    const isPlatform = PLATFORM_ROLES.includes(user.role);
    if (!isPlatform) {
      const pGeneral = await getSetting('platform_general', DEFAULT_PLATFORM_GENERAL);
      if (pGeneral.maintenance_mode && pGeneral.maintenance_block_temple_logins) {
        return res.status(403).json({
          error: pGeneral.maintenance_banner || 'Platform is currently in maintenance mode. Temple logins are temporarily paused.',
        });
      }
    }

    let temple = null;
    if (user.temple_id && user.role !== 'super_admin') {
      const tRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [user.temple_id]);
      temple = tRes.rows[0] || null;
      const blockedReason = checkTempleAccessStatus(temple);
      if (blockedReason) {
        return res.status(403).json({ error: blockedReason });
      }
    }

    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const refreshToken = crypto.randomBytes(40).toString('hex');
    const refreshExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const roleScope = resolveRoleScope(user.role);

    await withTenantContext(
      pool,
      {
        roleScope,
        orgId: isPlatform ? null : temple?.organization_id ?? null,
        templeId: isPlatform ? null : user.temple_id ?? null,
        userId: user.id,
      },
      async (client) => {
        if (temple?.id) {
          // Narrow SECURITY DEFINER helper updates only last_activity_at (keeps temples.p_temples_rls strict).
          await client.query('SELECT public.touch_temple_activity($1)', [temple.id]);
        }

        await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
        await client.query(
          `INSERT INTO user_sessions (jti, user_id, user_email, user_role, ip_address, user_agent, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)`,
          [jti, user.id, user.email, user.role, ip, req.headers['user-agent'] || '', expiresAt]
        );
        await client.query(
          `INSERT INTO refresh_tokens (token_hash, user_id, jti, expires_at) VALUES ($1, $2, $3, $4::timestamptz)`,
          [hashRefreshToken(refreshToken), user.id, jti, refreshExpires]
        );

        await writeAuditLog(
          { user, headers: req.headers, ip: req.ip },
          {
            action: 'auth.login',
            entityType: 'user_session',
            entityId: jti,
            templeId: isPlatform ? null : user.temple_id || null,
            newValue: { email: user.email, role: user.role },
          },
          { client, rethrow: true }
        );
      }
    );

    const token = signToken(user, { jti }, '1h');
    res.json({
      token,
      refreshToken,
      user: {
        id: user.id,
        temple_id: user.temple_id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        preferred_language: user.preferred_language,
        must_change_password: user.must_change_password,
        two_fa_enabled: user.two_fa_enabled,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', authLimiter, async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'Refresh token is required' });
    const tHash = hashRefreshToken(refreshToken);
    const pool = await getPgPool();

    const { rows } = await pool.query('SELECT * FROM public.auth_lookup_refresh_token($1)', [tHash]);
    const row = rows[0];
    if (!row || !row.is_active) {
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    const isPlatform = PLATFORM_ROLES.includes(row.role);
    let orgId = null;
    if (row.temple_id && !isPlatform) {
      const tRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [row.temple_id]);
      const temple = tRes.rows[0] || null;
      orgId = temple?.organization_id ?? null;
      const blockedReason = checkTempleAccessStatus(temple);
      if (blockedReason) {
        return res.status(403).json({ error: blockedReason });
      }
    }

    const newRefresh = crypto.randomBytes(40).toString('hex');
    const refreshExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    await withTenantContext(
      pool,
      {
        roleScope: resolveRoleScope(row.role),
        orgId: isPlatform ? null : orgId,
        templeId: isPlatform ? null : row.temple_id ?? null,
        userId: row.user_id,
      },
      async (client) => {
        await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);
        await client.query(
          `INSERT INTO refresh_tokens (token_hash, user_id, jti, expires_at) VALUES ($1, $2, $3, $4::timestamptz)`,
          [hashRefreshToken(newRefresh), row.user_id, row.jti, refreshExpires]
        );
      }
    );

    const token = signToken(
      { id: row.user_id, email: row.email, role: row.role, temple_id: row.temple_id, full_name: row.full_name },
      { jti: row.jti },
      '1h'
    );
    res.json({ token, refreshToken: newRefresh });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const isPlatform = PLATFORM_ROLES.includes(req.user?.role);

    await withTenantContext(
      pool,
      {
        roleScope: resolveRoleScope(req.user?.role),
        templeId: isPlatform ? null : req.user?.temple_id ?? null,
        userId: req.user?.id ?? null,
        supportGrantMode: Boolean(req.supportGrantMode || req.user?.impersonated_by || req.user?.support_grant_id),
      },
      async (client) => {
        if (req.user?.jti) {
          await client.query(`UPDATE user_sessions SET revoked_at = NOW() WHERE jti = $1`, [req.user.jti]);
          await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE jti = $1`, [req.user.jti]);
        }
        await writeAuditLog(
          req,
          {
            action: req.user?.impersonated_by ? 'support.impersonation_ended' : 'auth.logout',
            entityType: 'user_session',
            entityId: req.user?.jti || String(req.user?.id || ''),
            templeId: isPlatform ? null : req.user?.temple_id || null,
            newValue: { email: req.user?.email, role: req.user?.role },
          },
          { client, rethrow: true }
        );
      }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const {
      full_name,
      email,
      phone,
      password,
      preferred_language = 'en',
      temple_id: rawTempleId,
      temple_slug: rawTempleSlug,
    } = req.body || {};
    if (!full_name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }
    const pool = await getPgPool();

    const exists = await pool.query('SELECT id FROM public.auth_lookup_user_by_email($1)', [email]);
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const hasSlug = rawTempleSlug !== undefined && rawTempleSlug !== null && String(rawTempleSlug).trim() !== '';
    const hasId = rawTempleId !== undefined && rawTempleId !== null && String(rawTempleId).trim() !== '';

    let resolvedId = 1;
    if (hasSlug) {
      const slugRes = await pool.query('SELECT id FROM public.public_lookup_temple_by_slug($1)', [
        String(rawTempleSlug).trim(),
      ]);
      const slugTemple = slugRes.rows[0];
      if (!slugTemple) {
        return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
      }
      if (hasId) {
        const parsedId = Number(rawTempleId);
        if (!Number.isInteger(parsedId) || parsedId <= 0 || parsedId !== slugTemple.id) {
          return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
        }
      }
      resolvedId = slugTemple.id;
    } else if (hasId) {
      const parsedId = Number(rawTempleId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
      }
      resolvedId = parsedId;
    }

    const tRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [resolvedId]);
    const temple = tRes.rows[0] || null;
    if (!temple || ['pending', 'rejected', 'changes_requested'].includes(temple.status)) {
      return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const blockedReason = checkTempleAccessStatus(temple);
    if (blockedReason) {
      return res.status(403).json({ error: blockedReason });
    }

    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `SELECT * FROM public.auth_register_devotee($1, $2, $3, $4, $5, $6)`,
      [temple.id, full_name, email, phone || null, hash, preferred_language]
    );
    const user = rows[0];

    const token = signToken(user);
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', authLimiter, requireAuth, async (req, res, next) => {
  try {
    const { new_password } = req.body;
    if (!new_password || new_password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    const pool = await getPgPool();
    const isPlatform = PLATFORM_ROLES.includes(req.user?.role);
    const hash = await bcrypt.hash(new_password, 10);

    await withTenantContext(
      pool,
      {
        roleScope: resolveRoleScope(req.user?.role),
        templeId: isPlatform ? null : req.user?.temple_id ?? null,
        userId: req.user?.id ?? null,
      },
      async (client) => {
        await client.query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [
          hash,
          req.user.id,
        ]);
      }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const isPlatform = PLATFORM_ROLES.includes(req.user?.role);
    const user = await withTenantContext(
      pool,
      {
        roleScope: resolveRoleScope(req.user?.role),
        templeId: isPlatform ? null : req.user?.temple_id ?? null,
        userId: req.user?.id ?? null,
      },
      async (client) => {
        const { rows } = await client.query(
          'SELECT id, temple_id, full_name, email, phone, role, preferred_language, must_change_password FROM users WHERE id = $1',
          [req.user.id]
        );
        return rows[0] || null;
      }
    );
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
