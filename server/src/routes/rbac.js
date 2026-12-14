import express from 'express';
import { query } from '../db/pool.js';

const router = express.Router();

router.get('/permissions', async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM role_permissions ORDER BY role_name, id`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/permissions/:id', async (req, res, next) => {
  try {
    const { can_view, can_create, can_edit, can_delete, can_approve } = req.body;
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
    if (!rows[0]) return res.status(404).json({ error: 'Permission row not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT id, temple_id, full_name, email, phone, role, preferred_language, is_active, created_at
       FROM users ORDER BY id ASC`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const { role, is_active } = req.body;
    const { rows } = await query(
      `UPDATE users
       SET role = COALESCE($1, role),
           is_active = COALESCE($2, is_active)
       WHERE id = $3
       RETURNING id, temple_id, full_name, email, phone, role, preferred_language, is_active`,
      [role, is_active, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
