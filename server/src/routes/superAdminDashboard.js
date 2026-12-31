import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requirePlatformRole } from '../middleware/auth.js';
import { getTempleUsageAndLimits } from '../utils/templeConfig.js';
import { getPlatformLiveTruth } from '../utils/liveTruth.js';

const router = express.Router();

// GET /api/super/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/dashboard', requirePlatformRole, async (req, res, next) => {
  try {
    const to = req.query.to || new Date().toISOString().slice(0, 10);
    const fromDefault = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const from = req.query.from || fromDefault;
    const pool = await getPgPool();

    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const templesRes = await client.query(`SELECT id, name, status, verification_status, last_activity_at, created_at FROM temples`);
      const pendingOldestRes = await client.query(`
        SELECT MIN(created_at) AS oldest_pending
        FROM temples
        WHERE verification_status = 'pending' OR status = 'pending'
      `);
      const subsRes = await client.query(`
        SELECT id, temple_id, status, billing_cycle, amount, is_free_pilot, payment_failed, end_date
        FROM temple_subscriptions
      `);
      const ticketsRes = await client.query(`
        SELECT id, status, sla_due_at,
               (sla_due_at < NOW() AND status NOT IN ('resolved', 'closed')) AS is_sla_breached
        FROM support_tickets
      `);
      const verif24Res = await client.query(`
        SELECT COUNT(*)::int AS cnt
        FROM temples
        WHERE (verification_status = 'pending' OR status = 'pending')
          AND created_at < NOW() - INTERVAL '24 hours'
      `);
      const trials3dRes = await client.query(`
        SELECT COUNT(*)::int AS cnt
        FROM temple_subscriptions
        WHERE status = 'trial' AND end_date IS NOT NULL
          AND end_date <= CURRENT_DATE + INTERVAL '3 days'
      `);
      const inactive30Res = await client.query(`
        SELECT COUNT(*)::int AS cnt
        FROM temples
        WHERE status = 'verified'
          AND (last_activity_at IS NULL OR last_activity_at < NOW() - INTERVAL '30 days')
          AND created_at < NOW() - INTERVAL '30 days'
      `);
      const regSeriesRes = await client.query(
        `SELECT created_at::date AS day, COUNT(*)::int AS count
         FROM temples
         WHERE created_at::date >= $1::date AND created_at::date <= $2::date
         GROUP BY created_at::date
         ORDER BY day ASC`,
        [from, to]
      );
      const collMonthlyRes = await client.query(`
        SELECT TO_CHAR(COALESCE(paid_at, created_at), 'YYYY-MM') AS month,
               COALESCE(SUM(amount - refund_amount), 0)::numeric AS total
        FROM platform_invoices
        WHERE status IN ('paid', 'refunded')
        GROUP BY TO_CHAR(COALESCE(paid_at, created_at), 'YYYY-MM')
        ORDER BY month ASC
        LIMIT 12
      `);
      const planDistRes = await client.query(`
        SELECT COALESCE(sp.name, 'Unassigned') AS plan_name, COUNT(t.id)::int AS count
        FROM temples t
        LEFT JOIN subscription_plans sp ON sp.id = t.plan_id
        GROUP BY sp.name
        ORDER BY count DESC
      `);
      const countryDistRes = await client.query(`
        SELECT COALESCE(NULLIF(country, ''), 'India') AS country, COUNT(*)::int AS count
        FROM temples
        GROUP BY COALESCE(NULLIF(country, ''), 'India')
        ORDER BY count DESC
      `);
      const topActiveRes = await client.query(
        `SELECT t.id, t.name, t.city, t.last_activity_at,
                COUNT(b.id)::int AS bookings_count
         FROM temples t
         LEFT JOIN bookings b ON b.temple_id = t.id
           AND b.created_at::date >= $1::date AND b.created_at::date <= $2::date
         GROUP BY t.id, t.name, t.city, t.last_activity_at
         ORDER BY bookings_count DESC, t.last_activity_at DESC NULLS LAST
         LIMIT 5`,
        [from, to]
      );
      const dormantRes = await client.query(`
        SELECT t.id, t.name, t.city, t.last_activity_at, t.created_at
        FROM temples t
        WHERE t.status = 'verified'
          AND (t.last_activity_at IS NULL OR t.last_activity_at < NOW() - INTERVAL '30 days')
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.temple_id = t.id AND b.created_at > NOW() - INTERVAL '30 days')
        ORDER BY t.created_at ASC
        LIMIT 5
      `);
      const platformTruth = await getPlatformLiveTruth({ client });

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
      const mrr = platformTruth.mrr;
      const collectionsThisMonth = platformTruth.collectionsThisMonth;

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
        const info = await getTempleUsageAndLimits(t.id, { client });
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

      return {
        computed_at: platformTruth.computed_at,
        range: { from, to },
        definitions: {
          ...platformTruth.definitions,
          totalTemples: 'All registered temples in PostgreSQL.',
          activeTemples: 'Temples with status = verified.',
          inactiveTemples: 'Temples in inactive, suspended, rejected, or archived status.',
          pendingVerifications: 'Temples awaiting verification review.',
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
          bookingVolume: platformTruth.bookingVolume,
          donationVolume: platformTruth.donationVolume,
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
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Phase 8: Temple Health Radar, Onboarding Concierge, Dunning Queue & Safety Centre
router.get('/command-radar', requirePlatformRole, async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const templesRes = await client.query(
        `SELECT t.id, t.name, t.city, t.state, t.status, t.verification_status, t.documents, t.last_activity_at, t.created_at,
                sp.name AS plan_name
         FROM temples t LEFT JOIN subscription_plans sp ON sp.id = t.plan_id ORDER BY t.id ASC`
      );
      const subsRes = await client.query(
        `SELECT ts.*, t.name AS temple_name, sp.name AS plan_name
         FROM temple_subscriptions ts
         JOIN temples t ON t.id = ts.temple_id
         LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
         ORDER BY ts.id DESC`
      );
      const bookings30Res = await client.query(
        `SELECT temple_id, COUNT(*)::int AS cnt
         FROM bookings
         WHERE created_at >= NOW() - INTERVAL '30 days'
         GROUP BY temple_id`
      );
      const impAuditRes = await client.query(
        `SELECT id, actor_email, action, entity_id, temple_id, new_value, created_at
         FROM audit_logs
         WHERE action IN ('support.impersonation_started', 'support.impersonation_ended')
         ORDER BY id DESC LIMIT 15`
      );
      const activeImpRes = await client.query(
        `SELECT id, jti, user_email, impersonated_by_email, impersonation_reason, expires_at, created_at
         FROM user_sessions
         WHERE is_impersonation = TRUE AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY id DESC LIMIT 10`
      );
      const users2faRes = await client.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE two_fa_enabled = TRUE)::int AS with_2fa
         FROM users WHERE role IN ('super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor')`
      );
      const integRes = await client.query(`SELECT value FROM platform_settings WHERE key = 'integrations' LIMIT 1`);

      const b30Map = {};
      for (const r of bookings30Res.rows) b30Map[r.temple_id] = r.cnt;

      const latestSubByTemple = {};
      for (const s of subsRes.rows) {
        if (!latestSubByTemple[s.temple_id]) latestSubByTemple[s.temple_id] = s;
      }

      const healthRadar = [];
      const onboardingChecklist = [];

      for (const t of templesRes.rows) {
        const sub = latestSubByTemple[t.id] || null;
        const b30 = b30Map[t.id] || 0;
        const lastAct = t.last_activity_at ? new Date(t.last_activity_at).getTime() : 0;
        const daysInactive = lastAct ? Math.floor((Date.now() - lastAct) / 86400000) : 999;

        let healthStatus = 'active';
        let reason = 'Healthy activity';
        if (t.status !== 'verified') {
          healthStatus = 'onboarding';
          reason = `Verification: ${t.verification_status || t.status}`;
        } else if (sub && (sub.payment_failed || ['grace', 'expired'].includes(sub.status))) {
          healthStatus = 'at_risk';
          reason = sub.payment_failed ? 'Payment failed' : `Subscription ${sub.status}`;
        } else if (daysInactive >= 30 && b30 === 0) {
          healthStatus = 'dormant';
          reason = `No activity/bookings for ${daysInactive >= 999 ? '30+' : daysInactive} days`;
        }

        const info = await getTempleUsageAndLimits(t.id, { client });
        const devPct = info?.effectiveLimits?.max_devotees > 0 ? Math.round((info.usage.max_devotees / info.effectiveLimits.max_devotees) * 100) : 0;
        const bookPct = info?.effectiveLimits?.max_monthly_bookings > 0 ? Math.round((info.usage.max_monthly_bookings / info.effectiveLimits.max_monthly_bookings) * 100) : 0;
        const usagePct = Math.max(devPct, bookPct);

        healthRadar.push({
          id: t.id,
          name: t.name,
          city: t.city,
          plan_name: t.plan_name || 'Unassigned',
          healthStatus,
          reason,
          usagePct,
          upsellFlag: usagePct >= 80,
          bookings30d: b30,
          subscriptionStatus: sub?.status || 'none',
        });

        if (t.status !== 'verified') {
          const docs = Array.isArray(t.documents) ? t.documents : [];
          onboardingChecklist.push({
            id: t.id,
            name: t.name,
            city: t.city,
            status: t.status,
            steps: {
              trustDeed: docs.length > 0,
              planAssigned: Boolean(t.plan_name),
              kycVerified: t.verification_status === 'verified',
            },
          });
        }
      }

      const dunningQueue = subsRes.rows.filter(
        (s) => s.payment_failed || ['grace', 'expired'].includes(s.status)
      );

      const integ = integRes.rows[0]?.value || {};
      const secretsStatus = {
        emailConfigured: Boolean(integ.email?.password_encrypted),
        smsConfigured: Boolean(integ.sms?.auth_token_encrypted),
        whatsappConfigured: Boolean(integ.whatsapp?.access_token_encrypted),
        billingConfigured: Boolean(integ.platform_billing?.secret_encrypted),
      };

      return {
        healthRadar,
        onboardingChecklist,
        dunningQueue,
        safetyCentre: {
          recentImpersonations: impAuditRes.rows,
          activeImpersonationSessions: activeImpRes.rows,
          twoFaStats: users2faRes.rows[0] || { total: 0, with_2fa: 0 },
          secretsStatus,
        },
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
