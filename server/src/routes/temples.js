import express from 'express';
import { query } from '../db/pool.js';

const router = express.Router();

// Super Admin Platform Overview
router.get('/super-admin/overview', async (_req, res, next) => {
  try {
    const [templesRes, bookingsRes, donationsRes, plansRes, pendingRes] = await Promise.all([
      query(`SELECT status, COUNT(*)::int AS count FROM temples GROUP BY status`),
      query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total FROM bookings`),
      query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total FROM donations`),
      query(`SELECT COUNT(*)::int AS count FROM subscription_plans`),
      query(`SELECT t.*, sp.name AS plan_name FROM temples t LEFT JOIN subscription_plans sp ON sp.id = t.plan_id WHERE t.status = 'pending' ORDER BY t.created_at DESC`),
    ]);

    const statusMap = {};
    for (const r of templesRes.rows) statusMap[r.status] = r.count;

    res.json({
      kpis: {
        totalTemples: Object.values(statusMap).reduce((a, b) => a + b, 0),
        verifiedTemples: statusMap.verified || 0,
        pendingVerification: statusMap.pending || 0,
        totalBookings: bookingsRes.rows[0].count,
        bookingVolume: Number(bookingsRes.rows[0].total),
        donationVolume: Number(donationsRes.rows[0].total),
        activePlans: plansRes.rows[0].count,
      },
      pendingTemples: pendingRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// List all temples
router.get('/temples', async (req, res, next) => {
  try {
    const { status } = req.query;
    let sql = `SELECT t.*, sp.name AS plan_name, sp.price_monthly
               FROM temples t LEFT JOIN subscription_plans sp ON sp.id = t.plan_id`;
    const params = [];
    if (status) {
      sql += ` WHERE t.status = $1`;
      params.push(status);
    }
    sql += ` ORDER BY t.id ASC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Verify or Reject temple
router.patch('/temples/:id/verify', async (req, res, next) => {
  try {
    const { status, verification_notes } = req.body;
    if (!['verified', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const { rows } = await query(
      `UPDATE temples
       SET status = $1,
           verification_notes = COALESCE($2, verification_notes),
           verified_at = CASE WHEN $1 = 'verified' THEN NOW() ELSE verified_at END
       WHERE id = $3 RETURNING *`,
      [status, verification_notes || null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Temple not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Assign subscription plan to temple
router.patch('/temples/:id/plan', async (req, res, next) => {
  try {
    const { plan_id } = req.body;
    const { rows } = await query(
      `UPDATE temples SET plan_id = $1 WHERE id = $2 RETURNING *`,
      [plan_id, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Temple not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Subscription Plans CRUD
router.get('/plans', async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM subscription_plans ORDER BY price_monthly ASC`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/plans/:id', async (req, res, next) => {
  try {
    const { price_monthly, price_yearly, tagline, is_popular } = req.body;
    const { rows } = await query(
      `UPDATE subscription_plans
       SET price_monthly = COALESCE($1, price_monthly),
           price_yearly = COALESCE($2, price_yearly),
           tagline = COALESCE($3, tagline),
           is_popular = COALESCE($4, is_popular)
       WHERE id = $5 RETURNING *`,
      [price_monthly, price_yearly, tagline, is_popular, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Plan not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
