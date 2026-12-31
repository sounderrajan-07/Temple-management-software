import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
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

router.get('/permissions', requireAdminPermission('Settings & RBAC', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      // Return effective matrix for caller's temple (temple override -> org default -> system default)
      // with zero duplicate rows for RolesPage.jsx.
      const r = await client.query(
        `SELECT DISTINCT ON (rp.role_name, rp.module) rp.*
         FROM role_permissions rp
         LEFT JOIN temples t ON t.id = $1
         WHERE (rp.temple_id = $1)
            OR (rp.organization_id = t.organization_id AND rp.temple_id IS NULL AND t.organization_id IS NOT NULL)
            OR (rp.organization_id IS NULL AND rp.temple_id IS NULL)
         ORDER BY
           rp.role_name ASC,
           rp.module ASC,
           CASE
             WHEN rp.temple_id = $1 THEN 0
             WHEN rp.organization_id = t.organization_id AND rp.temple_id IS NULL THEN 1
             ELSE 2
           END ASC`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/permissions/:id', requireAdminPermission('Settings & RBAC', 'edit'), async (req, res, next) => {
  const permId = Number(req.params.id);
  if (!Number.isInteger(permId) || permId <= 0) {
    return res.status(404).json(NOT_FOUND_BODY);
  }

  const { can_view, can_create, can_edit, can_delete, can_approve, can_export } = req.body || {};
  try {
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      // Plain SELECT (no FOR UPDATE) so system/org default rows (temple_id IS NULL) pass
      // p_role_permissions_select under NOBYPASSRLS without hitting p_role_permissions_write USING.
      const oldRes = await client.query('SELECT * FROM role_permissions WHERE id = $1', [permId]);
      const existing = oldRes.rows[0];
      if (!existing) {
        return { status: 404, body: NOT_FOUND_BODY };
      }

      // Uniform 404 masking: tenant callers cannot read/mutate another temple's override row.
      if (existing.temple_id !== null && Number(existing.temple_id) !== Number(req.templeId)) {
        return { status: 404, body: NOT_FOUND_BODY };
      }

      // Enforce accountant hybrid cut: cannot grant Settings & RBAC access.
      if (existing.role_name === 'accountant' && existing.module === 'Settings & RBAC') {
        const triesGrant = [can_view, can_create, can_edit, can_delete, can_approve, can_export].some((v) => v === true);
        if (triesGrant) {
          return {
            status: 403,
            body: {
              error: 'Accountant role cannot be granted Settings & RBAC permissions',
              code: 'ACCOUNTANT_RBAC_CUT',
            },
          };
        }
      }

      const nextView = can_view ?? existing.can_view;
      const nextCreate = can_create ?? existing.can_create;
      const nextEdit = can_edit ?? existing.can_edit;
      const nextDelete = can_delete ?? existing.can_delete;
      const nextApprove = can_approve ?? existing.can_approve;
      const nextExport = can_export ?? existing.can_export;

      let updatedRow;
      if (existing.temple_id !== null) {
        // Mutate this temple's own override row directly.
        const upd = await client.query(
          `UPDATE role_permissions
           SET can_view = $1, can_create = $2, can_edit = $3,
               can_delete = $4, can_approve = $5, can_export = $6
           WHERE id = $7 AND temple_id = $8
           RETURNING *`,
          [nextView, nextCreate, nextEdit, nextDelete, nextApprove, nextExport, permId, req.templeId]
        );
        updatedRow = upd.rows[0];
      } else {
        // Copy-on-write: NEVER mutate global system/org default rows in place.
        const tRes = await client.query(`SELECT organization_id FROM temples WHERE id = $1`, [req.templeId]);
        const orgId = tRes.rows[0]?.organization_id || null;
        const upsert = await client.query(
          `INSERT INTO role_permissions (
             organization_id, temple_id, role_name, module, module_key,
             can_view, can_create, can_edit, can_delete, can_approve, can_export
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (temple_id, role_name, module) WHERE temple_id IS NOT NULL
           DO UPDATE SET
             can_view = EXCLUDED.can_view,
             can_create = EXCLUDED.can_create,
             can_edit = EXCLUDED.can_edit,
             can_delete = EXCLUDED.can_delete,
             can_approve = EXCLUDED.can_approve,
             can_export = EXCLUDED.can_export
           RETURNING *`,
          [
            orgId,
            req.templeId,
            existing.role_name,
            existing.module,
            existing.module_key,
            nextView,
            nextCreate,
            nextEdit,
            nextDelete,
            nextApprove,
            nextExport,
          ]
        );
        updatedRow = upsert.rows[0];
      }

      await writeAuditLog(
        req,
        {
          action: 'rbac.permission_updated',
          entityType: 'role_permission',
          entityId: updatedRow.id,
          templeId: req.templeId,
          oldValue: existing,
          newValue: updatedRow,
        },
        { client, rethrow: true }
      );

      return { status: 200, body: updatedRow };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.get('/users', requireAdminPermission('Settings & RBAC', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT id, temple_id, full_name, email, phone, role, preferred_language, is_active, created_at FROM users`;
      const params = [];
      if (req.user.role !== 'super_admin') {
        sql += ` WHERE temple_id = $1`;
        params.push(req.templeId);
      }
      sql += ` ORDER BY id ASC`;
      const r = await client.query(sql, params);
      return r.rows;
    });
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

  try {
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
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
        return { status: 404, body: NOT_FOUND_BODY };
      }

      // Block self-role / self-status changes (escalation or lockout guard).
      if (Number(target.id) === Number(req.user.id)) {
        return {
          status: 403,
          body: {
            error: 'You cannot modify your own role or active status',
            code: 'SELF_ROLE_CHANGE_FORBIDDEN',
          },
        };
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

      return { status: 200, body: rows[0] };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    if (err.code === '23514') {
      return res.status(422).json({
        error: 'Role is not yet permitted by database users_role_check constraint',
        code: 'ROLE_CONSTRAINT_MISMATCH',
      });
    }
    next(err);
  }
});

export default router;
