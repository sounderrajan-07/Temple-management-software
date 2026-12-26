import express from 'express';
import { query } from '../db/pool.js';
import { requireAuth, enforceTenantScope, requireModule, requireAdminPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();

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
    if (!oldRes.rows[0]) return res.status(404).json({ error: 'Permission row not found' });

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
  try {
    const { role, is_active } = req.body;
    const oldRes = await query('SELECT id, temple_id, role, is_active FROM users WHERE id = $1', [req.params.id]);
    const target = oldRes.rows[0];
    if (!target) return res.status(404).json({ error: 'User not found' });

    if (req.user.role !== 'super_admin') {
      if (Number(target.temple_id) !== req.templeId || role === 'super_admin') {
        return res.status(403).json({ error: 'Cross-tenant or privilege escalation denied' });
      }
    }

    const { rows } = await query(
      `UPDATE users
       SET role = COALESCE($1, role),
           is_active = COALESCE($2, is_active)
       WHERE id = $3
       RETURNING id, temple_id, full_name, email, phone, role, preferred_language, is_active`,
      [role, is_active, req.params.id]
    );

    await writeAuditLog(req, {
      action: 'user.role_updated',
      entityType: 'user',
      entityId: rows[0].id,
      templeId: rows[0].temple_id,
      oldValue: target,
      newValue: { role: rows[0].role, is_active: rows[0].is_active },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
