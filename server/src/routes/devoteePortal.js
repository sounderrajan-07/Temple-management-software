import express from 'express';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Public-safe opt-in Donor Wall (NO phones/emails)
router.get('/donor-wall', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(
      `SELECT id, donor_name, cause, amount, created_at
       FROM donations
       WHERE temple_id = $1 AND show_on_donor_wall = TRUE AND is_anonymous = FALSE
       ORDER BY created_at DESC LIMIT 20`,
      [templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Authenticated Devotee Home (Upcoming Seva, Passport, Queue Token, Family, Notifications)
router.get('/home', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const templeId = Number(req.query.templeId || req.user.temple_id || 1);

    const [profileRes, bookingsRes, donationsRes, queueRes, messagesRes, templeRes] = await Promise.all([
      query(`SELECT * FROM devotee_profiles WHERE user_id = $1 LIMIT 1`, [userId]),
      query(
        `SELECT * FROM bookings
         WHERE temple_id = $1 AND (devotee_phone = $2 OR LOWER(devotee_name) = LOWER($3))
         ORDER BY booking_date DESC, id DESC LIMIT 25`,
        [templeId, req.user.phone || '', req.user.full_name || '']
      ),
      query(
        `SELECT id, receipt_no, donor_name, cause, amount, payment_method, is_80g, show_on_donor_wall, created_at
         FROM donations
         WHERE temple_id = $1 AND (donor_email = $2 OR ($3::text != '' AND donor_phone = $3) OR LOWER(donor_name) = LOWER($4))
         ORDER BY created_at DESC LIMIT 25`,
        [templeId, req.user.email || '', req.user.phone || '', req.user.full_name || '']
      ),
      query(
        `SELECT * FROM virtual_queue_tokens
         WHERE temple_id = $1 AND user_id = $2 AND status IN ('waiting', 'called')
         ORDER BY created_at DESC LIMIT 1`,
        [templeId, userId]
      ),
      query(
        `SELECT id, subject, status, reply_text, replied_by, replied_at, created_at
         FROM seva_messages
         WHERE temple_id = $1 AND (devotee_email = $2 OR ($3::text != '' AND devotee_phone = $3))
         ORDER BY created_at DESC LIMIT 10`,
        [templeId, req.user.email || '', req.user.phone || '']
      ),
      query(`SELECT id, name, temple_settings FROM temples WHERE id = $1`, [templeId]),
    ]);

    let profile = profileRes.rows[0];
    if (!profile) {
      const ins = await query(
        `INSERT INTO devotee_profiles (user_id, temple_id, gotra, nakshatra, rashi, family_members, occasions)
         VALUES ($1, $2, 'Bharadwaja', 'Rohini', 'Vrishabha', '[]'::jsonb, '[]'::jsonb)
         RETURNING *`,
        [userId, templeId]
      );
      profile = ins.rows[0];
    }

    const bookings = bookingsRes.rows;
    const todayStr = new Date().toISOString().slice(0, 10);
    const upcomingBooking =
      bookings.find((b) => String(b.booking_date).slice(0, 10) >= todayStr && b.status !== 'cancelled') || null;

    const wm = templeRes.rows[0]?.temple_settings?.website_mobile || {};

    res.json({
      profile,
      upcomingBooking,
      bookings,
      donations: donationsRes.rows,
      queueToken: queueRes.rows[0] || null,
      remoteQueueEnabled: wm.remote_queue_enabled !== false,
      notifications: messagesRes.rows.map((m) => ({
        id: `msg-${m.id}`,
        title: m.reply_text ? `Priest Replied: ${m.subject}` : `Query Submitted: ${m.subject}`,
        body: m.reply_text || 'Awaiting temple office response',
        created_at: m.replied_at || m.created_at,
        unread: Boolean(m.reply_text),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Update Devotee Profile, Family Members, Occasions, Consent & Elderly Large-Text Mode
router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const templeId = Number(req.user.temple_id || 1);
    const {
      gotra,
      nakshatra,
      rashi,
      family_members,
      occasions,
      elderly_mode,
      notification_prefs,
      consent,
      preferred_language,
    } = req.body || {};

    if (preferred_language) {
      await query(`UPDATE users SET preferred_language = $1 WHERE id = $2`, [preferred_language, userId]);
    }

    const { rows } = await query(
      `INSERT INTO devotee_profiles (user_id, temple_id, gotra, nakshatra, rashi, family_members, occasions, elderly_mode, notification_prefs, consent, updated_at)
       VALUES ($1, $2, COALESCE($3,''), COALESCE($4,''), COALESCE($5,''), COALESCE($6::jsonb,'[]'::jsonb), COALESCE($7::jsonb,'[]'::jsonb), COALESCE($8,FALSE), COALESCE($9::jsonb,'{}'::jsonb), COALESCE($10::jsonb,'{}'::jsonb), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         gotra = COALESCE($3, devotee_profiles.gotra),
         nakshatra = COALESCE($4, devotee_profiles.nakshatra),
         rashi = COALESCE($5, devotee_profiles.rashi),
         family_members = COALESCE($6::jsonb, devotee_profiles.family_members),
         occasions = COALESCE($7::jsonb, devotee_profiles.occasions),
         elderly_mode = COALESCE($8, devotee_profiles.elderly_mode),
         notification_prefs = COALESCE($9::jsonb, devotee_profiles.notification_prefs),
         consent = COALESCE($10::jsonb, devotee_profiles.consent),
         updated_at = NOW()
       RETURNING *`,
      [
        userId,
        templeId,
        gotra ?? null,
        nakshatra ?? null,
        rashi ?? null,
        family_members ? JSON.stringify(family_members) : null,
        occasions ? JSON.stringify(occasions) : null,
        elderly_mode ?? null,
        notification_prefs ? JSON.stringify(notification_prefs) : null,
        consent ? JSON.stringify(consent) : null,
      ]
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// One-Tap Repeat Booking (<1 minute)
router.post('/repeat-booking/:bookingId', requireAuth, async (req, res, next) => {
  try {
    const origRes = await query(`SELECT * FROM bookings WHERE id = $1`, [Number(req.params.bookingId)]);
    const orig = origRes.rows[0];
    if (!orig) return res.status(404).json({ error: 'Original booking not found' });

    const bookingDate = req.body?.booking_date || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const code = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const { rows } = await query(
      `INSERT INTO bookings (temple_id, booking_code, service_id, service_name, devotee_name, devotee_phone, gotra, nakshatra, booking_date, time_slot, quantity, amount, payment_mode, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'UPI','confirmed') RETURNING *`,
      [
        orig.temple_id,
        code,
        orig.service_id,
        orig.service_name,
        req.user.full_name || orig.devotee_name,
        req.user.phone || orig.devotee_phone,
        orig.gotra,
        orig.nakshatra,
        bookingDate,
        orig.time_slot || '07:00 AM',
        orig.quantity || 1,
        orig.amount,
      ]
    );

    await query(
      `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
       VALUES ($1, CURRENT_DATE, 'income', 'Seva Repeat Booking', $2, $3, $4, 'UPI', 'reconciled')`,
      [orig.temple_id, `${orig.service_name} — ${req.user.full_name}`, code, orig.amount]
    );

    res.status(201).json({ booking: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Remote Virtual Queue Join
router.post('/queue/join', requireAuth, async (req, res, next) => {
  try {
    const templeId = Number(req.body?.temple_id || req.user.temple_id || 1);
    const partySize = Math.max(1, Number(req.body?.party_size || 1));

    const existing = await query(
      `SELECT * FROM virtual_queue_tokens WHERE temple_id = $1 AND user_id = $2 AND status IN ('waiting', 'called') LIMIT 1`,
      [templeId, req.user.id]
    );
    if (existing.rows[0]) {
      return res.json(existing.rows[0]);
    }

    const [countRes, darshanRes] = await Promise.all([
      query(`SELECT COUNT(*)::int AS cnt FROM virtual_queue_tokens WHERE temple_id = $1 AND status = 'waiting'`, [templeId]),
      query(`SELECT queue_wait_mins FROM live_darshan_updates WHERE temple_id = $1 LIMIT 1`, [templeId]),
    ]);

    const position = (countRes.rows[0]?.cnt || 0) + 1;
    const baseWait = Number(darshanRes.rows[0]?.queue_wait_mins || 15);
    const estimatedWait = baseWait + (position - 1) * 3;
    const tokenCode = `VQ-${Math.floor(100 + Math.random() * 899)}`;

    const { rows } = await query(
      `INSERT INTO virtual_queue_tokens (temple_id, user_id, token_code, devotee_name, party_size, status, position_number, estimated_wait_mins)
       VALUES ($1,$2,$3,$4,$5,'waiting',$6,$7) RETURNING *`,
      [templeId, req.user.id, tokenCode, req.user.full_name, partySize, position, estimatedWait]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
