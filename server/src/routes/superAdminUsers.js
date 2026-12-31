import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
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
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT u.id, u.temple_id, t.name AS temple_name, u.full_name, u.email, u.phone,
                        u.role, u.is_active, u.two_fa_enabled, u.must_change_password, u.last_login_at, u.created_at
                 FROM users u LEFT JOIN temples t ON t.id = u.temple_id`;
      if (scope === 'platform') {
        sql += ` WHERE u.role = ANY($1::text[])`;
        const r = await client.query(`${sql} ORDER BY u.id ASC`, [PLATFORM_ROLES]);
        return r.rows;
      }
      const r = await client.query(`${sql} ORDER BY u.id ASC`);
      return r.rows;
    });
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

    const tempPassword = genTempPwd();
    const hash = await bcrypt.hash(tempPassword, 10);
    const pool = await getPgPool();

    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const exists = await client.query(`SELECT id FROM users WHERE email = $1`, [email]);
      if (exists.rows.length > 0) return { status: 409, body: { error: 'Email already registered' } };

      const { rows } = await client.query(
        `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, is_active, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE)
         RETURNING id, temple_id, full_name, email, phone, role, is_active, two_fa_enabled, must_change_password, created_at`,
        [temple_id ? Number(temple_id) : null, full_name, email, phone || null, hash, role]
      );

      await writeAuditLog(
        req,
        {
          action: 'platform_user.created',
          entityType: 'user',
          entityId: rows[0].id,
          templeId: rows[0].temple_id,
          newValue: { email: rows[0].email, role: rows[0].role },
        },
        { client, rethrow: true }
      );
      return { status: 201, body: { user: rows[0], tempPassword } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

const ALLOWED_USER_ROLES = new Set([
  ...PLATFORM_ROLES,
  'temple_admin',
  'accountant',
  'counter_staff',
  'priest_coordinator',
  'priest',
  'storekeeper',
  'event_lead',
  'gate_staff',
  'volunteer',
  'comms_coordinator',
  'devotee',
]);

// PATCH /api/super/users/:id
router.patch('/users/:id', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const uid = Number(req.params.id);
    if (!Number.isInteger(uid) || uid <= 0) {
      return res.status(404).json({ error: 'User not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { role, is_active, temple_id } = req.body || {};
    if (role !== undefined && role !== null) {
      if (typeof role !== 'string' || !ALLOWED_USER_ROLES.has(role.trim())) {
        return res.status(422).json({ error: 'Invalid user role', code: 'INVALID_USER_ROLE' });
      }
    }
    if (is_active !== undefined && typeof is_active !== 'boolean') {
      return res.status(422).json({ error: 'is_active must be a boolean', code: 'INVALID_IS_ACTIVE' });
    }
    if (temple_id !== undefined && temple_id !== null) {
      const tid = Number(temple_id);
      if (!Number.isInteger(tid) || tid <= 0) {
        return res.status(422).json({ error: 'temple_id must be a positive integer or null', code: 'INVALID_TEMPLE_ID' });
      }
    }
    const cleanRole = typeof role === 'string' ? role.trim() : null;
    const pool = await getPgPool();

    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT id, email, role, is_active, temple_id FROM users WHERE id = $1`, [uid]);
      const oldUser = oldRes.rows[0];
      if (!oldUser) return { status: 404, body: { error: 'User not found', code: 'RESOURCE_NOT_FOUND' } };

      const isSelf = req.user?.id !== undefined && req.user?.id !== null && Number(uid) === Number(req.user.id);
      if (isSelf) {
        if (cleanRole && cleanRole !== oldUser.role) {
          return {
            status: 403,
            body: { error: 'You cannot change or demote your own platform role.', code: 'SELF_LOCKOUT_FORBIDDEN' },
          };
        }
        if (is_active === false) {
          return {
            status: 403,
            body: { error: 'You cannot deactivate your own account.', code: 'SELF_LOCKOUT_FORBIDDEN' },
          };
        }
      }

      const { rows } = await client.query(
        `UPDATE users
         SET role = COALESCE($1, role),
             is_active = COALESCE($2, is_active),
             temple_id = COALESCE($3, temple_id)
         WHERE id = $4
         RETURNING id, temple_id, full_name, email, phone, role, is_active, two_fa_enabled, last_login_at`,
        [cleanRole, is_active ?? null, temple_id !== undefined && temple_id !== null ? Number(temple_id) : null, uid]
      );

      await writeAuditLog(
        req,
        {
          action: 'platform_user.updated',
          entityType: 'user',
          entityId: uid,
          oldValue: oldUser,
          newValue: { role: rows[0].role, is_active: rows[0].is_active },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: rows[0] };
    });

    res.status(result.status).json(result.body);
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
    const pool = await getPgPool();

    const user = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE id = $2 RETURNING id, email, full_name`,
        [hash, uid]
      );
      if (!rows[0]) return null;

      await writeAuditLog(
        req,
        {
          action: 'platform_user.password_reset',
          entityType: 'user',
          entityId: uid,
          newValue: { email: rows[0].email },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!user) return res.status(404).json({ error: 'User not found', code: 'RESOURCE_NOT_FOUND' });

    res.json({ tempPassword, user });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/users/:id/force-logout
router.post('/users/:id/force-logout', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const uid = Number(req.params.id);
    const pool = await getPgPool();
    const revoked = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
        [uid]
      );
      await writeAuditLog(
        req,
        {
          action: 'platform_user.force_logout',
          entityType: 'user',
          entityId: uid,
          newValue: { revokedSessions: rows.length },
        },
        { client, rethrow: true }
      );
      return rows.length;
    });
    res.json({ revoked });
  } catch (err) {
    next(err);
  }
});

// Self 2FA TOTP Setup & Verify
router.post('/users/me/2fa/setup', twoFaLimiter, async (req, res, next) => {
  try {
    const secret = generateTotpSecret();
    const encryptedSecret = encryptSecret(secret);
    const pool = await getPgPool();
    await withTenantContext(pool, tenantContextFromReq(req), (client) =>
      client.query(`UPDATE users SET two_fa_secret = $1 WHERE id = $2`, [encryptedSecret, req.user.id])
    );
    const otpauthUrl = `otpauth://totp/TempleOS:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=TempleOS`;
    res.json({ secret, otpauthUrl });
  } catch (err) {
    next(err);
  }
});

router.post('/users/me/2fa/verify', twoFaLimiter, async (req, res, next) => {
  try {
    const { code } = req.body;
    const pool = await getPgPool();
    const ok = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(`SELECT two_fa_secret FROM users WHERE id = $1`, [req.user.id]);
      const { plaintext: secret } = decryptSecret(rows[0]?.two_fa_secret, { allowLegacyPlaintext: true });
      if (!secret || !verifyTotp(secret, code)) {
        return false;
      }
      await client.query(`UPDATE users SET two_fa_enabled = TRUE WHERE id = $1`, [req.user.id]);
      await writeAuditLog(
        req,
        { action: 'platform_user.2fa_enabled', entityType: 'user', entityId: req.user.id },
        { client, rethrow: true }
      );
      return true;
    });
    if (!ok) {
      return res.status(400).json({ error: 'Invalid 6-digit TOTP code' });
    }
    res.json({ ok: true, two_fa_enabled: true });
  } catch (err) {
    next(err);
  }
});

// Platform Role Permission Matrix
router.get('/platform-permissions', requirePlatformPermission('Users', 'can_view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`SELECT * FROM platform_role_permissions ORDER BY role_name, id`);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/platform-permissions/:id', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const pid = Number(req.params.id);
    const { can_view, can_create, can_edit, can_delete, can_approve, can_impersonate } = req.body;
    const pool = await getPgPool();

    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM platform_role_permissions WHERE id = $1`, [pid]);
      if (!oldRes.rows[0]) return null;

      const { rows } = await client.query(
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

      await writeAuditLog(
        req,
        {
          action: 'platform_permission.updated',
          entityType: 'platform_role_permission',
          entityId: pid,
          oldValue: oldRes.rows[0],
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Permission row not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Support Impersonation ("Login as temple admin") — 30 min time-boxed, gated on approved support_grants row
router.post('/impersonate/:templeId', requirePlatformPermission('Temples', 'can_impersonate'), async (req, res, next) => {
  try {
    const templeId = Number(req.params.templeId);
    const { reason = '', user_id = null, support_grant_id = null } = req.body || {};
    if (!String(reason).trim()) {
      return res.status(400).json({ error: 'Support impersonation reason is required' });
    }

    const allowLegacy = process.env.ALLOW_LEGACY_IMPERSONATION === 'true';
    const hasGrantId = support_grant_id !== null && support_grant_id !== undefined && support_grant_id !== '';
    if (!hasGrantId && !allowLegacy) {
      return res.status(403).json({
        error: 'Approved support grant with verified 2FA OTP is required for impersonation.',
        code: 'SUPPORT_GRANT_REQUIRED',
      });
    }

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let verifiedGrant = null;
      if (hasGrantId) {
        const gid = Number(support_grant_id);
        if (!Number.isInteger(gid) || gid <= 0) {
          return { status: 403, body: { error: 'Invalid support_grant_id.', code: 'SUPPORT_GRANT_INVALID' } };
        }
        const gRes = await client.query(
          `SELECT id, temple_id, approved_by, assigned_exec_id, otp_verified_at, finance_locked, expires_at, revoked_at
           FROM support_grants
           WHERE id = $1 AND temple_id = $2`,
          [gid, templeId]
        );
        const grant = gRes.rows[0];
        if (!grant || grant.revoked_at || new Date(grant.expires_at) <= new Date()) {
          return { status: 403, body: { error: 'Support grant is inactive, expired, or revoked.', code: 'SUPPORT_GRANT_INACTIVE' } };
        }
        if (!grant.approved_by || Number(grant.approved_by) === Number(grant.assigned_exec_id)) {
          return { status: 403, body: { error: 'Support grant requires maker-checker approval.', code: 'SUPPORT_GRANT_APPROVAL_REQUIRED' } };
        }
        if (!grant.otp_verified_at) {
          return { status: 403, body: { error: 'Support grant requires verified 2FA OTP.', code: 'SUPPORT_GRANT_OTP_REQUIRED' } };
        }
        verifiedGrant = grant;
      }

      const targetRes = user_id
        ? await client.query(`SELECT id, temple_id, full_name, email, role, is_active FROM users WHERE id = $1 AND temple_id = $2`, [Number(user_id), templeId])
        : await client.query(
            `SELECT id, temple_id, full_name, email, role, is_active FROM users WHERE temple_id = $1 AND role = 'temple_admin' AND is_active = TRUE ORDER BY id ASC LIMIT 1`,
            [templeId]
          );
      const target = targetRes.rows[0];
      if (!target) return { status: 404, body: { error: 'No active temple admin found for this temple', code: 'RESOURCE_NOT_FOUND' } };

      const jti = crypto.randomUUID();
      const expiresAt = verifiedGrant
        ? new Date(Math.min(Date.now() + 30 * 60 * 1000, new Date(verifiedGrant.expires_at).getTime())).toISOString()
        : new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const ip = (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : null) || req.ip || null;

      await client.query(
        `INSERT INTO user_sessions (
           jti, user_id, user_email, user_role, ip_address, user_agent,
           is_impersonation, impersonated_by_id, impersonated_by_email, impersonation_reason, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, $10::timestamptz)`,
        [jti, target.id, target.email, target.role, ip, req.headers['user-agent'] || '', req.user.id, req.user.email, String(reason).trim(), expiresAt]
      );

      const claims = {
        jti,
        ...(verifiedGrant ? { support_grant_id: verifiedGrant.id } : {}),
        impersonated_by: {
          id: req.user.id,
          email: req.user.email,
          full_name: req.user.full_name,
          role: req.user.role,
        },
        impersonation_reason: String(reason).trim(),
        finance_locked: true,
        allow_finance_impersonation: false,
      };

      const token = signToken(target, claims, '30m');

      await writeAuditLog(
        req,
        {
          action: 'support.impersonation_started',
          entityType: 'user_session',
          entityId: jti.slice(0, 8),
          templeId,
          newValue: {
            target_user: target.email,
            impersonated_by: req.user.email,
            reason: String(reason).trim(),
            support_grant_id: verifiedGrant?.id ?? null,
            finance_locked: true,
            expires_at: expiresAt,
          },
        },
        { client, rethrow: true }
      );

      return {
        status: 200,
        body: {
          token,
          expiresAt,
          finance_locked: true,
          support_grant_id: verifiedGrant?.id ?? null,
          user: {
            id: target.id,
            temple_id: target.temple_id,
            full_name: target.full_name,
            email: target.email,
            role: target.role,
            impersonated_by: claims.impersonated_by,
            impersonation_reason: String(reason).trim(),
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Active Platform Sessions & Revoke (never expose raw jti)
router.get('/sessions', requirePlatformPermission('Users', 'can_view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`
        SELECT id, user_id, user_email, user_role, ip_address, user_agent,
               is_impersonation, impersonated_by_id, impersonated_by_email, impersonation_reason,
               created_at, expires_at, revoked_at,
               LEFT(jti, 8) || '...' AS jti_preview
        FROM user_sessions
        WHERE revoked_at IS NULL AND expires_at > NOW()
        ORDER BY created_at DESC
        LIMIT 100
      `);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/sessions/:id/revoke', requirePlatformPermission('Users', 'can_edit'), async (req, res, next) => {
  try {
    const sid = Number(req.params.id);
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1
         RETURNING id, user_id, user_email, user_role, is_impersonation, revoked_at, expires_at,
                   LEFT(jti, 8) || '...' AS jti_preview`,
        [sid]
      );
      if (!rows[0]) return null;

      await writeAuditLog(
        req,
        {
          action: 'session.revoked',
          entityType: 'user_session',
          entityId: sid,
          newValue: { user_email: rows[0].user_email, jti_preview: rows[0].jti_preview },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Session not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
