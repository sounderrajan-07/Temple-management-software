import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { query } from '../db/pool.js';
import { PLATFORM_ROLES, requirePlatformPermission, signToken } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateTotpSecret, verifyTotp } from '../utils/totp.js';
import { encryptSecret, decryptSecret } from '../utils/secretBox.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const twoFaLimiter = createRateLimiter({
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 60_000),
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
  message: 'Too many 2FA attempts. Please try again in a minute.',
});

const router = express.Router();

function genTempPwd() {
  return 'Plt#' + crypto.randomBytes(4).toString('hex');
}

// GET /api/super/users
router.get('/users', requirePlatformPermission('Users', 'can_view'), async (req, res, next) => {
  try {
    const scope = req.query.scope || 'platform';
    let sql = `SELECT u.id, u.temple_id, t.name AS temple_name, u.full_name, u.email, u.phone,
                      u.role, u.is_active, u.two_fa_enabled, u.must_change_password, u.last_login_at, u.created_at
               FROM users u LEFT JOIN temples t ON t.id = u.temple_id`;
    if (scope === 'platform') {
      sql += ` WHERE u.role = ANY($1::text[])`;
      const { rows } = await query(`${sql} ORDER BY u.id ASC`, [PLATFORM_ROLES]);
      return res.json(rows);
    }
    const { rows } = await query(`${sql} ORDER BY u.id ASC`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/users
router.post('/users', requirePlatformPermission('Users', 'can_create'), async (req, res, next) => {
  try {
    const { full_name, email, phone, role = 'support_executive', temple_id = null } = req.body;
    if (!full_name || !email) return res.status(400).json({ error: 'Name and email are required' });

    const exists = await query(`SELECT id FROM users WHERE email = $1`, [email]);
    if (exists.rows.length > 0) return res.status(409).json({ error: 'Email already registered' });

    const tempPassword = genTempPwd();
    const hash = await bcrypt.hash(tempPassword, 10);

    const { rows } = await query(
      `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE)
       RETURNING id, temple_id, full_name, email, phone, role, is_active, two_fa_enabled, must_change_password, created_at`,
      [temple_id ? Number(temple_id) : null, full_name, email, phone || null, hash, role]
    );

    await writeAuditLog(req, {
      action: 'platform_user.created',
      entityType: 'user',
      entityId: rows[0].id,
      templeId: rows[0].temple_id,
      newValue: { email: rows[0].email, role: rows[0].role },
    });

    res.status(201).json({ user: rows[0], tempPassword });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/users/:id
router.patch('/users/:id', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const uid = Number(req.params.id);
    const { role, is_active, temple_id } = req.body;
    const oldRes = await query(`SELECT id, email, role, is_active, temple_id FROM users WHERE id = $1`, [uid]);
    const oldUser = oldRes.rows[0];
    if (!oldUser) return res.status(404).json({ error: 'User not found' });

    const { rows } = await query(
      `UPDATE users
       SET role = COALESCE($1, role),
           is_active = COALESCE($2, is_active),
           temple_id = COALESCE($3, temple_id)
       WHERE id = $4
       RETURNING id, temple_id, full_name, email, phone, role, is_active, two_fa_enabled, last_login_at`,
      [role || null, is_active ?? null, temple_id !== undefined ? temple_id : null, uid]
    );

    await writeAuditLog(req, {
      action: 'platform_user.updated',
      entityType: 'user',
      entityId: uid,
      oldValue: oldUser,
      newValue: { role: rows[0].role, is_active: rows[0].is_active },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/users/:id/reset-password
router.post('/users/:id/reset-password', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const uid = Number(req.params.id);
    const tempPassword = genTempPwd();
    const hash = await bcrypt.hash(tempPassword, 10);
    const { rows } = await query(
      `UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE id = $2 RETURNING id, email, full_name`,
      [hash, uid]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });

    await writeAuditLog(req, {
      action: 'platform_user.password_reset',
      entityType: 'user',
      entityId: uid,
      newValue: { email: rows[0].email },
    });

    res.json({ tempPassword, user: rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/users/:id/force-logout
router.post('/users/:id/force-logout', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const uid = Number(req.params.id);
    const { rows } = await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
      [uid]
    );
    await writeAuditLog(req, {
      action: 'platform_user.force_logout',
      entityType: 'user',
      entityId: uid,
      newValue: { revokedSessions: rows.length },
    });
    res.json({ revoked: rows.length });
  } catch (err) {
    next(err);
  }
});

// Self 2FA TOTP Setup & Verify
router.post('/users/me/2fa/setup', twoFaLimiter, async (req, res, next) => {
  try {
    const secret = generateTotpSecret();
    const encryptedSecret = encryptSecret(secret);
    await query(`UPDATE users SET two_fa_secret = $1 WHERE id = $2`, [encryptedSecret, req.user.id]);
    const otpauthUrl = `otpauth://totp/TempleOS:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=TempleOS`;
    res.json({ secret, otpauthUrl });
  } catch (err) {
    next(err);
  }
});

router.post('/users/me/2fa/verify', twoFaLimiter, async (req, res, next) => {
  try {
    const { code } = req.body;
    const { rows } = await query(`SELECT two_fa_secret FROM users WHERE id = $1`, [req.user.id]);
    const { plaintext: secret } = decryptSecret(rows[0]?.two_fa_secret, { allowLegacyPlaintext: true });
    if (!secret || !verifyTotp(secret, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit TOTP code' });
    }
    await query(`UPDATE users SET two_fa_enabled = TRUE WHERE id = $1`, [req.user.id]);
    await writeAuditLog(req, { action: 'platform_user.2fa_enabled', entityType: 'user', entityId: req.user.id });
    res.json({ ok: true, two_fa_enabled: true });
  } catch (err) {
    next(err);
  }
});

// Platform Role Permission Matrix
router.get('/platform-permissions', requirePlatformPermission('Users', 'can_view'), async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM platform_role_permissions ORDER BY role_name, id`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/platform-permissions/:id', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const pid = Number(req.params.id);
    const { can_view, can_create, can_edit, can_delete, can_approve, can_impersonate } = req.body;
    const oldRes = await query(`SELECT * FROM platform_role_permissions WHERE id = $1`, [pid]);
    if (!oldRes.rows[0]) return res.status(404).json({ error: 'Permission row not found' });

    const { rows } = await query(
      `UPDATE platform_role_permissions
       SET can_view = COALESCE($1, can_view),
           can_create = COALESCE($2, can_create),
           can_edit = COALESCE($3, can_edit),
           can_delete = COALESCE($4, can_delete),
           can_approve = COALESCE($5, can_approve),
           can_impersonate = COALESCE($6, can_impersonate)
       WHERE id = $7 RETURNING *`,
      [can_view, can_create, can_edit, can_delete, can_approve, can_impersonate, pid]
    );

    await writeAuditLog(req, {
      action: 'platform_permission.updated',
      entityType: 'platform_role_permission',
      entityId: pid,
      oldValue: oldRes.rows[0],
      newValue: rows[0],
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Support Impersonation ("Login as temple admin") — 30 min time-boxed
router.post('/impersonate/:templeId', requirePlatformPermission('Temples', 'can_impersonate'), async (req, res, next) => {
  try {
    const templeId = Number(req.params.templeId);
    const { reason = '', user_id = null } = req.body;
    if (!reason.trim()) {
      return res.status(400).json({ error: 'Support impersonation reason is required' });
    }

    let targetRes;
    if (user_id) {
      targetRes = await query(`SELECT * FROM users WHERE id = $1 AND temple_id = $2`, [Number(user_id), templeId]);
    } else {
      targetRes = await query(
        `SELECT * FROM users WHERE temple_id = $1 AND role = 'temple_admin' AND is_active = TRUE ORDER BY id ASC LIMIT 1`,
        [templeId]
      );
    }
    const target = targetRes.rows[0];
    if (!target) return res.status(404).json({ error: 'No active temple admin found for this temple' });

    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const ip = (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : null) || req.ip || null;

    await query(
      `INSERT INTO user_sessions (
         jti, user_id, user_email, user_role, ip_address, user_agent,
         is_impersonation, impersonated_by_id, impersonated_by_email, impersonation_reason, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, $10::timestamptz)`,
      [jti, target.id, target.email, target.role, ip, req.headers['user-agent'] || '', req.user.id, req.user.email, reason.trim(), expiresAt]
    );

    const claims = {
      jti,
      impersonated_by: {
        id: req.user.id,
        email: req.user.email,
        full_name: req.user.full_name,
        role: req.user.role,
      },
      impersonation_reason: reason.trim(),
      allow_finance_impersonation: false,
    };

    const token = signToken(target, claims, '30m');

    await writeAuditLog(req, {
      action: 'support.impersonation_started',
      entityType: 'user_session',
      entityId: jti,
      templeId,
      newValue: {
        target_user: target.email,
        impersonated_by: req.user.email,
        reason: reason.trim(),
        expires_at: expiresAt,
      },
    });

    res.json({
      token,
      expiresAt,
      user: {
        id: target.id,
        temple_id: target.temple_id,
        full_name: target.full_name,
        email: target.email,
        role: target.role,
        impersonated_by: claims.impersonated_by,
        impersonation_reason: reason.trim(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Active Platform Sessions & Revoke
router.get('/sessions', requirePlatformPermission('Users', 'can_view'), async (_req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT * FROM user_sessions
      WHERE revoked_at IS NULL AND expires_at > NOW()
      ORDER BY created_at DESC
      LIMIT 100
    `);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/sessions/:id/revoke', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const sid = Number(req.params.id);
    const { rows } = await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 RETURNING *`,
      [sid]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Session not found' });

    await writeAuditLog(req, {
      action: 'session.revoked',
      entityType: 'user_session',
      entityId: sid,
      newValue: { user_email: rows[0].user_email, jti: rows[0].jti },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
