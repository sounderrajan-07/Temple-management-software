import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };

function parsePositiveInt(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

async function resolvePublicTemple(pool, rawTempleId) {
  const tid = parsePositiveInt(rawTempleId || 1);
  if (!tid) return null;
  const { rows } = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [tid]);
  const t = rows[0];
  if (!t || !['verified', 'suspended'].includes(t.status)) return null;
  return t;
}

// Public-safe opt-in Donor Wall (NO phones/emails; devotee RLS scope)
router.get('/donor-wall', async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, req.query.templeId);
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const rows = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const r = await client.query(
          `SELECT id, donor_name, cause, amount, created_at
           FROM donations
           WHERE temple_id = $1 AND show_on_donor_wall = TRUE AND is_anonymous = FALSE
           ORDER BY created_at DESC LIMIT 20`,
          [meta.id]
        );
        return r.rows;
      }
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
    const assignedTempleId = parsePositiveInt(req.user.temple_id);
    const queryTempleRaw = req.query?.templeId;
    if (queryTempleRaw !== undefined && queryTempleRaw !== null && queryTempleRaw !== '') {
      const requestedId = parsePositiveInt(queryTempleRaw);
      if (!requestedId || (req.user.role === 'devotee' && assignedTempleId && requestedId !== assignedTempleId)) {
        return res.status(404).json(NOT_FOUND_BODY);
      }
    }
    const templeId = parsePositiveInt(queryTempleRaw || assignedTempleId || 1);
    if (!templeId) return res.status(404).json(NOT_FOUND_BODY);

    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, templeId);
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const data = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id }),
      async (client) => {
        const profileRes = await client.query(`SELECT * FROM devotee_profiles WHERE user_id = $1 LIMIT 1`, [userId]);
        const bookingsRes = await client.query(
          `SELECT * FROM bookings
           WHERE temple_id = $1 AND (($2::text != '' AND devotee_phone = $2) OR LOWER(devotee_name) = LOWER($3))
           ORDER BY booking_date DESC, id DESC LIMIT 25`,
          [meta.id, req.user.phone || '', req.user.full_name || '']
        );
        const donationsRes = await client.query(
          `SELECT id, receipt_no, donor_name, cause, amount, payment_method, is_80g, show_on_donor_wall, created_at
           FROM donations
           WHERE temple_id = $1 AND (donor_email = $2 OR ($3::text != '' AND donor_phone = $3) OR LOWER(donor_name) = LOWER($4))
           ORDER BY created_at DESC LIMIT 25`,
          [meta.id, req.user.email || '', req.user.phone || '', req.user.full_name || '']
        );
        const queueRes = await client.query(
          `SELECT * FROM virtual_queue_tokens
           WHERE temple_id = $1 AND user_id = $2 AND status IN ('waiting', 'called')
           ORDER BY created_at DESC LIMIT 1`,
          [meta.id, userId]
        );
        const messagesRes = await client.query(
          `SELECT id, subject, status, reply_text, replied_by, replied_at, created_at
           FROM seva_messages
           WHERE temple_id = $1 AND (devotee_email = $2 OR ($3::text != '' AND devotee_phone = $3))
           ORDER BY created_at DESC LIMIT 10`,
          [meta.id, req.user.email || '', req.user.phone || '']
        );
        const templeRes = await client.query(`SELECT id, name, temple_settings FROM temples WHERE id = $1`, [meta.id]);

        let profile = profileRes.rows[0];
        if (!profile) {
          const ins = await client.query(
            `INSERT INTO devotee_profiles (user_id, temple_id, gotra, nakshatra, rashi, family_members, occasions)
             VALUES ($1, $2, 'Bharadwaja', 'Rohini', 'Vrishabha', '[]'::jsonb, '[]'::jsonb)
             RETURNING *`,
            [userId, meta.id]
          );
          profile = ins.rows[0];
        }

        const bookings = bookingsRes.rows;
        const todayStr = new Date().toISOString().slice(0, 10);
        const upcomingBooking =
          bookings.find((b) => String(b.booking_date).slice(0, 10) >= todayStr && b.status !== 'cancelled') || null;
        const wm = templeRes.rows[0]?.temple_settings?.website_mobile || {};

        return {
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
        };
      }
    );

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Update Devotee Profile, Family Members, Occasions, Consent & Elderly Large-Text Mode
router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const templeId = parsePositiveInt(req.user.temple_id || 1);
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

    const pool = await getPgPool();
    const row = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', templeId }),
      async (client) => {
        if (preferred_language) {
          await client.query(`UPDATE users SET preferred_language = $1 WHERE id = $2`, [preferred_language, userId]);
        }

        const { rows } = await client.query(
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
        return rows[0];
      }
    );
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// One-Tap Repeat Booking (<1 minute)
// Note: scoped strictly to templeId on devotee roleScope; premature ledger_entries insert fails closed (42501)
// under NOBYPASSRLS until refactored to match Task 5 pending-booking flow.
router.post('/repeat-booking/:bookingId', requireAuth, async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.bookingId);
    if (!bookingId) return res.status(404).json(NOT_FOUND_BODY);

    const templeId = parsePositiveInt(req.user.temple_id || 1);
    const bookingDate = req.body?.booking_date || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const code = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const pool = await getPgPool();

    const booking = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', templeId }),
      async (client) => {
        const origRes = await client.query(
          `SELECT * FROM bookings WHERE id = $1 AND temple_id = $2`,
          [bookingId, templeId]
        );
        const orig = origRes.rows[0];
        if (!orig) return null;

        const { rows } = await client.query(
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

        await client.query(
          `INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
           VALUES ($1, CURRENT_DATE, 'income', 'Seva Repeat Booking', $2, $3, $4, 'UPI', 'reconciled')`,
          [orig.temple_id, `${orig.service_name} — ${req.user.full_name}`, code, orig.amount]
        );

        return rows[0];
      }
    );
    if (!booking) return res.status(404).json(NOT_FOUND_BODY);

    res.status(201).json({ booking });
  } catch (err) {
    next(err);
  }
});

// Remote Virtual Queue Join
router.post('/queue/join', requireAuth, async (req, res, next) => {
  try {
    const templeId = parsePositiveInt(req.body?.temple_id || req.user.temple_id || 1);
    const partySize = Math.max(1, Number(req.body?.party_size || 1));
    if (!templeId) return res.status(404).json(NOT_FOUND_BODY);

    const pool = await getPgPool();
    const result = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', templeId }),
      async (client) => {
        const existing = await client.query(
          `SELECT * FROM virtual_queue_tokens WHERE temple_id = $1 AND user_id = $2 AND status IN ('waiting', 'called') LIMIT 1`,
          [templeId, req.user.id]
        );
        if (existing.rows[0]) {
          return { status: 200, body: existing.rows[0] };
        }

        const countRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM virtual_queue_tokens WHERE temple_id = $1 AND status = 'waiting'`,
          [templeId]
        );
        const darshanRes = await client.query(
          `SELECT queue_wait_mins FROM live_darshan_updates WHERE temple_id = $1 LIMIT 1`,
          [templeId]
        );

        const position = (countRes.rows[0]?.cnt || 0) + 1;
        const baseWait = Number(darshanRes.rows[0]?.queue_wait_mins || 15);
        const estimatedWait = baseWait + (position - 1) * 3;
        const tokenCode = `VQ-${Math.floor(100 + Math.random() * 899)}`;

        const { rows } = await client.query(
          `INSERT INTO virtual_queue_tokens (temple_id, user_id, token_code, devotee_name, party_size, status, position_number, estimated_wait_mins)
           VALUES ($1,$2,$3,$4,$5,'waiting',$6,$7) RETURNING *`,
          [templeId, req.user.id, tokenCode, req.user.full_name, partySize, position, estimatedWait]
        );
        return { status: 201, body: rows[0] };
      }
    );
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

export default router;
