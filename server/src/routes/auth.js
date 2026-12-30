import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { query } from '../db/pool.js';
import { signToken, requireAuth, PLATFORM_ROLES } from '../middleware/auth.js';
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

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password, totp_code } = req.body;
    const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (!user.is_active) {
      return res.status(403).json({ error: 'Your user account is deactivated. Contact your administrator.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    if (user.two_fa_enabled && user.two_fa_secret) {
      if (!totp_code) {
        return res.json({ requires2FA: true });
      }
      const { plaintext: totpSecret } = decryptSecret(user.two_fa_secret, { allowLegacyPlaintext: true });
      if (!totpSecret || !verifyTotp(totpSecret, totp_code)) {
        return res.status(401).json({ error: 'Invalid 2FA authenticator code' });
      }
    }

    if (!PLATFORM_ROLES.includes(user.role)) {
      const pGeneral = await getSetting('platform_general', DEFAULT_PLATFORM_GENERAL);
      if (pGeneral.maintenance_mode && pGeneral.maintenance_block_temple_logins) {
        return res.status(403).json({
          error: pGeneral.maintenance_banner || 'Platform is currently in maintenance mode. Temple logins are temporarily paused.',
        });
      }
    }

    if (user.temple_id && user.role !== 'super_admin') {
      const tRes = await query('SELECT id, name, status, suspended_reason FROM temples WHERE id = $1', [user.temple_id]);
      const temple = tRes.rows[0];
      if (temple) {
        if (temple.status === 'suspended') {
          return res.status(403).json({
            error: `Temple suspended: ${temple.suspended_reason || 'Please contact TempleOS Super Admin.'}`,
          });
        }
        if (temple.status === 'inactive') {
          return res.status(403).json({
            error: 'Temple account is currently deactivated. Please contact TempleOS Super Admin.',
          });
        }
        if (temple.status === 'archived') {
          return res.status(403).json({
            error: 'Temple account has been archived. Please contact TempleOS Super Admin to restore.',
          });
        }
        await query('UPDATE temples SET last_activity_at = NOW() WHERE id = $1', [temple.id]);
      }
    }

    await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);

    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const ip = (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : null) || req.ip || null;
    await query(
      `INSERT INTO user_sessions (jti, user_id, user_email, user_role, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)`,
      [jti, user.id, user.email, user.role, ip, req.headers['user-agent'] || '', expiresAt]
    );

    const token = signToken(user, { jti }, '1h');
    const refreshToken = crypto.randomBytes(40).toString('hex');
    const refreshExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await query(
      `INSERT INTO refresh_tokens (token_hash, user_id, jti, expires_at) VALUES ($1, $2, $3, $4::timestamptz)`,
      [hashRefreshToken(refreshToken), user.id, jti, refreshExpires]
    );

    await writeAuditLog(
      { user, headers: req.headers, ip: req.ip },
      {
        action: 'auth.login',
        entityType: 'user_session',
        entityId: jti,
        templeId: user.temple_id || null,
        newValue: { email: user.email, role: user.role },
      }
    );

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
    const { rows } = await query(
      `SELECT rt.*, u.email, u.role, u.temple_id, u.full_name, u.is_active
       FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > NOW()`,
      [tHash]
    );
    const row = rows[0];
    if (!row || !row.is_active) {
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    // Rotate refresh token
    await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);
    const newRefresh = crypto.randomBytes(40).toString('hex');
    const refreshExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await query(
      `INSERT INTO refresh_tokens (token_hash, user_id, jti, expires_at) VALUES ($1, $2, $3, $4::timestamptz)`,
      [hashRefreshToken(newRefresh), row.user_id, row.jti, refreshExpires]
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
    if (req.user?.jti) {
      await query(`UPDATE user_sessions SET revoked_at = NOW() WHERE jti = $1`, [req.user.jti]);
      await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE jti = $1`, [req.user.jti]);
    }
    await writeAuditLog(req, {
      action: req.user?.impersonated_by ? 'support.impersonation_ended' : 'auth.logout',
      entityType: 'user_session',
      entityId: req.user?.jti || String(req.user?.id || ''),
      templeId: req.user?.temple_id || null,
      newValue: { email: req.user?.email, role: req.user?.role },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { full_name, email, phone, password, preferred_language = 'en' } = req.body;
    if (!full_name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }
    const exists = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, preferred_language)
       VALUES (1, $1, $2, $3, $4, 'devotee', $5) RETURNING id, temple_id, full_name, email, phone, role, preferred_language, must_change_password`,
      [full_name, email, phone || null, hash, preferred_language]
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
    const hash = await bcrypt.hash(new_password, 10);
    await query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [hash, req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, temple_id, full_name, email, phone, role, preferred_language, must_change_password FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
