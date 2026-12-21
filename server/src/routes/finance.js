import express from 'express';
import { query } from '../db/pool.js';
import { requireAuth, enforceTenantScope, requireModule, requireAdminPermission, blockFinanceDuringImpersonation } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();

router.use(requireAuth, enforceTenantScope, requireModule('finance'));

// Approve pending_approval expense (maker-checker)
router.post('/ledger/:id/approve', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'approve'), async (req, res, next) => {
  try {
    const existing = await query(`SELECT * FROM ledger_entries WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
    const entry = existing.rows[0];
    if (!entry) return res.status(404).json({ error: 'Ledger entry not found' });

    const { rows } = await query(
      `UPDATE ledger_entries
       SET status = 'reconciled', is_settled = TRUE, approved_by_email = $1, approved_at = NOW()
       WHERE id = $2 AND temple_id = $3 RETURNING *`,
      [req.user.email, req.params.id, req.templeId]
    );
    await writeAuditLog(req, {
      action: 'ledger.entry_approved',
      entityType: 'ledger_entry',
      entityId: String(entry.id),
      templeId: req.templeId,
      oldValue: { status: entry.status },
      newValue: { status: 'reconciled', approved_by_email: req.user.email },
    });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Reversal entry instead of edit/delete after settlement
router.post('/ledger/:id/reverse', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const { reason = 'Adjustment reversal' } = req.body || {};
    const existing = await query(`SELECT * FROM ledger_entries WHERE id = $1 AND temple_id = $2`, [req.params.id, req.templeId]);
    const orig = existing.rows[0];
    if (!orig) return res.status(404).json({ error: 'Ledger entry not found' });

    const periodMonth = new Date(orig.entry_date).toISOString().slice(0, 7);
    const lockRes = await query(
      `SELECT id FROM finance_period_locks WHERE temple_id = $1 AND period_month = $2 AND status = 'locked'`,
      [req.templeId, periodMonth]
    );
    if (lockRes.rows[0]) {
      return res.status(403).json({ error: `Period ${periodMonth} is locked.` });
    }

    const revType = orig.entry_type === 'income' ? 'expense' : 'income';
    const revRes = await query(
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

    await query(`UPDATE ledger_entries SET status = 'reversed' WHERE id = $1`, [orig.id]);
    await writeAuditLog(req, {
      action: 'ledger.entry_reversed',
      entityType: 'ledger_entry',
      entityId: String(orig.id),
      templeId: req.templeId,
      oldValue: { status: orig.status },
      newValue: { reversalId: revRes.rows[0].id, reason },
    });

    res.status(201).json({ originalId: orig.id, reversal: revRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Block hard delete of settled ledger entries
router.delete('/ledger/:id', requireAdminPermission('Finance Ledger', 'delete'), async (_req, res) => {
  res.status(403).json({
    error: 'Ledger entries cannot be deleted after posting. Create a reversal entry instead.',
  });
});

// Cashbook, Bank Accounts, UPI/Gateway Settlements & Counter Day-Close Summary
router.get('/cash-bank', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const templeId = req.templeId;
    const [banks, settlements, ledgerModes, dayCloses] = await Promise.all([
      query(`SELECT * FROM temple_bank_accounts WHERE temple_id = $1 ORDER BY is_default DESC, id ASC`, [templeId]),
      query(`SELECT * FROM gateway_settlements WHERE temple_id = $1 ORDER BY settlement_date DESC, id DESC`, [templeId]),
      query(
        `SELECT payment_mode, entry_type, COALESCE(SUM(amount), 0)::numeric AS total
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY payment_mode, entry_type`,
        [templeId]
      ),
      query(`SELECT * FROM counter_day_closes WHERE temple_id = $1 ORDER BY close_date DESC, id DESC LIMIT 10`, [templeId]),
    ]);

    res.json({
      bankAccounts: banks.rows,
      settlements: settlements.rows,
      modeSummary: ledgerModes.rows,
      dayCloses: dayCloses.rows,
    });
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
    const { rows } = await query(
      `INSERT INTO temple_bank_accounts (temple_id, account_name, bank_name, account_number_masked, ifsc, opening_balance)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.templeId, account_name, bank_name, account_number_masked, ifsc || null, Number(opening_balance || 0)]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/settlements', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'create'), async (req, res, next) => {
  try {
    const { settlement_date, utr_ref, amount, mode = 'UPI' } = req.body || {};
    if (!utr_ref || !amount) return res.status(400).json({ error: 'UTR ref and amount required' });

    const matchRes = await query(
      `SELECT id FROM ledger_entries
       WHERE temple_id = $1 AND entry_type = 'income' AND amount = $2 AND status = 'reconciled'
       ORDER BY id DESC LIMIT 1`,
      [req.templeId, Number(amount)]
    );
    const matchedId = matchRes.rows[0]?.id || null;
    const { rows } = await query(
      `INSERT INTO gateway_settlements (temple_id, settlement_date, utr_ref, amount, mode, matched_ledger_id, status)
       VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7) RETURNING *`,
      [req.templeId, settlement_date || null, utr_ref, Number(amount), mode, matchedId, matchedId ? 'matched' : 'unmatched']
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/settlements/:id/match', blockFinanceDuringImpersonation, requireAdminPermission('Finance Ledger', 'edit'), async (req, res, next) => {
  try {
    const { ledger_id } = req.body || {};
    const { rows } = await query(
      `UPDATE gateway_settlements SET matched_ledger_id = $1, status = 'matched' WHERE id = $2 AND temple_id = $3 RETURNING *`,
      [ledger_id || null, req.params.id, req.templeId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Settlement not found' });
    res.json(rows[0]);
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

    const [dailyRes, monthlyRes, byCategory, byService, byFestival, byDonor] = await Promise.all([
      query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND entry_date = $2::date AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId, date]
      ),
      query(
        `SELECT entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND TO_CHAR(entry_date, 'YYYY-MM') = $2 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY entry_type`,
        [templeId, month]
      ),
      query(
        `SELECT category, entry_type, COALESCE(SUM(amount),0)::numeric AS total, COUNT(*)::int AS count
         FROM ledger_entries
         WHERE temple_id = $1 AND status NOT IN ('pending_approval', 'rejected', 'reversed')
         GROUP BY category, entry_type ORDER BY total DESC`,
        [templeId]
      ),
      query(
        `SELECT service_name, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM bookings WHERE temple_id = $1 AND status IN ('confirmed', 'completed')
         GROUP BY service_name ORDER BY total DESC`,
        [templeId]
      ),
      query(
        `SELECT f.title, f.budget,
                COALESCE((SELECT SUM(d.amount) FROM donations d WHERE d.temple_id = f.temple_id AND LOWER(d.cause) LIKE '%' || LOWER(SPLIT_PART(f.title,' ',1)) || '%'), 0)::numeric AS collected
         FROM festivals f WHERE f.temple_id = $1 ORDER BY f.festival_date ASC`,
        [templeId]
      ),
      query(
        `SELECT donor_name, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total
         FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE
         GROUP BY donor_name ORDER BY total DESC LIMIT 10`,
        [templeId]
      ),
    ]);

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

    res.json({
      date,
      month,
      dailyCollection: toTotals(dailyRes.rows),
      monthlyStatement: toTotals(monthlyRes.rows),
      byCategory: byCategory.rows,
      byService: byService.rows,
      byFestival: byFestival.rows,
      byDonor: byDonor.rows,
    });
  } catch (err) {
    next(err);
  }
});

// Period Locks (Month Close)
router.get('/period-locks', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM finance_period_locks WHERE temple_id = $1 ORDER BY period_month DESC`,
      [req.templeId]
    );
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
    const { rows } = await query(
      `INSERT INTO finance_period_locks (temple_id, period_month, locked_by, status)
       VALUES ($1, $2, $3, 'locked')
       ON CONFLICT (temple_id, period_month) DO UPDATE SET status = 'locked', locked_by = EXCLUDED.locked_by, locked_at = NOW()
       RETURNING *`,
      [req.templeId, period_month, req.user.email]
    );
    await writeAuditLog(req, {
      action: 'finance.period_locked',
      entityType: 'finance_period_lock',
      entityId: period_month,
      templeId: req.templeId,
      newValue: rows[0],
    });
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Audit Trail for Finance entries
router.get('/audit', requireAdminPermission('Finance Ledger', 'view'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM audit_logs WHERE temple_id = $1 AND entity_type IN ('ledger_entry', 'finance_period_lock', 'counter_day_close') ORDER BY id DESC LIMIT 30`,
      [req.templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
