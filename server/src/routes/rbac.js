import express from 'express';
import { query, getPgPool } from '../db/pool.js';
import {
  PLATFORM_ROLES,
  requireAuth,
  enforceTenantScope,
  requireModule,
  requireAdminPermission,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();

// Locked tenant-only role allowlist (SECURITY.md / temple_platform_plan.md).
// Note: users_role_check in schema.sql currently enforces a subset
// ('temple_admin', 'accountant', 'counter_staff', 'priest', 'devotee') —
// flag/expand constraint in DB migration when activating the 6 extra ops roles.
export const TENANT_ROLE_ALLOWLIST = new Set([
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
]);

const PLATFORM_ROLE_SET = new Set(PLATFORM_ROLES);

const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };

router.use(requireAuth, enforceTenantScope, requireModule('priest_staff'));

router.get('/permissions', requireAdminPermission('Settings & RBAC', 'view'), async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM role_permissions ORDER BY role_name, id`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/permissions/:id', requireAdminPermission('Settings & RBAC', 'edit'), async (req, res, next) => {
  try {
    const { can_view, can_create, can_edit, can_delete, can_approve } = req.body;
    const oldRes = await query('SELECT * FROM role_permissions WHERE id = $1', [req.params.id]);
    if (!oldRes.rows[0]) return res.status(404).json(NOT_FOUND_BODY);

    const { rows } = await query(
      `UPDATE role_permissions
       SET can_view = COALESCE($1, can_view),
           can_create = COALESCE($2, can_create),
           can_edit = COALESCE($3, can_edit),
           can_delete = COALESCE($4, can_delete),
           can_approve = COALESCE($5, can_approve)
       WHERE id = $6 RETURNING *`,
      [can_view, can_create, can_edit, can_delete, can_approve, req.params.id]
    );

    await writeAuditLog(req, {
      action: 'rbac.permission_updated',
      entityType: 'role_permission',
      entityId: rows[0].id,
      templeId: req.templeId,
      oldValue: oldRes.rows[0],
      newValue: rows[0],
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get('/users', requireAdminPermission('Settings & RBAC', 'view'), async (req, res, next) => {
  try {
    let sql = `SELECT id, temple_id, full_name, email, phone, role, preferred_language, is_active, created_at FROM users`;
    const params = [];
    if (req.user.role !== 'super_admin') {
      sql += ` WHERE temple_id = $1`;
      params.push(req.templeId);
    }
    sql += ` ORDER BY id ASC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/role', requireAdminPermission('Settings & RBAC', 'edit'), async (req, res, next) => {
  const { role, is_active } = req.body || {};

  // Reject any platform role assignment immediately (P0-1).
  if (role !== undefined && role !== null) {
    if (typeof role !== 'string' || !role.trim()) {
      return res.status(422).json({ error: 'Invalid tenant role', code: 'INVALID_TENANT_ROLE' });
    }
    const normalizedRole = role.trim();
    if (PLATFORM_ROLE_SET.has(normalizedRole) || normalizedRole.startsWith('platform_')) {
      return res.status(403).json({
        error: 'Platform role assignment is forbidden on tenant RBAC routes',
        code: 'FORBIDDEN_PLATFORM_ROLE',
      });
    }
    if (!TENANT_ROLE_ALLOWLIST.has(normalizedRole)) {
      return res.status(422).json({
        error: `Role "${normalizedRole}" is not in the allowed tenant role list`,
        code: 'INVALID_TENANT_ROLE',
      });
    }
  }

  if (is_active !== undefined && typeof is_active !== 'boolean') {
    return res.status(422).json({ error: 'is_active must be a boolean', code: 'INVALID_IS_ACTIVE' });
  }

  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(404).json(NOT_FOUND_BODY);
  }

  const pool = await getPgPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldRes = await client.query(
      'SELECT id, temple_id, role, is_active FROM users WHERE id = $1 FOR UPDATE',
      [targetId]
    );
    const target = oldRes.rows[0];

    // Uniform 404 masking: missing, cross-tenant, or platform users all return identical 404.
    if (
      !target ||
      Number(target.temple_id) !== Number(req.templeId) ||
      PLATFORM_ROLE_SET.has(target.role)
    ) {
      await client.query('ROLLBACK');
      return res.status(404).json(NOT_FOUND_BODY);
    }

    // Block self-role / self-status changes (escalation or lockout guard).
    if (Number(target.id) === Number(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        error: 'You cannot modify your own role or active status',
        code: 'SELF_ROLE_CHANGE_FORBIDDEN',
      });
    }

    const nextRole = role !== undefined && role !== null ? role.trim() : target.role;
    const nextActive = is_active !== undefined ? is_active : target.is_active;

    const { rows } = await client.query(
      `UPDATE users
       SET role = $1,
           is_active = $2
       WHERE id = $3 AND temple_id = $4
       RETURNING id, temple_id, full_name, email, phone, role, preferred_language, is_active`,
      [nextRole, nextActive, targetId, req.templeId]
    );

    // Revoke all active sessions & refresh tokens for the target user inside the same transaction.
    const revokedSessions = await client.query(
      `UPDATE user_sessions
       SET revoked_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [targetId]
    );
    await client.query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [targetId]
    );

    await writeAuditLog(
      req,
      {
        action: 'user.role_updated',
        entityType: 'user',
        entityId: rows[0].id,
        templeId: rows[0].temple_id,
        oldValue: { role: target.role, is_active: target.is_active },
        newValue: {
          role: rows[0].role,
          is_active: rows[0].is_active,
          revoked_sessions: revokedSessions.rowCount || 0,
        },
      },
      { client, rethrow: true }
    );

    await client.query('COMMIT');
    res.json(rows[0]);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve original error
    }
    if (err.code === '23514') {
      return res.status(422).json({
        error: 'Role is not yet permitted by database users_role_check constraint',
        code: 'ROLE_CONSTRAINT_MISMATCH',
      });
    }
    next(err);
  } finally {
    client.release();
  }
});

export default router;
