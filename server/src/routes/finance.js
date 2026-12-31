import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import {
  requireAuth,
  enforceTenantScope,
  requireModule,
  requireAdminPermission,
  blockFinanceDuringImpersonation,
} from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();

router.use(requireAuth, enforceTenantScope, requireModule('finance'));

async function withFinanceTx(req, fn) {
  const pool = await getPgPool();
  return withTenantContext(pool, tenantContextFromReq(req), fn);
}

// Approve pending_approval expense (maker-checker)
router.post('/ledger/:id/approve', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'approve'), async (req, res, next) => {
  try {
    const result = await withFinanceTx(req, async (client) => {
      const existing = await client.query(`SELECT * FROM ledger_entries WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
      const entry = existing.rows[0];
      if (!entry) return { status: 404, body: { error: 'Ledger entry not found' } };

      const { rows } = await client.query(
        `UPDATE ledger_entries
         SET status = 'reconciled', is_settled = TRUE, approved_by_email = $1, approved_at = NOW()
         WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [req.user.email, req.params.id, req.templeId]
      );
      await writeAuditLog(
        req,
        {
          action: 'ledger.entry_approved',
          entityType: 'ledger_entry',
          entityId: String(entry.id),
          templeId: req.templeId,
          oldValue: { status: entry.status },
          newValue: { status: 'reconciled', approved_by_email: req.user.email },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Reversal entry instead of edit/delete after settlement
router.post('/ledger/:id/reverse', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const { reason = 'Adjustment reversal' } = req.body || {};
    const result = await withFinanceTx(req, async (client) => {
      const existing = await client.query(`SELECT * FROM ledger_entries WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
      const orig = existing.rows[0];
      if (!orig) return { status: 404, body: { error: 'Ledger entry not found' } };

      const periodMonth = new Date(orig.entry_date).toISOString().slice(0, 7);
      const lockRes = await client.query(
        `SELECT id FROM finance_period_locks WHERE temple_id = $1 AND period_month = $2 AND status = 'locked'`,
        [req.templeId, periodMonth]
      );
      if (lockRes.rows[0]) {
        return { status: 403, body: { error: `Period ${periodMonth} is locked.` } };
      }

      const revType = orig.entry_type === 'income' ? 'expense' : 'income';
      const revRes = await client.query(
        `INSERT INTO ledger_entries (
          temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode,
          source_type, reversed_entry_id, created_by_user_id, created_by_email, status
        ) VALUES ($1, CURRENT_DATE, $2, $3, $4, $5, $6, $7, 'reversal', $8, $9, $10, 'reconciled') RETURNING *`,
        [
          req.templeId,
          revType,
          orig.category,
          `Reversal of ${orig.reference_code || '#' + orig.id}: ${reason}`,
          `REV-${orig.id}`,
          orig.amount,
          orig.payment_mode,
          orig.id,
          req.user.id,
          req.user.email,
        ]
      );

      await client.query(`UPDATE ledger_entries SET status = 'reversed' WHERE id = $1`, [orig.id]);
      await writeAuditLog(
        req,
        {
          action: 'ledger.entry_reversed',
          entityType: 'ledger_entry',
          entityId: String(orig.id),
          templeId: req.templeId,
          oldValue: { status: orig.status },
          newValue: { reversalId: revRes.rows[0].id, reason },
        },
        { client, rethrow: true }
      );

      return { status: 201, body: { originalId: orig.id, reversal: revRes.rows[0] } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Block hard delete of settled ledger entries
router.delete('/ledger/:id', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'delete'), async (_req, res) => {
  res.status(403).json({
    error: 'Ledger entries cannot be deleted after posting. Create a reversal entry instead.',
  });
});

// Cashbook, Bank Accounts, UPI/Gateway Settlements & Counter Day-Close Summary
router.get('/cash-bank', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const data = await withFinanceTx(req, async (client) => {
      const banks = await client.query(`SELECT * FROM temple_bank_accounts WHERE temple_id = $1 ORDER BY is_default DESC, id ASC`, [templeId]);
      const settlements = await client.query(`SELECT * FROM gateway_settlements WHERE temple_id = $1 ORDER BY settlement_date DESC, id DESC`, [templeId]);
      const ledgerModes = await client.query(
        `SELECT payment_mode, entry_type, COALESCE(SUM(amount), 0)::numeric AS total
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY payment_mode, entry_type`,
        [templeId]
      );
      const dayCloses = await client.query(`SELECT * FROM counter_day_closes WHERE temple_id = $1 ORDER BY close_date DESC, id DESC LIMIT 10`, [templeId]);
      return {
        bankAccounts: banks.rows,
        settlements: settlements.rows,
        modeSummary: ledgerModes.rows,
        dayCloses: dayCloses.rows,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/bank-accounts', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'create'), async (req, res, next) => {
  try {
    const { account_name, bank_name, account_number_masked, ifsc, opening_balance = 0 } = req.body || {};
    if (!account_name || !bank_name || !account_number_masked) {
      return res.status(400).json({ error: 'Account name, bank name, and masked number required' });
    }
    const row = await withFinanceTx(req, async (client) => {
      const { rows } = await client.query(
        `INSERT INTO temple_bank_accounts (temple_id, account_name, bank_name, account_number_masked, ifsc, opening_balance)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [req.templeId, account_name, bank_name, account_number_masked, ifsc || null, Number(opening_balance || 0)]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/settlements', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'create'), async (req, res, next) => {
  try {
    const { settlement_date, utr_ref, amount, mode = 'UPI' } = req.body || {};
    if (!utr_ref || !amount) return res.status(400).json({ error: 'UTR ref and amount required' });

    const row = await withFinanceTx(req, async (client) => {
      const matchRes = await client.query(
        `SELECT id FROM ledger_entries
         WHERE temple_id = $1 AND entry_type = 'income' AND amount = $2 AND status = 'reconciled'
         ORDER BY id DESC LIMIT 1`,
        [req.templeId, Number(amount)]
      );
      const matchedId = matchRes.rows[0]?.id || null;
      const { rows } = await client.query(
        `INSERT INTO gateway_settlements (temple_id, settlement_date, utr_ref, amount, mode, matched_ledger_id, status)
         VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7) RETURNING *`,
        [req.templeId, settlement_date || null, utr_ref, Number(amount), mode, matchedId, matchedId ? 'matched' : 'unmatched']
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/settlements/:id/match', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const { ledger_id } = req.body || {};
    const result = await withFinanceTx(req, async (client) => {
      const { rows } = await client.query(
        `UPDATE gateway_settlements SET matched_ledger_id = $1, status = 'matched' WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [ledger_id || null, req.params.id, req.templeId]
      );
      if (!rows[0]) return { status: 404, body: { error: 'Settlement not found' } };
      return { status: 200, body: rows[0] };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// Financial Reports (Daily Collection, Monthly Statement, Category, Service, Festival, Donor, FY)
router.get('/reports', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const month = req.query.month || date.slice(0, 7);

    const data = await withFinanceTx(req, async (client) => {
      const dailyRes = await client.query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND entry_date = $2::date AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId, date]
      );
      const monthlyRes = await client.query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND TO_CHAR(entry_date, 'YYYY-MM') = $2 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId, month]
      );
      const byCategory = await client.query(
        `SELECT category, entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY category, entry_type ORDER BY total DESC`,
        [templeId]
      );
      const byService = await client.query(
        `SELECT service_name, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM bookings WHERE temple_id = $1 AND status IN ('confirmed', 'completed')
         GROUP BY service_name ORDER BY total DESC`,
        [templeId]
      );
      const byFestival = await client.query(
        `SELECT f.title, f.budget,
                COALESCE((SELECT SUM(d.amount) FROM donations d WHERE d.temple_id = f.temple_id AND d.status = 'completed' AND LOWER(d.cause) LIKE '%' || LOWER(SPLIT_PART(f.title,' ',1)) || '%'), 0)::numeric AS collected
         FROM festivals f WHERE f.temple_id = $1 ORDER BY f.festival_date ASC`,
        [templeId]
      );
      const byDonor = await client.query(
        `SELECT donor_name, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE AND status = 'completed'
         GROUP BY donor_name ORDER BY total DESC LIMIT 10`,
        [templeId]
      );

      const toTotals = (rows) => {
        let income = 0;
        let expense = 0;
        let count = 0;
        for (const r of rows) {
          if (r.entry_type === 'income') income += Number(r.total);
          else expense += Number(r.total);
          count += Number(r.count);
        }
        return { income, expense, net: income - expense, count };
      };

      return {
        date,
        month,
        dailyCollection: toTotals(dailyRes.rows),
        monthlyStatement: toTotals(monthlyRes.rows),
        byCategory: byCategory.rows,
        byService: byService.rows,
        byFestival: byFestival.rows,
        byDonor: byDonor.rows,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Period Locks (Month Close)
router.get('/period-locks', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const rows = await withFinanceTx(req, async (client) => {
      const r = await client.query(
        `SELECT * FROM finance_period_locks WHERE temple_id = $1 ORDER BY period_month DESC`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/period-locks', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'approve'), async (req, res, next) => {
  try {
    const { period_month } = req.body || {};
    if (!period_month || !/^\d{4}-\d{2}$/.test(period_month)) {
      return res.status(400).json({ error: 'period_month in YYYY-MM format is required' });
    }
    const row = await withFinanceTx(req, async (client) => {
      const { rows } = await client.query(
        `INSERT INTO finance_period_locks (temple_id, period_month, locked_by, status)
         VALUES ($1, $2, $3, 'locked')
         ON CONFLICT (temple_id, period_month) DO UPDATE SET status = 'locked', locked_by = EXCLUDED.locked_by, locked_at = NOW()
         RETURNING *`,
        [req.templeId, period_month, req.user.email]
      );
      await writeAuditLog(
        req,
        {
          action: 'finance.period_locked',
          entityType: 'finance_period_lock',
          entityId: period_month,
          templeId: req.templeId,
          newValue: rows[0],
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// Audit Trail for Finance entries
router.get('/audit', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const rows = await withFinanceTx(req, async (client) => {
      const r = await client.query(
        `SELECT * FROM audit_logs WHERE temple_id = $1 AND entity_type IN ('ledger_entry', 'finance_period_lock', 'counter_day_close') ORDER BY id DESC LIMIT 30`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Reconciliation Inbox with Rule-Based Near-Match Suggestions (no AI)
router.get('/reconciliation-inbox', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const { settlements, ledger } = await withFinanceTx(req, async (client) => {
      const settlementsRes = await client.query(`SELECT * FROM gateway_settlements WHERE temple_id = $1 ORDER BY settlement_date DESC, id DESC LIMIT 50`, [templeId]);
      const ledgerRes = await client.query(
        `SELECT id, entry_date, category, description, reference_code, amount, payment_mode, status
         FROM ledger_entries
         WHERE temple_id = $1 AND entry_type = 'income' AND status NOT IN ('reversed', 'rejected')
         ORDER BY entry_date DESC, id DESC LIMIT 100`,
        [templeId]
      );
      return { settlements: settlementsRes.rows, ledger: ledgerRes.rows };
    });

    const enriched = settlements.map((s) => {
      if (s.status === 'matched') return { ...s, suggestions: [] };
      const sAmt = Number(s.amount || 0);
      const sDate = new Date(s.settlement_date).getTime();
      const sRef = String(s.utr_ref || '').toLowerCase();

      const suggestions = ledger
        .map((l) => {
          const lAmt = Number(l.amount || 0);
          const lDate = new Date(l.entry_date).getTime();
          const dayDiff = Math.abs(sDate - lDate) / 86400000;
          const amtDiffPct = sAmt > 0 ? Math.abs(sAmt - lAmt) / sAmt : 1;
          const refHit = sRef && l.reference_code && String(l.reference_code).toLowerCase().includes(sRef);

          let score = 0;
          const reasons = [];
          if (sAmt === lAmt) { score += 60; reasons.push('Exact amount'); }
          else if (amtDiffPct <= 0.03) { score += 35; reasons.push('Within 3% amount'); }
          if (dayDiff <= 2) { score += 25; reasons.push('Within 2 days'); }
          if (refHit) { score += 30; reasons.push('Reference match'); }
          return { ...l, score, reasons };
        })
        .filter((x) => x.score >= 35)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      return { ...s, suggestions };
    });

    res.json({
      unmatched: enriched.filter((s) => s.status !== 'matched'),
      matched: enriched.filter((s) => s.status === 'matched'),
    });
  } catch (err) {
    next(err);
  }
});

// Exact-Match Auto-Reconcile
router.post('/settlements/auto-reconcile', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const data = await withFinanceTx(req, async (client) => {
      const unmatchedRes = await client.query(
        `SELECT * FROM gateway_settlements WHERE temple_id = $1 AND status = 'unmatched'`,
        [templeId]
      );
      let matchedCount = 0;
      for (const s of unmatchedRes.rows) {
        const m = await client.query(
          `SELECT id FROM ledger_entries
           WHERE temple_id = $1 AND entry_type = 'income' AND amount = $2
             AND status NOT IN ('pending_approval', 'rejected', 'reversed')
           ORDER BY id DESC LIMIT 1`,
          [templeId, Number(s.amount)]
        );
        if (m.rows[0]) {
          await client.query(
            `UPDATE gateway_settlements SET matched_ledger_id = $1, status = 'matched' WHERE id = $2`,
            [m.rows[0].id, s.id]
          );
          matchedCount++;
        }
      }
      return { matchedCount, totalChecked: unmatchedRes.rows.length };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Accountant Home: Template Morning Briefing, Daily Collection Story, Approval Queue & Rule-Based Anomaly Alerts
router.get('/accountant-home', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const data = await withFinanceTx(req, async (client) => {
      const pendingRes = await client.query(
        `SELECT * FROM ledger_entries WHERE temple_id = $1 AND status = 'pending_approval' ORDER BY entry_date DESC, id DESC`,
        [templeId]
      );
      const unmatchedRes = await client.query(`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount),0)::numeric AS total FROM gateway_settlements WHERE temple_id = $1 AND status = 'unmatched'`, [templeId]);
      const dayCloseRes = await client.query(`SELECT * FROM counter_day_closes WHERE temple_id = $1 ORDER BY close_date DESC, id DESC LIMIT 5`, [templeId]);
      const dupRes = await client.query(
        `SELECT entry_date, category, amount, COUNT(*)::int AS dup_count
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('reversed', 'rejected')
         GROUP BY entry_date, category, amount
         HAVING COUNT(*) > 1
         ORDER BY entry_date DESC LIMIT 5`,
        [templeId]
      );
      const refundRes = await client.query(
        `SELECT id, booking_code, service_name, refund_amount, refund_reason
         FROM bookings
         WHERE temple_id = $1 AND status = 'cancelled' AND COALESCE(refund_amount, 0) >= 500
         ORDER BY id DESC LIMIT 5`,
        [templeId]
      );
      const todayStoryRes = await client.query(
        `SELECT payment_mode, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND entry_type = 'income' AND entry_date = CURRENT_DATE
           AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY payment_mode`,
        [templeId]
      );
      const totalsRes = await client.query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId]
      );

      const anomalies = [];
      for (const dc of dayCloseRes.rows) {
        const variance = Number(dc.counted_cash || 0) - Number(dc.expected_cash || 0);
        if (Math.abs(variance) > 0) {
          anomalies.push({
            id: `dc-${dc.id}`,
            severity: Math.abs(variance) >= 500 ? 'high' : 'medium',
            type: 'Cash Variance',
            message: `Day-close ${String(dc.close_date).slice(0, 10)} variance of ₹${variance}`,
            to: '/admin/counter',
          });
        }
      }
      for (const d of dupRes.rows) {
        anomalies.push({
          id: `dup-${d.category}-${d.amount}`,
          severity: 'medium',
          type: 'Possible Duplicate',
          message: `${d.dup_count} entries of ₹${d.amount} in ${d.category} on ${String(d.entry_date).slice(0, 10)}`,
          to: '/admin/finance',
        });
      }
      for (const r of refundRes.rows) {
        anomalies.push({
          id: `ref-${r.id}`,
          severity: 'low',
          type: 'High-Value Refund',
          message: `${r.booking_code} (${r.service_name}) refunded ₹${r.refund_amount}`,
          to: '/admin/bookings',
        });
      }

      let totalIncome = 0;
      let totalExpense = 0;
      for (const t of totalsRes.rows) {
        if (t.entry_type === 'income') totalIncome = Number(t.total);
        else totalExpense = Number(t.total);
      }

      const todayTotal = todayStoryRes.rows.reduce((s, r) => s + Number(r.total || 0), 0);
      const pendingCount = pendingRes.rows.length;
      const unmatchedCount = unmatchedRes.rows[0]?.cnt || 0;

      return {
        briefing: {
          en: `Morning Treasury Briefing: Today's posted collection is ₹${todayTotal.toLocaleString('en-IN')}. ${pendingCount} approvals pending, ${unmatchedCount} unmatched settlements, and ${anomalies.length} rule-based alerts.`,
          ta: `காலை கருவூல அறிக்கை: இன்றைய வசூல் ₹${todayTotal.toLocaleString('en-IN')}. ${pendingCount} ஒப்புதல்கள், ${unmatchedCount} பொருந்தாத தீர்வுகள், ${anomalies.length} எச்சரிக்கைகள்.`,
        },
        totals: { totalIncome, totalExpense, netBalance: totalIncome - totalExpense, todayTotal },
        dailyStory: todayStoryRes.rows,
        approvalQueue: pendingRes.rows,
        unmatchedCount,
        unmatchedTotal: Number(unmatchedRes.rows[0]?.total || 0),
        anomalies,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// One-Click Trustee Report Pack (totals match ledger_entries exactly)
router.get('/trustee-pack', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const month = req.query.month || new Date().toISOString().slice(0, 7);

    const data = await withFinanceTx(req, async (client) => {
      const monthlyLedger = await client.query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND TO_CHAR(entry_date, 'YYYY-MM') = $2
           AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId, month]
      );
      const don80g = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations
         WHERE temple_id = $1 AND is_80g = TRUE AND status = 'completed' AND TO_CHAR(created_at, 'YYYY-MM') = $2`,
        [templeId, month]
      );
      const festivalsRes = await client.query(
        `SELECT id, title, festival_date, budget FROM festivals WHERE temple_id = $1 ORDER BY festival_date ASC`,
        [templeId]
      );
      const catBudgetRes = await client.query(
        `SELECT category, entry_type, COALESCE(SUM(amount),0)::numeric AS actual
         FROM ledger_entries
         WHERE temple_id = $1 AND TO_CHAR(entry_date, 'YYYY-MM') = $2
           AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY category, entry_type ORDER BY actual DESC`,
        [templeId, month]
      );
      const templeRes = await client.query(`SELECT name, temple_settings FROM temples WHERE id = $1`, [templeId]);

      let monthIncome = 0;
      let monthExpense = 0;
      for (const r of monthlyLedger.rows) {
        if (r.entry_type === 'income') monthIncome = Number(r.total);
        else monthExpense = Number(r.total);
      }

      return {
        month,
        templeName: templeRes.rows[0]?.name || 'Temple',
        monthlySummary: {
          income: monthIncome,
          expense: monthExpense,
          netSurplus: monthIncome - monthExpense,
        },
        donations80g: {
          count: don80g.rows[0]?.count || 0,
          total: Number(don80g.rows[0]?.total || 0),
        },
        festivalPnL: festivalsRes.rows.map((f) => ({
          title: f.title,
          festival_date: f.festival_date,
          budget: Number(f.budget || 0),
        })),
        budgetVsActual: catBudgetRes.rows,
        schedule: templeRes.rows[0]?.temple_settings?.trustee_pack_schedule || { enabled: false, email: '', frequency: 'monthly' },
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/trustee-pack/schedule', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const { enabled = true, email = '', frequency = 'monthly' } = req.body || {};
    const schedule = await withFinanceTx(req, async (client) => {
      const tRes = await client.query(`SELECT temple_settings FROM temples WHERE id = $1`, [req.templeId]);
      const nextSettings = {
        ...(tRes.rows[0]?.temple_settings || {}),
        trustee_pack_schedule: { enabled: Boolean(enabled), email, frequency },
      };
      await client.query(`UPDATE temples SET temple_settings = $1::jsonb WHERE id = $2`, [JSON.stringify(nextSettings), req.templeId]);
      await writeAuditLog(
        req,
        {
          action: 'finance.trustee_pack_scheduled',
          entityType: 'temple_settings',
          entityId: String(req.templeId),
          templeId: req.templeId,
          newValue: nextSettings.trustee_pack_schedule,
        },
        { client, rethrow: true }
      );
      return nextSettings.trustee_pack_schedule;
    });
    res.json(schedule);
  } catch (err) {
    next(err);
  }
});

export default router;
