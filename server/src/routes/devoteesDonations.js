import express from 'express';
import { query } from '../db/pool.js';
import {
  requireAuth,
  enforceTenantScope,
  requireAdminPermission,
  blockFinanceDuringImpersonation,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { buildMergedTempleSettings } from './adminSettings.js';

const router = express.Router();

// Devotee 360 profile + exact booking/donation history & totals
router.get('/devotees/:id/360', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const devRes = await query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, templeId]);
    const devotee = devRes.rows[0];
    if (!devotee) return res.status(404).json({ error: 'Devotee not found' });

    const [bookingsRes, donationsRes] = await Promise.all([
      query(
        `SELECT * FROM bookings
         WHERE temple_id = $1 AND (devotee_id = $2 OR devotee_phone = $3)
         ORDER BY booking_date DESC, id DESC`,
        [templeId, devotee.id, devotee.phone]
      ),
      query(
        `SELECT * FROM donations
         WHERE temple_id = $1 AND (devotee_id = $2 OR donor_phone = $3)
         ORDER BY created_at DESC, id DESC`,
        [templeId, devotee.id, devotee.phone]
      ),
    ]);

    const bookings = bookingsRes.rows;
    const donations = donationsRes.rows;
    const bookingsTotal = bookings
      .filter((b) => b.status !== 'cancelled')
      .reduce((sum, b) => sum + Number(b.amount || 0), 0);
    const donationsTotal = donations.reduce((sum, d) => sum + Number(d.amount || 0), 0);

    res.json({
      devotee,
      bookings,
      donations,
      totals: {
        bookingsCount: bookings.length,
        bookingsTotal,
        donationsCount: donations.length,
        donationsTotal,
        totalContributed: bookingsTotal + donationsTotal,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Update Devotee 360 fields (profile, family, occasions, tags, consent, area, is_active)
router.patch('/devotees/:id', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const oldRes = await query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, templeId]);
    if (!oldRes.rows[0]) return res.status(404).json({ error: 'Devotee not found' });

    const {
      full_name, phone, email, gotra, nakshatra, rashi, area,
      preferred_language, tags, consent, family_members, occasions, notes, is_active,
    } = req.body || {};

    const { rows } = await query(
      `UPDATE devotees SET
        full_name = COALESCE($1, full_name),
        phone = COALESCE($2, phone),
        email = COALESCE($3, email),
        gotra = COALESCE($4, gotra),
        nakshatra = COALESCE($5, nakshatra),
        rashi = COALESCE($6, rashi),
        area = COALESCE($7, area),
        preferred_language = COALESCE($8, preferred_language),
        tags = COALESCE($9::jsonb, tags),
        consent = COALESCE($10::jsonb, consent),
        family_members = COALESCE($11::jsonb, family_members),
        occasions = COALESCE($12::jsonb, occasions),
        notes = COALESCE($13, notes),
        is_active = COALESCE($14, is_active)
       WHERE id = $15 AND temple_id = $16 RETURNING *`,
      [
        full_name ?? null,
        phone ?? null,
        email ?? null,
        gotra ?? null,
        nakshatra ?? null,
        rashi ?? null,
        area ?? null,
        preferred_language ?? null,
        tags ? JSON.stringify(tags) : null,
        consent ? JSON.stringify(consent) : null,
        family_members ? JSON.stringify(family_members) : null,
        occasions ? JSON.stringify(occasions) : null,
        notes ?? null,
        typeof is_active === 'boolean' ? is_active : null,
        req.params.id,
        templeId,
      ]
    );
    await writeAuditLog(req, {
      action: 'devotee.updated',
      entityType: 'devotee',
      entityId: String(req.params.id),
      templeId,
      oldValue: oldRes.rows[0],
      newValue: rows[0],
    });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Merge duplicate devotees
router.post('/devotees/merge', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { primaryId, duplicateId } = req.body || {};
    if (!primaryId || !duplicateId || Number(primaryId) === Number(duplicateId)) {
      return res.status(400).json({ error: 'Valid primaryId and duplicateId required' });
    }
    const [pRes, dRes] = await Promise.all([
      query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [primaryId, templeId]),
      query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [duplicateId, templeId]),
    ]);
    if (!pRes.rows[0] || !dRes.rows[0]) return res.status(404).json({ error: 'Devotee record not found' });

    const primary = pRes.rows[0];
    const dup = dRes.rows[0];

    await query(`UPDATE bookings SET devotee_id = $1 WHERE temple_id = $2 AND devotee_id = $3`, [primary.id, templeId, dup.id]);
    await query(`UPDATE donations SET devotee_id = $1 WHERE temple_id = $2 AND devotee_id = $3`, [primary.id, templeId, dup.id]);

    const mergedTags = Array.from(new Set([...(primary.tags || []), ...(dup.tags || [])]));
    const mergedFamily = [...(primary.family_members || []), ...(dup.family_members || [])];
    const mergedOccasions = [...(primary.occasions || []), ...(dup.occasions || [])];

    await query(
      `UPDATE devotees SET tags = $1::jsonb, family_members = $2::jsonb, occasions = $3::jsonb WHERE id = $4`,
      [JSON.stringify(mergedTags), JSON.stringify(mergedFamily), JSON.stringify(mergedOccasions), primary.id]
    );
    await query(`UPDATE devotees SET is_active = FALSE, notes = COALESCE(notes,'') || ' [Merged into #' || $1 || ']' WHERE id = $2`, [primary.id, dup.id]);

    await writeAuditLog(req, {
      action: 'devotee.merged',
      entityType: 'devotee',
      entityId: String(primary.id),
      templeId,
      oldValue: { duplicateId: dup.id },
      newValue: { primaryId: primary.id },
    });
    res.json({ merged: true, primaryId: primary.id, deactivatedId: dup.id });
  } catch (err) {
    next(err);
  }
});

// CSV Import Devotees with validation & error report
router.post('/devotees/import', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'create'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { rows = [] } = req.body || {};
    if (!Array.isArray(rows)) return res.status(400).json({ error: 'rows array required' });

    let imported = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      if (!r.full_name || !r.phone) {
        errors.push({ row: i + 1, reason: 'Missing full_name or phone' });
        continue;
      }
      await query(
        `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, area, preferred_language)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [templeId, String(r.full_name).trim(), String(r.phone).trim(), r.email || null, r.gotra || null, r.nakshatra || null, r.area || null, r.preferred_language || 'en']
      );
      imported++;
    }
    res.json({ imported, errorCount: errors.length, errors });
  } catch (err) {
    next(err);
  }
});

// Upcoming Occasions (birthdays / anniversaries / thithi in next 30 days)
router.get('/devotees/occasions/upcoming', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'view'), async (req, res, next) => {
  try {
    const { rows } = await query(`SELECT id, full_name, phone, occasions FROM devotees WHERE temple_id = $1 AND is_active = TRUE`, [req.templeId]);
    const now = new Date();
    const upcoming = [];
    for (const d of rows) {
      const list = Array.isArray(d.occasions) ? d.occasions : [];
      for (const occ of list) {
        if (!occ?.date) continue;
        const parsed = new Date(occ.date);
        if (Number.isNaN(parsed.getTime())) continue;
        const nextOcc = new Date(now.getFullYear(), parsed.getMonth(), parsed.getDate());
        if (nextOcc < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
          nextOcc.setFullYear(now.getFullYear() + 1);
        }
        const diffDays = Math.round((nextOcc - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
        if (diffDays <= 30) {
          upcoming.push({ devotee_id: d.id, devotee_name: d.full_name, phone: d.phone, ...occ, daysAway: diffDays });
        }
      }
    }
    upcoming.sort((a, b) => a.daysAway - b.daysAway);
    res.json(upcoming);
  } catch (err) {
    next(err);
  }
});

router.post('/devotees/:id/occasion-remind', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'edit'), async (req, res, next) => {
  try {
    const { title = 'Special Occasion', suggestedSeva = 'Archana' } = req.body || {};
    const dRes = await query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
    const d = dRes.rows[0];
    if (!d) return res.status(404).json({ error: 'Devotee not found' });
    const msg = `Namaste ${d.full_name}! Warm wishes on ${title}. Book ${suggestedSeva} in your family Gotra (${d.gotra || 'Sanctum'}) for blessings.`;
    await query(
      `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
       VALUES ($1, $2, $3, 'WhatsApp', 'occasion_greeting', $4, 'delivered')`,
      [req.templeId, d.full_name, String(d.phone || '').slice(0, 30), msg]
    );
    res.json({ sent: true, preview: msg });
  } catch (err) {
    next(err);
  }
});

// Donations Summary, Category Reports, Sponsor Calendar, Recurring Plans & Top Donors
router.get('/donations/summary', requireAuth, enforceTenantScope, requireAdminPermission('Donations', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const [byCategory, byMonth, sponsorDays, recurringRes, templeRes, topDonorsRes] = await Promise.all([
      query(
        `SELECT cause AS category, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 GROUP BY cause ORDER BY total DESC`,
        [templeId]
      ),
      query(
        `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 GROUP BY month ORDER BY month DESC LIMIT 6`,
        [templeId]
      ),
      query(
        `SELECT id, receipt_no, donor_name, cause, amount, sponsor_date, is_anonymous
         FROM donations WHERE temple_id = $1 AND sponsor_date IS NOT NULL ORDER BY sponsor_date ASC`,
        [templeId]
      ),
      query(`SELECT * FROM recurring_donations WHERE temple_id = $1 ORDER BY next_due_date ASC`, [templeId]),
      query(`SELECT * FROM temples WHERE id = $1 LIMIT 1`, [templeId]),
      query(
        `SELECT donor_name, donor_phone, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE
         GROUP BY donor_name, donor_phone ORDER BY total DESC LIMIT 10`,
        [templeId]
      ),
    ]);

    // Permission gate Top Donors to Finance/Admin approvers
    let canViewTopDonors = ['super_admin', 'platform_admin', 'temple_admin', 'accountant'].includes(req.user.role);
    if (!canViewTopDonors) {
      const pRes = await query(
        `SELECT can_approve FROM role_permissions WHERE role_name = $1 AND module IN ('Donations', 'Finance Ledger') LIMIT 1`,
        [req.user.role]
      );
      canViewTopDonors = Boolean(pRes.rows[0]?.can_approve);
    }

    const merged = templeRes.rows[0] ? buildMergedTempleSettings(templeRes.rows[0]) : null;
    res.json({
      byCategory: byCategory.rows,
      byMonth: byMonth.rows,
      sponsorCalendar: sponsorDays.rows,
      recurringPlans: recurringRes.rows,
      topDonors: canViewTopDonors ? topDonorsRes.rows : null,
      receiptSettings: merged?.receipts_tax || {},
    });
  } catch (err) {
    next(err);
  }
});

router.post('/donations/recurring', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Donations', 'create'), async (req, res, next) => {
  try {
    const { devotee_id = null, donor_name, donor_phone, cause = 'Daily Annadhanam', amount, frequency = 'monthly', next_due_date } = req.body || {};
    if (!donor_name || !amount || !next_due_date) {
      return res.status(400).json({ error: 'Donor name, amount, and next due date are required' });
    }
    const { rows } = await query(
      `INSERT INTO recurring_donations (temple_id, devotee_id, donor_name, donor_phone, cause, amount, frequency, next_due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.templeId, devotee_id || null, donor_name, donor_phone || null, cause, Number(amount), frequency, next_due_date]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/donations/recurring/send-reminders', requireAuth, enforceTenantScope, requireAdminPermission('Donations', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const dueRes = await query(
      `SELECT * FROM recurring_donations WHERE temple_id = $1 AND status = 'active' AND next_due_date <= CURRENT_DATE`,
      [templeId]
    );
    const reminders = [];
    for (const plan of dueRes.rows) {
      const msg = `Namaste ${plan.donor_name}! Reminder for your ${plan.frequency} ₹${plan.amount} offering toward ${plan.cause}.`;
      await query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'WhatsApp', 'recurring_donation_reminder', $4, 'delivered')`,
        [templeId, plan.donor_name, String(plan.donor_phone || 'N/A').slice(0, 30), msg]
      );
      const interval = plan.frequency === 'yearly' ? '1 year' : plan.frequency === 'quarterly' ? '3 months' : '1 month';
      await query(
        `UPDATE recurring_donations SET last_reminded_at = NOW(), next_due_date = (next_due_date + $1::interval)::date WHERE id = $2`,
        [interval, plan.id]
      );
      reminders.push({ id: plan.id, donor_name: plan.donor_name, amount: plan.amount });
    }
    res.json({ sentCount: reminders.length, reminders });
  } catch (err) {
    next(err);
  }
});

export default router;
