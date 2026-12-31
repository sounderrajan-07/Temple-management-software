import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import {
  PLATFORM_ROLES,
  requireAuth,
  enforceTenantScope,
  requireModule,
  requireAdminPermission,
  blockFinanceDuringImpersonation,
} from '../middleware/auth.js';

const router = express.Router();

// Festivals with live collected donations + expenses + registration count
router.get('/ops/festivals', requireAuth, enforceTenantScope, requireModule('festivals'), requireAdminPermission('Festivals', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT f.*,
                COALESCE((
                  SELECT SUM(d.amount) FROM donations d
                  WHERE d.temple_id = f.temple_id AND d.status = 'completed'
                    AND (d.festival_id = f.id OR LOWER(d.cause) LIKE '%' || LOWER(SPLIT_PART(f.title, ' ', 1)) || '%')
                ), 0)::numeric AS collected,
                COALESCE((
                  SELECT SUM(l.amount) FROM ledger_entries l
                  WHERE l.temple_id = f.temple_id AND l.entry_type = 'expense'
                    AND l.status NOT IN ('pending_approval', 'rejected', 'reversed')
                    AND (l.festival_id = f.id OR LOWER(l.description) LIKE '%' || LOWER(SPLIT_PART(f.title, ' ', 1)) || '%')
                ), 0)::numeric AS expenses
         FROM festivals f
         WHERE f.temple_id = $1
         ORDER BY f.festival_date ASC`,
        [templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/ops/festivals/:id', requireAuth, enforceTenantScope, requireModule('festivals'), requireAdminPermission('Festivals', 'edit'), async (req, res, next) => {
  try {
    const festivalId = Number(req.params.id);
    if (!Number.isInteger(festivalId) || festivalId <= 0) {
      return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { title, budget, capacity, poster_url, published, status, schedule, sponsorships, volunteer_duties } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE festivals SET
          title = COALESCE($1, title),
          budget = COALESCE($2, budget),
          capacity = COALESCE($3, capacity),
          poster_url = COALESCE($4, poster_url),
          published = COALESCE($5, published),
          status = COALESCE($6, status),
          schedule = COALESCE($7::jsonb, schedule),
          sponsorships = COALESCE($8::jsonb, sponsorships),
          volunteer_duties = COALESCE($9::jsonb, volunteer_duties)
         WHERE id = $10 AND temple_id = $11 RETURNING *`,
        [
          title ?? null,
          budget !== undefined ? Number(budget) : null,
          capacity !== undefined ? Number(capacity) : null,
          poster_url ?? null,
          typeof published === 'boolean' ? published : null,
          status ?? null,
          schedule ? JSON.stringify(schedule) : null,
          sponsorships ? JSON.stringify(sponsorships) : null,
          volunteer_duties ? JSON.stringify(volunteer_duties) : null,
          festivalId,
          req.templeId,
        ]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

const FEST_SERVER_DERIVED_FIELDS = [
  'amount',
  'total_amount',
  'totalAmount',
  'unit_price',
  'unitPrice',
  'price',
  'tax_amount',
  'taxAmount',
  'discount_amount',
  'discountAmount',
  'paid_amount',
  'paidAmount',
];

const FEST_ALLOWED_STAFF_ROLES = new Set([
  'temple_admin',
  'accountant',
  'counter_staff',
  'event_lead',
  'priest_coordinator',
  'volunteer',
]);

router.post('/ops/festivals/:id/register', requireAuth, blockFinanceDuringImpersonation, async (req, res, next) => {
  const forbiddenFields = FEST_SERVER_DERIVED_FIELDS.filter(
    (field) =>
      req.body &&
      Object.prototype.hasOwnProperty.call(req.body, field) &&
      req.body[field] !== undefined &&
      req.body[field] !== null
  );
  if (forbiddenFields.length > 0) {
    return res.status(422).json({
      error: `Pricing and financial totals are computed server-side: ${forbiddenFields.join(', ')}`,
      code: 'SERVER_DERIVED_FIELD',
    });
  }

  const role = req.user.role;
  if (PLATFORM_ROLES.includes(role) && !req.user.impersonated_by) {
    return res.status(403).json({
      error: 'Direct platform writes to tenant routes are forbidden. Use an approved support grant.',
      code: 'PLATFORM_DIRECT_WRITE_FORBIDDEN',
    });
  }
  const isDevotee = role === 'devotee';
  if (!isDevotee && !FEST_ALLOWED_STAFF_ROLES.has(role)) {
    return res.status(403).json({ error: 'Insufficient permissions to register for festival' });
  }

  const { devotee_name, devotee_phone, members_count = 1 } = req.body || {};
  if (!devotee_name || !devotee_phone) {
    return res.status(400).json({ error: 'Devotee name and phone required' });
  }

  const bodyTempleId = req.body?.temple_id !== undefined ? Number(req.body.temple_id) : null;
  const temple_id = isDevotee
    ? Number(bodyTempleId || req.user.temple_id || 1)
    : Number(req.user.temple_id);

  if (!isDevotee && bodyTempleId !== null && bodyTempleId !== temple_id) {
    return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
  }

  const festivalId = Number(req.params.id);
  if (!Number.isInteger(festivalId) || festivalId <= 0 || !Number.isInteger(temple_id) || temple_id <= 0) {
    return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
  }

  const count = Number(members_count);
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    return res.status(422).json({ error: 'members_count must be an integer between 1 and 100' });
  }

  const pool = await getPgPool();
  try {
    let orgId = req.organizationId ?? req.user.organization_id ?? null;
    if (isDevotee) {
      const metaRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [temple_id]);
      const meta = metaRes.rows[0];
      if (!meta || !['verified', 'suspended'].includes(meta.status)) {
        return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
      }
      orgId = meta.organization_id;
    }

    const result = await withTenantContext(
      pool,
      tenantContextFromReq(req, { templeId: temple_id, orgId }),
      async (client) => {
        // Plain SELECT for existence/404; atomic row lock + capacity check happen inside
        // SECURITY DEFINER `increment_festival_registered_count` (devotee lacks direct UPDATE RLS).
        const fRes = await client.query(
          `SELECT * FROM festivals WHERE id = $1 AND temple_id = $2`,
          [festivalId, temple_id]
        );
        const fest = fRes.rows[0];
        if (!fest) {
          return { status: 404, body: { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' } };
        }

        if (Number(fest.registered_count || 0) + count > Number(fest.capacity || 500)) {
          return { status: 409, body: { error: 'Festival registration capacity reached.' } };
        }

        const incRes = await client.query(
          `SELECT public.increment_festival_registered_count($1, $2, $3) AS registered_count`,
          [fest.id, temple_id, count]
        );
        if (incRes.rows[0]?.registered_count === null || incRes.rows[0]?.registered_count === undefined) {
          return { status: 409, body: { error: 'Festival registration capacity reached.' } };
        }
        const { rows } = await client.query(
          `INSERT INTO festival_registrations (temple_id, festival_id, devotee_name, devotee_phone, members_count)
           VALUES ($1,$2,$3,$4,$5) RETURNING *`,
          [temple_id, fest.id, devotee_name, devotee_phone, count]
        );
        return { status: 201, body: rows[0] };
      }
    );
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Priests & Staff Roster / Attendance / Leave (domain permission: 'Priest Roster', off 'Settings & RBAC')
router.get('/ops/staff-roster', requireAuth, enforceTenantScope, requireModule('priest_staff'), requireAdminPermission('Priest Roster', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const usersRes = await client.query(
        `SELECT id, full_name, email, phone, role, is_active FROM users WHERE temple_id = $1 AND role != 'devotee' ORDER BY id ASC`,
        [templeId]
      );
      const rosterRes = await client.query(
        `SELECT * FROM staff_schedules_leaves WHERE temple_id = $1 ORDER BY shift_date DESC, id DESC LIMIT 40`,
        [templeId]
      );
      const assignedBookings = await client.query(
        `SELECT id, booking_code, service_name, booking_date, time_slot, priest_name, status FROM bookings WHERE temple_id = $1 AND status != 'cancelled' ORDER BY booking_date DESC, id DESC LIMIT 20`,
        [templeId]
      );
      return {
        staff: usersRes.rows,
        roster: rosterRes.rows,
        assignedBookings: assignedBookings.rows,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/ops/staff-roster', requireAuth, enforceTenantScope, requireModule('priest_staff'), requireAdminPermission('Priest Roster', 'edit'), async (req, res, next) => {
  try {
    const { staff_name, role_type = 'priest', department = 'Sanctum', specialization = '', shift_date, shift_slot, duty_note = '', leave_status = 'on_duty', attendance = 'present' } = req.body || {};
    if (!staff_name) return res.status(400).json({ error: 'Staff name is required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO staff_schedules_leaves (temple_id, staff_name, role_type, department, specialization, shift_date, shift_slot, duty_note, leave_status, attendance)
         VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, CURRENT_DATE),$7,$8,$9,$10) RETURNING *`,
        [req.templeId, staff_name, role_type, department, specialization, shift_date || null, shift_slot || 'Morning (06:00 - 12:30)', duty_note, leave_status, attendance]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.patch('/ops/staff-roster/:id/leave', requireAuth, enforceTenantScope, requireModule('priest_staff'), requireAdminPermission('Priest Roster', 'approve'), async (req, res, next) => {
  try {
    const rosterId = Number(req.params.id);
    if (!Number.isInteger(rosterId) || rosterId <= 0) {
      return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { leave_status } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE staff_schedules_leaves SET leave_status = $1 WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [leave_status, rosterId, req.templeId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Annadhanam Operations
router.get('/ops/annadhanam', requireAuth, enforceTenantScope, requireModule('annadhanam'), requireAdminPermission('Overview', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const logsRes = await client.query(
        `SELECT * FROM annadhanam_logs WHERE temple_id = $1 ORDER BY service_date DESC, id DESC`,
        [templeId]
      );
      const sponsorsRes = await client.query(
        `SELECT id, receipt_no, donor_name, amount, sponsor_date FROM donations
         WHERE temple_id = $1 AND status = 'completed' AND LOWER(cause) LIKE '%annadhanam%' ORDER BY created_at DESC LIMIT 15`,
        [templeId]
      );
      const totalMeals = logsRes.rows.reduce((s, r) => s + Number(r.meal_count || 0), 0);
      return { logs: logsRes.rows, sponsors: sponsorsRes.rows, totalMeals };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/ops/annadhanam', requireAuth, enforceTenantScope, requireModule('annadhanam'), requireAdminPermission('Donations', 'create'), async (req, res, next) => {
  try {
    const { service_date, session_name = 'Midday Annadhanam', meal_count = 100, sponsor_name = '', volunteers = '', inventory_used = '', notes = '' } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO annadhanam_logs (temple_id, service_date, session_name, meal_count, sponsor_name, volunteers, inventory_used, notes)
         VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7, $8) RETURNING *`,
        [req.templeId, service_date || null, session_name, Number(meal_count || 0), sponsor_name, volunteers, inventory_used, notes]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// Inventory & Assets
router.get('/ops/inventory', requireAuth, enforceTenantScope, requireModule('inventory'), requireAdminPermission('Inventory', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const itemsRes = await client.query(
        `SELECT * FROM inventory_items WHERE temple_id = $1 ORDER BY (quantity <= min_threshold) DESC, id ASC`,
        [templeId]
      );
      const movRes = await client.query(
        `SELECT m.*, i.name AS item_name, i.unit
         FROM inventory_movements m
         JOIN inventory_items i ON i.id = m.item_id
         WHERE m.temple_id = $1 ORDER BY m.id DESC LIMIT 30`,
        [templeId]
      );
      const lowStockCount = itemsRes.rows.filter((i) => i.item_type === 'consumable' && Number(i.quantity) <= Number(i.min_threshold)).length;
      return { items: itemsRes.rows, movements: movRes.rows, lowStockCount };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/ops/inventory', requireAuth, enforceTenantScope, requireModule('inventory'), requireAdminPermission('Inventory', 'edit'), async (req, res, next) => {
  try {
    const { name, category = 'Pooja Samagri', unit = 'kg', quantity = 0, min_threshold = 10, vendor_name = '', item_type = 'consumable', next_maintenance_date = null } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Item name is required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO inventory_items (temple_id, name, category, unit, quantity, min_threshold, vendor_name, item_type, next_maintenance_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [req.templeId, name, category, unit, Number(quantity || 0), Number(min_threshold || 10), vendor_name, item_type, next_maintenance_date || null]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/ops/inventory/:id/move', requireAuth, enforceTenantScope, requireModule('inventory'), requireAdminPermission('Inventory', 'edit'), async (req, res, next) => {
  try {
    const { movement_type = 'out', quantity, reason = '' } = req.body || {};
    const qty = Number(quantity || 0);
    if (!qty || qty < 0) return res.status(400).json({ error: 'Valid positive quantity required' });

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const itemRes = await client.query(
        `SELECT * FROM inventory_items WHERE id = $1 AND temple_id = $2`,
        [req.params.id, req.templeId]
      );
      const item = itemRes.rows[0];
      if (!item) return null;

      let nextQty = Number(item.quantity);
      if (movement_type === 'in') nextQty += qty;
      else if (movement_type === 'out') nextQty = Math.max(0, nextQty - qty);
      else nextQty = qty;

      const updatedRes = await client.query(
        `UPDATE inventory_items SET quantity = $1 WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [nextQty, item.id, req.templeId]
      );
      await client.query(
        `INSERT INTO inventory_movements (temple_id, item_id, movement_type, quantity, reason, actor_email)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [req.templeId, item.id, movement_type, qty, reason, req.user.email]
      );

      const updated = updatedRes.rows[0];
      const isLowStock = updated.item_type === 'consumable' && Number(updated.quantity) <= Number(updated.min_threshold);
      if (isLowStock) {
        await client.query(
          `INSERT INTO admin_notifications (temple_id, type, title, body, link)
           VALUES ($1, 'low_stock', $2, $3, '/admin/inventory')`,
          [req.templeId, `Low Stock: ${updated.name}`, `Remaining ${updated.quantity} ${updated.unit} (threshold ${updated.min_threshold})`]
        );
      }
      return { item: updated, isLowStock };
    });
    if (!result) return res.status(404).json({ error: 'Item not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Unified Reports Centre & Saved Presets / Scheduled Email Reports
router.get('/reports/centre', requireAuth, enforceTenantScope, requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const from = req.query.from || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const to = req.query.to || new Date().toISOString().slice(0, 10);

    const pool = await getPgPool();
    const report = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const bookingsRes = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM bookings WHERE temple_id = $1 AND booking_date BETWEEN $2::date AND $3::date AND status != 'cancelled'`,
        [templeId, from, to]
      );
      const donationsRes = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND status = 'completed' AND created_at::date BETWEEN $2::date AND $3::date`,
        [templeId, from, to]
      );
      const ledgerRes = await client.query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total
         FROM ledger_entries WHERE temple_id = $1 AND entry_date BETWEEN $2::date AND $3::date AND status NOT IN ('pending_approval','rejected','reversed')
         GROUP BY entry_type`,
        [templeId, from, to]
      );
      const annadhanamRes = await client.query(
        `SELECT COALESCE(SUM(meal_count),0)::int AS meals, COUNT(*)::int AS sessions
         FROM annadhanam_logs WHERE temple_id = $1 AND service_date BETWEEN $2::date AND $3::date`,
        [templeId, from, to]
      );
      const invRes = await client.query(
        `SELECT COUNT(*)::int AS total_items,
                SUM(CASE WHEN item_type = 'consumable' AND quantity <= min_threshold THEN 1 ELSE 0 END)::int AS low_stock
         FROM inventory_items WHERE temple_id = $1`,
        [templeId]
      );

      let income = 0;
      let expense = 0;
      for (const r of ledgerRes.rows) {
        if (r.entry_type === 'income') income += Number(r.total);
        else expense += Number(r.total);
      }

      return {
        from,
        to,
        bookings: bookingsRes.rows[0],
        donations: donationsRes.rows[0],
        finance: { income, expense, net: income - expense },
        annadhanam: annadhanamRes.rows[0],
        inventory: invRes.rows[0],
      };
    });

    res.json(report);
  } catch (err) {
    next(err);
  }
});

router.get('/reports/presets', requireAuth, enforceTenantScope, requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`SELECT * FROM saved_report_schedules WHERE temple_id = $1 ORDER BY id DESC`, [req.templeId]);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/reports/presets', requireAuth, enforceTenantScope, requireAdminPermission('Finance Ledger', 'create'), async (req, res, next) => {
  try {
    const { name, report_type = 'daily_collection', filters = {}, schedule_cron = 'none', recipient_email = '' } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Preset name required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO saved_report_schedules (temple_id, name, report_type, filters, schedule_cron, recipient_email)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6) RETURNING *`,
        [req.templeId, name, report_type, JSON.stringify(filters), schedule_cron, recipient_email || null]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
