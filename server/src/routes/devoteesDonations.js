import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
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
    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const devRes = await client.query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, templeId]);
      const devotee = devRes.rows[0];
      if (!devotee) return null;

      const bookingsRes = await client.query(
        `SELECT * FROM bookings
         WHERE temple_id = $1 AND (devotee_id = $2 OR devotee_phone = $3)
         ORDER BY booking_date DESC, id DESC`,
        [templeId, devotee.id, devotee.phone]
      );
      const donationsRes = await client.query(
        `SELECT * FROM donations
         WHERE temple_id = $1 AND (devotee_id = $2 OR donor_phone = $3)
         ORDER BY created_at DESC, id DESC`,
        [templeId, devotee.id, devotee.phone]
      );
      return { devotee, bookings: bookingsRes.rows, donations: donationsRes.rows };
    });
    if (!result) return res.status(404).json({ error: 'Devotee not found', code: 'RESOURCE_NOT_FOUND' });

    const { devotee, bookings, donations } = result;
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
    const {
      full_name, phone, email, gotra, nakshatra, rashi, area,
      preferred_language, tags, consent, family_members, occasions, notes, is_active,
    } = req.body || {};

    const pool = await getPgPool();
    const updated = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, templeId]);
      if (!oldRes.rows[0]) return null;

      const { rows } = await client.query(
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
      await writeAuditLog(
        req,
        {
          action: 'devotee.updated',
          entityType: 'devotee',
          entityId: String(req.params.id),
          templeId,
          oldValue: oldRes.rows[0],
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!updated) return res.status(404).json({ error: 'Devotee not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Merge duplicate devotees
router.post('/devotees/merge', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Devotees', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { primaryId, duplicateId } = req.body || {};
    if (!primaryId || !duplicateId || Number(primaryId) === Number(duplicateId)) {
      return res.status(400).json({ error: 'Valid primaryId and duplicateId required' });
    }
    const pool = await getPgPool();
    const merged = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const pRes = await client.query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [primaryId, templeId]);
      const dRes = await client.query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [duplicateId, templeId]);
      if (!pRes.rows[0] || !dRes.rows[0]) return null;

      const primary = pRes.rows[0];
      const dup = dRes.rows[0];

      await client.query(`UPDATE bookings SET devotee_id = $1 WHERE temple_id = $2 AND devotee_id = $3`, [primary.id, templeId, dup.id]);
      await client.query(`UPDATE donations SET devotee_id = $1 WHERE temple_id = $2 AND devotee_id = $3`, [primary.id, templeId, dup.id]);

      const mergedTags = Array.from(new Set([...(primary.tags || []), ...(dup.tags || [])]));
      const mergedFamily = [...(primary.family_members || []), ...(dup.family_members || [])];
      const mergedOccasions = [...(primary.occasions || []), ...(dup.occasions || [])];

      await client.query(
        `UPDATE devotees SET tags = $1::jsonb, family_members = $2::jsonb, occasions = $3::jsonb WHERE id = $4 AND temple_id = $5`,
        [JSON.stringify(mergedTags), JSON.stringify(mergedFamily), JSON.stringify(mergedOccasions), primary.id, templeId]
      );
      await client.query(
        `UPDATE devotees SET is_active = FALSE, notes = COALESCE(notes,'') || ' [Merged into #' || $1 || ']' WHERE id = $2 AND temple_id = $3`,
        [primary.id, dup.id, templeId]
      );

      await writeAuditLog(
        req,
        {
          action: 'devotee.merged',
          entityType: 'devotee',
          entityId: String(primary.id),
          templeId,
          oldValue: { duplicateId: dup.id },
          newValue: { primaryId: primary.id },
        },
        { client, rethrow: true }
      );
      return { merged: true, primaryId: primary.id, deactivatedId: dup.id };
    });
    if (!merged) return res.status(404).json({ error: 'Devotee record not found', code: 'RESOURCE_NOT_FOUND' });
    res.json(merged);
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

    const pool = await getPgPool();
    const { imported, errors } = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let count = 0;
      const errs = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        if (!r.full_name || !r.phone) {
          errs.push({ row: i + 1, reason: 'Missing full_name or phone' });
          continue;
        }
        await client.query(
          `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, area, preferred_language)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [templeId, String(r.full_name).trim(), String(r.phone).trim(), r.email || null, r.gotra || null, r.nakshatra || null, r.area || null, r.preferred_language || 'en']
        );
        count++;
      }
      return { imported: count, errors: errs };
    });
    res.json({ imported, errorCount: errors.length, errors });
  } catch (err) {
    next(err);
  }
});

// Upcoming Occasions (birthdays / anniversaries / thithi in next 30 days)
router.get('/devotees/occasions/upcoming', requireAuth, enforceTenantScope, requireAdminPermission('Devotees', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const resRows = await client.query(
        `SELECT id, full_name, phone, occasions FROM devotees WHERE temple_id = $1 AND is_active = TRUE`,
        [req.templeId]
      );
      return resRows.rows;
    });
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
    const pool = await getPgPool();
    const msg = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const dRes = await client.query(`SELECT * FROM devotees WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
      const d = dRes.rows[0];
      if (!d) return null;
      const preview = `Namaste ${d.full_name}! Warm wishes on ${title}. Book ${suggestedSeva} in your family Gotra (${d.gotra || 'Sanctum'}) for blessings.`;
      await client.query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'WhatsApp', 'occasion_greeting', $4, 'delivered')`,
        [req.templeId, d.full_name, String(d.phone || '').slice(0, 30), preview]
      );
      return preview;
    });
    if (!msg) return res.status(404).json({ error: 'Devotee not found', code: 'RESOURCE_NOT_FOUND' });
    res.json({ sent: true, preview: msg });
  } catch (err) {
    next(err);
  }
});

// Donations Summary, Category Reports, Sponsor Calendar, Recurring Plans & Top Donors
router.get('/donations/summary', requireAuth, enforceTenantScope, requireAdminPermission('Donations', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const byCategory = await client.query(
        `SELECT cause AS category, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND status = 'completed' GROUP BY cause ORDER BY total DESC`,
        [templeId]
      );
      const byMonth = await client.query(
        `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND status = 'completed' GROUP BY month ORDER BY month DESC LIMIT 6`,
        [templeId]
      );
      const sponsorDays = await client.query(
        `SELECT id, receipt_no, donor_name, cause, amount, sponsor_date, is_anonymous
         FROM donations WHERE temple_id = $1 AND status = 'completed' AND sponsor_date IS NOT NULL ORDER BY sponsor_date ASC`,
        [templeId]
      );
      const recurringRes = await client.query(
        `SELECT * FROM recurring_donations WHERE temple_id = $1 ORDER BY next_due_date ASC`,
        [templeId]
      );
      const templeRes = await client.query(`SELECT * FROM temples WHERE id = $1 LIMIT 1`, [templeId]);
      const topDonorsRes = await client.query(
        `SELECT donor_name, donor_phone, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE AND status = 'completed'
         GROUP BY donor_name, donor_phone ORDER BY total DESC LIMIT 10`,
        [templeId]
      );

      // Permission gate Top Donors to Finance/Admin approvers (tenant precedence)
      let canViewTopDonors = ['super_admin', 'platform_admin', 'temple_admin', 'accountant'].includes(req.user.role);
      if (!canViewTopDonors) {
        const pRes = await client.query(
          `SELECT rp.can_approve
           FROM role_permissions rp
           LEFT JOIN temples t ON t.id = $2
           WHERE rp.role_name = $1
             AND (rp.module IN ('Donations', 'Finance Ledger') OR rp.module_key IN ('donations', 'finance_ledger'))
             AND (
               (rp.temple_id = $2 AND $2 IS NOT NULL)
               OR (rp.organization_id = t.organization_id AND rp.temple_id IS NULL AND t.organization_id IS NOT NULL)
               OR (rp.organization_id IS NULL AND rp.temple_id IS NULL)
             )
           ORDER BY
             CASE
               WHEN rp.temple_id = $2 THEN 0
               WHEN rp.organization_id = t.organization_id AND rp.temple_id IS NULL THEN 1
               ELSE 2
             END ASC,
             rp.can_approve DESC
           LIMIT 1`,
          [req.user.role, templeId ? Number(templeId) : null]
        );
        canViewTopDonors = Boolean(pRes.rows[0]?.can_approve);
      }

      return {
        byCategory: byCategory.rows,
        byMonth: byMonth.rows,
        sponsorCalendar: sponsorDays.rows,
        recurringPlans: recurringRes.rows,
        temple: templeRes.rows[0] || null,
        topDonors: canViewTopDonors ? topDonorsRes.rows : null,
      };
    });

    const merged = data.temple ? buildMergedTempleSettings(data.temple) : null;
    res.json({
      byCategory: data.byCategory,
      byMonth: data.byMonth,
      sponsorCalendar: data.sponsorCalendar,
      recurringPlans: data.recurringPlans,
      topDonors: data.topDonors,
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
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO recurring_donations (temple_id, devotee_id, donor_name, donor_phone, cause, amount, frequency, next_due_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [req.templeId, devotee_id || null, donor_name, donor_phone || null, cause, Number(amount), frequency, next_due_date]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/donations/recurring/send-reminders', requireAuth, enforceTenantScope, blockFinanceDuringImpersonation, requireAdminPermission('Donations', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const pool = await getPgPool();
    const reminders = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const dueRes = await client.query(
        `SELECT * FROM recurring_donations WHERE temple_id = $1 AND status = 'active' AND next_due_date <= CURRENT_DATE`,
        [templeId]
      );
      const sent = [];
      for (const plan of dueRes.rows) {
        const msg = `Namaste ${plan.donor_name}! Reminder for your ${plan.frequency} ₹${plan.amount} offering toward ${plan.cause}.`;
        await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, $2, $3, 'WhatsApp', 'recurring_donation_reminder', $4, 'delivered')`,
          [templeId, plan.donor_name, String(plan.donor_phone || 'N/A').slice(0, 30), msg]
        );
        const interval = plan.frequency === 'yearly' ? '1 year' : plan.frequency === 'quarterly' ? '3 months' : '1 month';
        await client.query(
          `UPDATE recurring_donations SET last_reminded_at = NOW(), next_due_date = (next_due_date + $1::interval)::date WHERE id = $2 AND temple_id = $3`,
          [interval, plan.id, templeId]
        );
        sent.push({ id: plan.id, donor_name: plan.donor_name, amount: plan.amount });
      }
      return sent;
    });
    res.json({ sentCount: reminders.length, reminders });
  } catch (err) {
    next(err);
  }
});

export default router;
