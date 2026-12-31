import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth, enforceTenantScope, requireRoles } from '../middleware/auth.js';

const router = express.Router();

const PRIEST_ROLES = ['priest', 'priest_coordinator', 'temple_admin'];
const COUNTER_ROLES = ['counter_staff', 'accountant', 'temple_admin'];

const FORBIDDEN_PII_FIELDS = new Set([
  'devotee_phone',
  'phone',
  'mobile',
  'devotee_email',
  'email',
  'address',
  'pan',
  'pan_number',
  'amount',
  'total_amount',
  'paid_amount',
  'discount_amount',
  'refund_amount',
  'payment_mode',
  'payment_split',
]);

function stripSankalpamPii(record) {
  if (!record || typeof record !== 'object') return record;
  const clean = {};
  for (const [key, val] of Object.entries(record)) {
    if (FORBIDDEN_PII_FIELDS.has(key)) continue;
    clean[key] = val;
  }
  return clean;
}

// Counter Staff Shift Home
router.get('/counter/home', requireAuth, enforceTenantScope, requireRoles(...COUNTER_ROLES), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const todayBookingsRes = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::numeric AS total
         FROM bookings
         WHERE temple_id = $1 AND booking_date = CURRENT_DATE AND status != 'cancelled'`,
        [templeId]
      );
      const modesRes = await client.query(
        `SELECT payment_mode, COALESCE(SUM(amount), 0)::numeric AS total, COUNT(*)::int AS count
         FROM bookings
         WHERE temple_id = $1 AND booking_date = CURRENT_DATE AND status != 'cancelled'
         GROUP BY payment_mode`,
        [templeId]
      );
      const dayCloseRes = await client.query(
        `SELECT * FROM counter_day_closes WHERE temple_id = $1 AND close_date = CURRENT_DATE ORDER BY id DESC LIMIT 1`,
        [templeId]
      );
      const servicesRes = await client.query(
        `SELECT * FROM poojas_services WHERE temple_id = $1 AND is_active = TRUE ORDER BY id ASC`,
        [templeId]
      );
      const darshanRes = await client.query(
        `SELECT * FROM live_darshan_updates WHERE temple_id = $1 LIMIT 1`,
        [templeId]
      );
      const pendingExceptionsRes = await client.query(
        `SELECT COUNT(*)::int AS count FROM counter_day_closes WHERE temple_id = $1 AND status = 'pending_approval'`,
        [templeId]
      );

      return {
        shiftSummary: {
          todayBookings: todayBookingsRes.rows[0]?.count || 0,
          todayRevenue: Number(todayBookingsRes.rows[0]?.total || 0),
          byMode: modesRes.rows,
          dayClose: dayCloseRes.rows[0] || null,
          pendingExceptions: pendingExceptionsRes.rows[0]?.count || 0,
        },
        services: servicesRes.rows,
        darshan: darshanRes.rows[0] || null,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Priest Today & Week Sanctum Home (least-privilege: NO PII phone/email/address/PAN or finance totals)
router.get('/priest/home', requireAuth, enforceTenantScope, requireRoles(...PRIEST_ROLES), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const range = req.query.range === 'week' ? 'week' : 'today';
    const dateCond =
      range === 'week'
        ? `booking_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '6 days'`
        : `booking_date = CURRENT_DATE`;

    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const poojasRes = await client.query(
        `SELECT id, booking_code, service_name, devotee_name, gotra, nakshatra, family_members, booking_date, time_slot,
                quantity, priest_name, status, sanctum_status, prep_checklist, sankalpa_notes
         FROM bookings
         WHERE temple_id = $1 AND ${dateCond} AND status != 'cancelled'
         ORDER BY booking_date ASC, time_slot ASC, id ASC`,
        [templeId]
      );
      const queriesRes = await client.query(
        `SELECT id, devotee_name, category, subject, message, status, reply_text, created_at
         FROM seva_messages
         WHERE temple_id = $1 AND status = 'open'
         ORDER BY created_at DESC LIMIT 10`,
        [templeId]
      );
      const rosterRes = await client.query(
        `SELECT id, temple_id, staff_name, role_type, department, specialization, shift_date, shift_slot,
                duty_note, leave_status, attendance
         FROM staff_schedules_leaves
         WHERE temple_id = $1 AND shift_date >= CURRENT_DATE - INTERVAL '1 day'
         ORDER BY shift_date ASC LIMIT 15`,
        [templeId]
      );
      const priestsRes = await client.query(
        `SELECT id, full_name FROM users WHERE temple_id = $1 AND role = 'priest' AND is_active = TRUE ORDER BY id ASC`,
        [templeId]
      );

      return {
        range,
        poojas: poojasRes.rows.map(stripSankalpamPii),
        openQueries: queriesRes.rows.map(stripSankalpamPii),
        roster: rosterRes.rows.map(stripSankalpamPii),
        substitutePriests: priestsRes.rows,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Priest Start / Complete / Prep Checklist Update
router.patch('/priest/bookings/:id/sanctum-status', requireAuth, enforceTenantScope, requireRoles(...PRIEST_ROLES), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { sanctum_status, prep_checklist } = req.body || {};
    const valid = ['queued', 'in_progress', 'completed'];
    if (sanctum_status && !valid.includes(sanctum_status)) {
      return res.status(400).json({ error: 'Invalid sanctum_status' });
    }
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE bookings
         SET sanctum_status = COALESCE($1, sanctum_status),
             prep_checklist = COALESCE($2::jsonb, prep_checklist),
             status = CASE WHEN $1 = 'completed' THEN 'completed' ELSE status END
         WHERE id = $3 AND temple_id = $4
         RETURNING id, booking_code, service_name, status, sanctum_status, prep_checklist`,
        [sanctum_status || null, prep_checklist ? JSON.stringify(prep_checklist) : null, bookingId, req.templeId]
      );
      return rows[0] || null;
    });
    if (!row) return res.status(404).json({ error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Priest Leave / Substitution Request
router.post('/priest/leave', requireAuth, enforceTenantScope, requireRoles(...PRIEST_ROLES), async (req, res, next) => {
  try {
    const { shift_date, shift_slot = 'Morning (06:00 - 12:30)', substitute_name = '', reason = '' } = req.body || {};
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO staff_schedules_leaves (temple_id, staff_name, role_type, department, shift_date, shift_slot, duty_note, leave_status, attendance)
         VALUES ($1, $2, 'priest', 'Sanctum', COALESCE($3::date, CURRENT_DATE), $4, $5, 'leave_requested', 'leave')
         RETURNING *`,
        [req.templeId, req.user.full_name, shift_date || null, shift_slot, `Substitute: ${substitute_name || 'TBD'} • ${reason}`]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
