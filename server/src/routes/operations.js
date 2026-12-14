import express from 'express';
import { query } from '../db/pool.js';

const router = express.Router();

// Temple Admin Overview Dashboard
router.get('/admin/overview', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const [
      todayBookings,
      totalDevotees,
      incomeRes,
      expenseRes,
      openMsgs,
      upcomingPoojas,
      upcomingFestivals,
      recentLedger,
      staffRes,
    ] = await Promise.all([
      query(`SELECT COUNT(*)::int AS count FROM bookings WHERE temple_id = $1 AND booking_date = CURRENT_DATE`, [templeId]),
      query(`SELECT COUNT(*)::int AS count FROM devotees WHERE temple_id = $1`, [templeId]),
      query(`SELECT COALESCE(SUM(amount),0)::numeric AS total FROM ledger_entries WHERE temple_id = $1 AND entry_type = 'income'`, [templeId]),
      query(`SELECT COALESCE(SUM(amount),0)::numeric AS total FROM ledger_entries WHERE temple_id = $1 AND entry_type = 'expense'`, [templeId]),
      query(`SELECT COUNT(*)::int AS count FROM seva_messages WHERE temple_id = $1 AND status = 'open'`, [templeId]),
      query(`SELECT * FROM bookings WHERE temple_id = $1 AND status != 'cancelled' ORDER BY booking_date ASC, time_slot ASC LIMIT 6`, [templeId]),
      query(`SELECT * FROM festivals WHERE temple_id = $1 ORDER BY festival_date ASC LIMIT 4`, [templeId]),
      query(`SELECT * FROM ledger_entries WHERE temple_id = $1 ORDER BY entry_date DESC, id DESC LIMIT 6`, [templeId]),
      query(`SELECT id, full_name, role, phone, preferred_language FROM users WHERE temple_id = $1 AND role != 'devotee'`, [templeId]),
    ]);

    const totalIncome = Number(incomeRes.rows[0].total);
    const totalExpense = Number(expenseRes.rows[0].total);

    res.json({
      kpis: {
        todayBookings: todayBookings.rows[0].count,
        totalDevotees: totalDevotees.rows[0].count,
        totalIncome,
        totalExpense,
        netBalance: totalIncome - totalExpense,
        openMessages: openMsgs.rows[0].count,
      },
      upcomingPoojas: upcomingPoojas.rows,
      upcomingFestivals: upcomingFestivals.rows,
      recentLedger: recentLedger.rows,
      staff: staffRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// Poojas & Services
router.get('/services', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { category } = req.query;
    let sql = `SELECT * FROM poojas_services WHERE temple_id = $1`;
    const params = [templeId];
    if (category && category !== 'All') {
      sql += ` AND category = $2`;
      params.push(category);
    }
    sql += ` ORDER BY id ASC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/services', async (req, res, next) => {
  try {
    const { temple_id = 1, name, category = 'Daily Seva', deity, duration_mins = 30, price, description, schedule_slots } = req.body;
    if (!name || price === undefined) return res.status(400).json({ error: 'Service name and price are required' });
    const slots = Array.isArray(schedule_slots) ? JSON.stringify(schedule_slots) : JSON.stringify(['07:00 AM', '06:00 PM']);
    const { rows } = await query(
      `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, description, schedule_slots)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING *`,
      [temple_id, name, category, deity || 'Main Sanctum', duration_mins, price, description || '', slots]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/services/:id', async (req, res, next) => {
  try {
    const { is_active, price, name, category, duration_mins } = req.body;
    const { rows } = await query(
      `UPDATE poojas_services
       SET is_active = COALESCE($1, is_active),
           price = COALESCE($2, price),
           name = COALESCE($3, name),
           category = COALESCE($4, category),
           duration_mins = COALESCE($5, duration_mins)
       WHERE id = $6 RETURNING *`,
      [is_active, price, name, category, duration_mins, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Service not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Devotees
router.get('/devotees', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { q } = req.query;
    let sql = `SELECT * FROM devotees WHERE temple_id = $1`;
    const params = [templeId];
    if (q) {
      sql += ` AND (full_name ILIKE $2 OR phone ILIKE $2 OR gotra ILIKE $2)`;
      params.push(`%${q}%`);
    }
    sql += ` ORDER BY id DESC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/devotees', async (req, res, next) => {
  try {
    const { temple_id = 1, full_name, phone, email, gotra, nakshatra, rashi, preferred_language = 'en', notes } = req.body;
    if (!full_name || !phone) return res.status(400).json({ error: 'Full name and phone are required' });
    const { rows } = await query(
      `INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, rashi, preferred_language, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [temple_id, full_name, phone, email || null, gotra || null, nakshatra || null, rashi || null, preferred_language, notes || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Bookings
router.get('/bookings', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { status, date } = req.query;
    let sql = `SELECT * FROM bookings WHERE temple_id = $1`;
    const params = [templeId];
    if (status && status !== 'all') {
      params.push(status);
      sql += ` AND status = $${params.length}`;
    }
    if (date) {
      params.push(date);
      sql += ` AND booking_date = $${params.length}`;
    }
    sql += ` ORDER BY booking_date DESC, id DESC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/bookings', async (req, res, next) => {
  try {
    const {
      temple_id = 1,
      devotee_id,
      devotee_name,
      devotee_phone,
      gotra,
      nakshatra,
      service_id,
      service_name,
      booking_date,
      time_slot,
      priest_name = 'Pt. Subramanian Shastri',
      payment_mode = 'UPI',
      amount,
      sankalpa_notes,
    } = req.body;

    if (!devotee_name || !devotee_phone || !service_name || !booking_date || !time_slot) {
      return res.status(400).json({ error: 'Missing required booking fields' });
    }

    const code = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const { rows } = await query(
      `INSERT INTO bookings (temple_id, booking_code, devotee_id, devotee_name, devotee_phone, gotra, nakshatra, service_id, service_name, booking_date, time_slot, priest_name, payment_mode, amount, status, sankalpa_notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'confirmed',$15) RETURNING *`,
      [temple_id, code, devotee_id || null, devotee_name, devotee_phone, gotra || null, nakshatra || null, service_id || null, service_name, booking_date, time_slot, priest_name, payment_mode, amount || 0, sankalpa_notes || null]
    );

    const booking = rows[0];

    // Auto-record in Trust Ledger
    await query(
      `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
       VALUES ($1, $2, 'income', 'Pooja & Seva', $3, $4, $5, $6, 'reconciled')`,
      [temple_id, booking_date, `${service_name} — ${devotee_name}`, code, amount || 0, payment_mode]
    );

    // Auto-log communication notification
    const preview = `Namaste ${devotee_name}! Your ${service_name} (${code}) on ${booking_date} at ${time_slot} is confirmed.${gotra ? ` Gotra: ${gotra}.` : ''}`;
    await query(
      `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
       VALUES ($1, $2, $3, 'WhatsApp', 'pooja_booking_confirmed', $4, 'delivered')`,
      [temple_id, devotee_name, devotee_phone, preview]
    );

    res.status(201).json({ booking, notificationPreview: preview });
  } catch (err) {
    next(err);
  }
});

router.patch('/bookings/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    const { rows } = await query(
      `UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Booking not found' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Donations
router.get('/donations', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(`SELECT * FROM donations WHERE temple_id = $1 ORDER BY created_at DESC`, [templeId]);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/donations', async (req, res, next) => {
  try {
    const { temple_id = 1, donor_name, donor_phone, donor_email, cause = 'Daily Annadhanam', amount, payment_method = 'UPI', is_80g = true, message } = req.body;
    if (!donor_name || !amount || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Donor name and valid amount are required' });
    }
    const receiptNo = `DON-80G-${Math.floor(1000 + Math.random() * 9000)}`;
    const { rows } = await query(
      `INSERT INTO donations (temple_id, receipt_no, donor_name, donor_phone, donor_email, cause, amount, payment_method, is_80g, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [temple_id, receiptNo, donor_name, donor_phone || null, donor_email || null, cause, amount, payment_method, is_80g, message || null]
    );
    const donation = rows[0];

    await query(
      `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
       VALUES ($1, CURRENT_DATE, 'income', 'Donations (80G)', $2, $3, $4, $5, 'reconciled')`,
      [temple_id, `${cause} — ${donor_name}`, receiptNo, amount, payment_method]
    );

    const preview = `Namaste ${donor_name}! Thank you for your ₹${amount} offering toward ${cause}. Receipt: ${receiptNo}.`;
    await query(
      `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
       VALUES ($1, $2, $3, 'WhatsApp', 'donation_80g_receipt', $4, 'delivered')`,
      [temple_id, donor_name, donor_phone || 'N/A', preview]
    );

    res.status(201).json({ donation, notificationPreview: preview });
  } catch (err) {
    next(err);
  }
});

// Finance & Trust Ledger
router.get('/ledger', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { type } = req.query;
    let sql = `SELECT * FROM ledger_entries WHERE temple_id = $1`;
    const params = [templeId];
    if (type && type !== 'all') {
      params.push(type);
      sql += ` AND entry_type = $2`;
    }
    sql += ` ORDER BY entry_date DESC, id DESC`;
    const { rows } = await query(sql, params);

    const summary = rows.reduce(
      (acc, r) => {
        const amt = Number(r.amount);
        if (r.entry_type === 'income') acc.income += amt;
        else acc.expense += amt;
        if (r.status === 'pending') acc.pendingCount += 1;
        return acc;
      },
      { income: 0, expense: 0, pendingCount: 0 }
    );

    res.json({
      entries: rows,
      summary: {
        ...summary,
        netBalance: summary.income - summary.expense,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/ledger', async (req, res, next) => {
  try {
    const { temple_id = 1, entry_date, entry_type, category, description, reference_code, amount, payment_mode = 'Bank Transfer', status = 'reconciled' } = req.body;
    if (!entry_type || !category || !description || !amount) {
      return res.status(400).json({ error: 'Type, category, description, and amount are required' });
    }
    const { rows } = await query(
      `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
       VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [temple_id, entry_date || null, entry_type, category, description, reference_code || `LED-${Date.now().toString().slice(-4)}`, amount, payment_mode, status]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Festivals
router.get('/festivals', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(`SELECT * FROM festivals WHERE temple_id = $1 ORDER BY festival_date ASC`, [templeId]);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/festivals', async (req, res, next) => {
  try {
    const { temple_id = 1, title, festival_date, description, expected_devotees = 500, budget = 25000 } = req.body;
    if (!title || !festival_date) return res.status(400).json({ error: 'Title and date are required' });
    const { rows } = await query(
      `INSERT INTO festivals (temple_id, title, festival_date, description, expected_devotees, budget, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'upcoming') RETURNING *`,
      [temple_id, title, festival_date, description || '', expected_devotees, budget]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
