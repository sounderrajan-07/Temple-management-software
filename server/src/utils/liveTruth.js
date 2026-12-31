import { getPgPool, query } from '../db/pool.js';
import { withTenantContext } from '../db/tenantContext.js';
import { DEFAULT_FEATURE_FLAGS, getSetting } from './platformSettings.js';

export const METRIC_DEFINITIONS = {
  todayBookings:
    'Count of non-cancelled Seva/Pooja bookings scheduled for today (COUNT(*) where booking_date = today and status != cancelled).',
  todaySevaDevotees:
    'Total devotee slots booked for today across non-cancelled bookings (SUM(quantity)).',
  todayLedgerIncome:
    "Sum of non-reversed Trust Ledger income entries dated today (includes counter bookings, online sevas, and posted donations).",
  donationsToday:
    'Sum of 80G and general donations recorded today in the Donations register (also posted to Trust Ledger income).',
  totalIncome:
    "Cumulative non-reversed Trust Ledger income (entry_type = 'income' and approval_status != 'reversed').",
  totalExpense:
    "Cumulative non-reversed Trust Ledger expense (entry_type = 'expense' and approval_status != 'reversed').",
  netBalance:
    'Total Trust Ledger Income minus Total Trust Ledger Expense (excluding reversed entries).',
  mrr:
    'Monthly Recurring Revenue: active non-pilot temple subscriptions normalized to monthly (yearly / 12 + monthly).',
  collectionsThisMonth:
    'Net paid platform invoices in the current calendar month (amount - refund_amount).',
  bookingVolume:
    'Gross Seva booking value across all temples excluding cancelled bookings.',
  donationVolume:
    'Gross devotee donations recorded across all temples.',
};

/**
 * Canonical single-source-of-truth for a temple's live darshan, queue, counts, and money.
 */
export async function getTempleLiveTruth(templeId = 1, { client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const tid = Number(templeId || 1);
  const darshanRes = await exec(`SELECT * FROM live_darshan_updates WHERE temple_id = $1 LIMIT 1`, [tid]);
  const todayBookingsRes = await exec(
    `SELECT COUNT(*)::int AS count, COALESCE(SUM(quantity), 0)::int AS devotees_qty
     FROM bookings
     WHERE temple_id = $1 AND booking_date = CURRENT_DATE AND status != 'cancelled'`,
    [tid]
  );
  const yesterdayBookingsRes = await exec(
    `SELECT COUNT(*)::int AS count
     FROM bookings
     WHERE temple_id = $1 AND booking_date = CURRENT_DATE - INTERVAL '1 day' AND status != 'cancelled'`,
    [tid]
  );
  const todayIncomeRes = await exec(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM ledger_entries
     WHERE temple_id = $1 AND entry_type = 'income' AND entry_date = CURRENT_DATE
       AND COALESCE(status, 'approved') NOT IN ('pending_approval', 'rejected', 'reversed')`,
    [tid]
  );
  const yesterdayIncomeRes = await exec(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM ledger_entries
     WHERE temple_id = $1 AND entry_type = 'income' AND entry_date = CURRENT_DATE - INTERVAL '1 day'
       AND COALESCE(status, 'approved') NOT IN ('pending_approval', 'rejected', 'reversed')`,
    [tid]
  );
  const donationsTodayRes = await exec(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM donations
     WHERE temple_id = $1 AND created_at::date = CURRENT_DATE AND status = 'completed'`,
    [tid]
  );
  const incomeRes = await exec(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM ledger_entries
     WHERE temple_id = $1 AND entry_type = 'income'
       AND COALESCE(status, 'approved') NOT IN ('pending_approval', 'rejected', 'reversed')`,
    [tid]
  );
  const expenseRes = await exec(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM ledger_entries
     WHERE temple_id = $1 AND entry_type = 'expense'
       AND COALESCE(status, 'approved') NOT IN ('pending_approval', 'rejected', 'reversed')`,
    [tid]
  );
  const featureFlags = await getSetting('feature_flags', DEFAULT_FEATURE_FLAGS, { client });

  const darshan = darshanRes.rows[0] || {
    temple_id: tid,
    darshan_status: 'Sarva Darshan Open',
    queue_wait_mins: 15,
    next_aarti_name: 'Sayarakshai Deeparadhana',
    next_aarti_time: '06:30 PM',
    prasad_status: 'Laddu & Panchamirtham Available',
    advisory_note: '',
    updated_by: 'System',
    updated_at: new Date().toISOString(),
  };

  const todayBookings = todayBookingsRes.rows[0]?.count || 0;
  const todaySevaDevotees = todayBookingsRes.rows[0]?.devotees_qty || 0;
  const yesterdayBookings = yesterdayBookingsRes.rows[0]?.count || 0;
  const todayIncome = Number(todayIncomeRes.rows[0]?.total || 0);
  const yesterdayIncome = Number(yesterdayIncomeRes.rows[0]?.total || 0);
  const donationsToday = Number(donationsTodayRes.rows[0]?.total || 0);
  const totalIncome = Number(incomeRes.rows[0]?.total || 0);
  const totalExpense = Number(expenseRes.rows[0]?.total || 0);

  return {
    temple_id: tid,
    computed_at: new Date().toISOString(),
    demo_mode_enabled: featureFlags.demo_mode_enabled !== false,
    darshan,
    counts: {
      todayBookings,
      todaySevaDevotees,
      yesterdayBookings,
      bookingsDelta: todayBookings - yesterdayBookings,
    },
    money: {
      todayIncome,
      yesterdayIncome,
      donationsToday,
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense,
    },
    definitions: METRIC_DEFINITIONS,
  };
}

/**
 * Public-safe subset of One Live Truth (queries ONLY live_darshan_updates + platform_settings;
 * never touches bookings, donations, or ledger_entries).
 */
export async function getPublicLiveTruth(templeId = 1) {
  const tid = Number(templeId || 1);
  const pool = await getPgPool();
  const [metaRes, featureFlags] = await Promise.all([
    Number.isInteger(tid) && tid > 0
      ? pool.query(`SELECT id, organization_id FROM public.auth_lookup_temple_status($1)`, [tid])
      : Promise.resolve({ rows: [] }),
    getSetting('feature_flags', DEFAULT_FEATURE_FLAGS),
  ]);
  const meta = metaRes.rows[0] || null;
  let darshanRow = null;
  if (meta) {
    darshanRow = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const r = await client.query(`SELECT * FROM live_darshan_updates WHERE temple_id = $1 LIMIT 1`, [meta.id]);
        return r.rows[0] || null;
      }
    );
  }
  const darshan = darshanRow || {
    temple_id: tid,
    darshan_status: 'Sarva Darshan Open',
    queue_wait_mins: 15,
    next_aarti_name: 'Sayarakshai Deeparadhana',
    next_aarti_time: '06:30 PM',
    prasad_status: 'Laddu & Panchamirtham Available',
    advisory_note: '',
    updated_by: 'System',
    updated_at: new Date().toISOString(),
  };
  return {
    temple_id: tid,
    computed_at: new Date().toISOString(),
    demo_mode_enabled: featureFlags.demo_mode_enabled !== false,
    darshan,
  };
}

/**
 * Canonical platform-wide metrics for Super Admin & Support.
 */
export async function getPlatformLiveTruth({ client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const subsRes = await exec(`SELECT status, billing_cycle, amount, is_free_pilot FROM temple_subscriptions`);
  const paidInvRes = await exec(`SELECT amount, refund_amount, paid_at FROM platform_invoices WHERE status IN ('paid', 'refunded')`);
  const bookingsRes = await exec(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::numeric AS total FROM bookings WHERE status != 'cancelled'`);
  const donationsRes = await exec(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::numeric AS total FROM donations WHERE status = 'completed'`);

  const mrr =
    Math.round(
      subsRes.rows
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

  return {
    computed_at: new Date().toISOString(),
    mrr,
    collectionsThisMonth,
    totalBookings: bookingsRes.rows[0]?.count || 0,
    bookingVolume: Number(bookingsRes.rows[0]?.total || 0),
    totalDonations: donationsRes.rows[0]?.count || 0,
    donationVolume: Number(donationsRes.rows[0]?.total || 0),
    definitions: METRIC_DEFINITIONS,
  };
}
