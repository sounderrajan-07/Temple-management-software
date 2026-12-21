import express from 'express';
import { query } from '../db/pool.js';
import { requirePlatformRole } from '../middleware/auth.js';
import { getTempleUsageAndLimits } from '../utils/templeConfig.js';

const router = express.Router();

// GET /api/super/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/dashboard', requirePlatformRole, async (req, res, next) => {
  try {
    const to = req.query.to || new Date().toISOString().slice(0, 10);
    const fromDefault = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const from = req.query.from || fromDefault;

    const [
      templesRes,
      pendingOldestRes,
      subsRes,
      paidInvRes,
      ticketsRes,
      verif24Res,
      trials3dRes,
      inactive30Res,
      regSeriesRes,
      collMonthlyRes,
      planDistRes,
      countryDistRes,
      topActiveRes,
      dormantRes,
    ] = await Promise.all([
      query(`SELECT id, name, status, verification_status, last_activity_at, created_at FROM temples`),
      query(`
        SELECT MIN(created_at) AS oldest_pending
        FROM temples
        WHERE verification_status = 'pending' OR status = 'pending'
      `),
      query(`
        SELECT id, temple_id, status, billing_cycle, amount, is_free_pilot, payment_failed, end_date
        FROM temple_subscriptions
      `),
      query(`
        SELECT amount, refund_amount, paid_at, created_at
        FROM platform_invoices
        WHERE status IN ('paid', 'refunded')
      `),
      query(`
        SELECT id, status, sla_due_at,
               (sla_due_at < NOW() AND status NOT IN ('resolved', 'closed')) AS is_sla_breached
        FROM support_tickets
      `),
      query(`
        SELECT COUNT(*)::int AS cnt
        FROM temples
        WHERE (verification_status = 'pending' OR status = 'pending')
          AND created_at < NOW() - INTERVAL '24 hours'
      `),
      query(`
        SELECT COUNT(*)::int AS cnt
        FROM temple_subscriptions
        WHERE status = 'trial' AND end_date IS NOT NULL
          AND end_date <= CURRENT_DATE + INTERVAL '3 days'
      `),
      query(`
        SELECT COUNT(*)::int AS cnt
        FROM temples
        WHERE status = 'verified'
          AND (last_activity_at IS NULL OR last_activity_at < NOW() - INTERVAL '30 days')
          AND created_at < NOW() - INTERVAL '30 days'
      `),
      query(
        `SELECT created_at::date AS day, COUNT(*)::int AS count
         FROM temples
         WHERE created_at::date >= $1::date AND created_at::date <= $2::date
         GROUP BY created_at::date
         ORDER BY day ASC`,
        [from, to]
      ),
      query(`
        SELECT TO_CHAR(COALESCE(paid_at, created_at), 'YYYY-MM') AS month,
               COALESCE(SUM(amount - refund_amount), 0)::numeric AS total
        FROM platform_invoices
        WHERE status IN ('paid', 'refunded')
        GROUP BY TO_CHAR(COALESCE(paid_at, created_at), 'YYYY-MM')
        ORDER BY month ASC
        LIMIT 12
      `),
      query(`
        SELECT COALESCE(sp.name, 'Unassigned') AS plan_name, COUNT(t.id)::int AS count
        FROM temples t
        LEFT JOIN subscription_plans sp ON sp.id = t.plan_id
        GROUP BY sp.name
        ORDER BY count DESC
      `),
      query(`
        SELECT COALESCE(NULLIF(country, ''), 'India') AS country, COUNT(*)::int AS count
        FROM temples
        GROUP BY COALESCE(NULLIF(country, ''), 'India')
        ORDER BY count DESC
      `),
      query(
        `SELECT t.id, t.name, t.city, t.last_activity_at,
                COUNT(b.id)::int AS bookings_count
         FROM temples t
         LEFT JOIN bookings b ON b.temple_id = t.id
           AND b.created_at::date >= $1::date AND b.created_at::date <= $2::date
         GROUP BY t.id, t.name, t.city, t.last_activity_at
         ORDER BY bookings_count DESC, t.last_activity_at DESC NULLS LAST
         LIMIT 5`,
        [from, to]
      ),
      query(`
        SELECT t.id, t.name, t.city, t.last_activity_at, t.created_at
        FROM temples t
        WHERE t.status = 'verified'
          AND (t.last_activity_at IS NULL OR t.last_activity_at < NOW() - INTERVAL '30 days')
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.temple_id = t.id AND b.created_at > NOW() - INTERVAL '30 days')
        ORDER BY t.created_at ASC
        LIMIT 5
      `),
    ]);

    const temples = templesRes.rows;
    const totalTemples = temples.length;
    const activeTemples = temples.filter((t) => t.status === 'verified').length;
    const inactiveTemples = temples.filter((t) => ['inactive', 'suspended', 'rejected', 'archived'].includes(t.status)).length;
    const pendingVerifications = temples.filter((t) => t.verification_status === 'pending' || t.status === 'pending').length;

    let oldestPendingHours = 0;
    if (pendingOldestRes.rows[0]?.oldest_pending) {
      oldestPendingHours = Math.max(
        0,
        Math.round((Date.now() - new Date(pendingOldestRes.rows[0].oldest_pending).getTime()) / 3600000)
      );
    }

    const subs = subsRes.rows;
    const mrr = Math.round(
      subs
        .filter((s) => s.status === 'active' && !s.is_free_pilot)
        .reduce((sum, s) => {
          const amt = Number(s.amount || 0);
          return sum + (s.billing_cycle === 'yearly' ? amt / 12 : amt);
        }, 0) * 100
    ) / 100;

    const nowMonth = new Date().toISOString().slice(0, 7);
    const collectionsThisMonth = paidInvRes.rows
      .filter((i) => i.paid_at && new Date(i.paid_at).toISOString().slice(0, 7) === nowMonth)
      .reduce((sum, i) => sum + (Number(i.amount || 0) - Number(i.refund_amount || 0)), 0);

    const subscriptionsByStatus = {
      active: subs.filter((s) => s.status === 'active').length,
      trial: subs.filter((s) => s.status === 'trial').length,
      grace: subs.filter((s) => s.status === 'grace').length,
      expired: subs.filter((s) => s.status === 'expired').length,
    };

    const churnCount = subs.filter((s) => ['cancelled', 'expired', 'suspended'].includes(s.status)).length;
    const failedPayments = subs.filter((s) => s.payment_failed).length;

    const tickets = ticketsRes.rows;
    const openTickets = tickets.filter((t) => !['resolved', 'closed'].includes(t.status)).length;
    const slaBreachedTickets = tickets.filter((t) => t.is_sla_breached).length;

    // Usage vs limits nearing cap (>=80%)
    const nearingCapTemples = [];
    for (const t of temples.filter((x) => x.status === 'verified').slice(0, 20)) {
      const info = await getTempleUsageAndLimits(t.id);
      if (!info) continue;
      const devPct = info.effectiveLimits.max_devotees > 0
        ? Math.round((info.usage.max_devotees / info.effectiveLimits.max_devotees) * 100)
        : 0;
      const bookPct = info.effectiveLimits.max_monthly_bookings > 0
        ? Math.round((info.usage.max_monthly_bookings / info.effectiveLimits.max_monthly_bookings) * 100)
        : 0;
      const maxPct = Math.max(devPct, bookPct);
      if (maxPct >= 80) {
        nearingCapTemples.push({
          id: t.id,
          name: t.name,
          maxPct,
          devotees: `${info.usage.max_devotees}/${info.effectiveLimits.max_devotees}`,
          monthlyBookings: `${info.usage.max_monthly_bookings}/${info.effectiveLimits.max_monthly_bookings}`,
        });
      }
    }

    res.json({
      range: { from, to },
      definitions: {
        totalTemples: 'All registered temples in PostgreSQL.',
        activeTemples: 'Temples with status = verified.',
        inactiveTemples: 'Temples in inactive, suspended, rejected, or archived status.',
        pendingVerifications: 'Temples awaiting verification review.',
        mrr: 'Sum of monthly-equivalent prices of active non-pilot subscriptions.',
        collectionsThisMonth: 'Net paid invoices (amount − refunds) in the current month.',
        subscriptions: 'Count of subscriptions by active, trial, grace, and expired status.',
        openTickets: 'Support tickets not yet resolved or closed.',
      },
      kpis: {
        totalTemples,
        activeTemples,
        inactiveTemples,
        pendingVerifications,
        oldestPendingHours,
        mrr,
        collectionsThisMonth,
        subscriptionsByStatus,
        openTickets,
        slaBreachedTickets,
      },
      actionQueue: [
        { key: 'verifications_24h', label: 'Verifications waiting >24h', count: verif24Res.rows[0].cnt, link: '/super/verification' },
        { key: 'trials_3d', label: 'Trials ending in 3 days', count: trials3dRes.rows[0].cnt, link: '/super/subscriptions?status=trial' },
        { key: 'grace_ending', label: 'Grace period active', count: subscriptionsByStatus.grace, link: '/super/subscriptions?status=grace' },
        { key: 'failed_payments', label: 'Failed payments', count: failedPayments, link: '/super/subscriptions?payment_failed=true' },
        { key: 'inactive_30d', label: 'Temples inactive 30+ days', count: inactive30Res.rows[0].cnt, link: '/super/temples?status=verified' },
        { key: 'tickets_breached', label: 'Tickets SLA breached', count: slaBreachedTickets, link: '/super/tickets?sla_breached=true' },
      ],
      charts: {
        registrationsSeries: regSeriesRes.rows,
        collectionsSeries: collMonthlyRes.rows.map((r) => ({ month: r.month, total: Number(r.total) })),
        planDistribution: planDistRes.rows,
        countryDistribution: countryDistRes.rows,
        churnCount,
      },
      health: {
        topActiveTemples: topActiveRes.rows,
        dormantTemples: dormantRes.rows,
        nearingCapTemples,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
