import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { requireAuth, blockFinanceDuringImpersonation } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import crypto from 'node:crypto';

const router = express.Router();
const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };
const TEMPLE_REQUIRED_BODY = { error: 'No temple assigned to this account', code: 'TEMPLE_ASSIGNMENT_REQUIRED' };
const MAX_DONATION_PAISE = 1_000_000_000; // ₹1,00,00,000 upper safety cap
const ALLOWED_ONLINE_DONATION_METHODS = new Set(['UPI', 'Card', 'NetBanking', 'Online', 'Bank Transfer']);

function parsePositiveDonationPaise(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, error: 'Donation amount is required' };
  }
  if (typeof raw === 'number' && !Number.isFinite(raw)) {
    return { ok: false, error: 'Donation amount must be a finite positive amount' };
  }
  const str = String(raw).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) {
    return { ok: false, error: 'Donation amount must be a positive amount with at most 2 decimal places' };
  }
  const [wholeStr, fracStr = ''] = str.split('.');
  const paise = Number(wholeStr) * 100 + Number(fracStr.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_DONATION_PAISE) {
    return { ok: false, error: 'Donation amount must be between ₹0.01 and ₹1,00,00,000.00' };
  }
  return { ok: true, paise };
}

function paiseToDecimal(paise) {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
}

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
           WHERE temple_id = $1 AND status = 'completed' AND show_on_donor_wall = TRUE AND is_anonymous = FALSE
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
        // Real auth JWTs omit phone; look up the authenticated user's own DB fields inside RLS.
        const userRowRes = await client.query(
          `SELECT phone, email, full_name, preferred_language FROM users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        const userPhone = String(userRowRes.rows[0]?.phone ?? req.user.phone ?? '').trim();
        const userEmail = String(userRowRes.rows[0]?.email ?? req.user.email ?? '').trim().toLowerCase();
        const userFullName = String(userRowRes.rows[0]?.full_name ?? req.user.full_name ?? '').trim();
        const userPreferredLanguage = userRowRes.rows[0]?.preferred_language === 'ta' ? 'ta' : 'en';

        // Prefer explicit verified devotee_user_id ownership; fall back to
        // legacy creator/phone/email matching ONLY when devotee_user_id IS NULL.
        const bookingsRes = await client.query(
          `SELECT * FROM bookings
           WHERE temple_id = $1
             AND (
               devotee_user_id = $2
               OR (
                 devotee_user_id IS NULL
                 AND (
                   created_by_user_id = $2
                   OR ($3::text != '' AND TRIM(COALESCE(devotee_phone, '')) = $3)
                 )
               )
             )
           ORDER BY booking_date DESC, id DESC LIMIT 25`,
          [meta.id, userId, userPhone]
        );
        const donationsRes = await client.query(
          `SELECT id, receipt_no, donor_name, cause, amount, payment_method, status, paid_at, payment_expires_at, payment_reference, is_80g, show_on_donor_wall, created_at
           FROM donations
           WHERE temple_id = $1
             AND (
               devotee_user_id = $2
               OR (
                 devotee_user_id IS NULL
                 AND (
                   ($3::text != '' AND LOWER(TRIM(COALESCE(donor_email, ''))) = $3)
                   OR ($4::text != '' AND TRIM(COALESCE(donor_phone, '')) = $4)
                 )
               )
             )
           ORDER BY created_at DESC LIMIT 25`,
          [meta.id, userId, userEmail, userPhone]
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

        const totalDonatedRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0)::numeric AS total
           FROM donations
           WHERE temple_id = $1 AND status = 'completed'
             AND (
               devotee_user_id = $2
               OR (
                 devotee_user_id IS NULL
                 AND (
                   ($3::text != '' AND LOWER(TRIM(COALESCE(donor_email, ''))) = $3)
                   OR ($4::text != '' AND TRIM(COALESCE(donor_phone, '')) = $4)
                 )
               )
             )`,
          [meta.id, userId, userEmail, userPhone]
        );

        return {
          profile: { ...profile, preferred_language: userPreferredLanguage },
          user: {
            id: userId,
            full_name: userFullName,
            email: userEmail,
            phone: userPhone,
            preferred_language: userPreferredLanguage,
          },
          upcomingBooking,
          bookings,
          donations: donationsRes.rows,
          totalDonated: Number(totalDonatedRes.rows[0]?.total || 0),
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
    const templeId = parsePositiveInt(req.user.temple_id);
    if (!templeId) return res.status(403).json(TEMPLE_REQUIRED_BODY);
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

    let validatedLang = null;
    if (preferred_language !== undefined && preferred_language !== null) {
      const normalizedLang = String(preferred_language).trim();
      if (normalizedLang !== 'en' && normalizedLang !== 'ta') {
        return res.status(422).json({
          error: "preferred_language must be 'en' or 'ta'",
          code: 'INVALID_LANGUAGE',
        });
      }
      validatedLang = normalizedLang;
    }

    const pool = await getPgPool();
    const row = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', templeId }),
      async (client) => {
        if (validatedLang) {
          await client.query(`UPDATE users SET preferred_language = $1 WHERE id = $2`, [validatedLang, userId]);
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
        const uRes = await client.query(`SELECT preferred_language FROM users WHERE id = $1 LIMIT 1`, [userId]);
        const currentLang = uRes.rows[0]?.preferred_language === 'ta' ? 'ta' : 'en';
        return { ...rows[0], preferred_language: currentLang };
      }
    );
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Devotee single-booking ticket lookup by booking_code (own booking only; uniform 404 masking)
router.get('/bookings/:bookingCode', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const templeId = parsePositiveInt(req.user.temple_id);
    if (!templeId) return res.status(403).json(TEMPLE_REQUIRED_BODY);

    const bookingCode = String(req.params.bookingCode || '').trim();
    if (!bookingCode || bookingCode.length > 40) {
      return res.status(404).json(NOT_FOUND_BODY);
    }

    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, templeId);
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const ticket = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id }),
      async (client) => {
        const { rows } = await client.query(
          `SELECT
             b.id, b.temple_id, b.booking_code, b.service_id, b.service_name,
             b.devotee_name, b.devotee_phone, b.gotra, b.nakshatra,
             b.booking_date, b.time_slot, b.priest_name, b.payment_mode,
             b.amount, b.quantity, b.family_members, b.channel,
             b.refund_amount, b.refund_reason, b.rescheduled_from,
             b.payment_expires_at, b.status, b.sanctum_status, b.sankalpa_notes,
             b.created_at,
             ps.category AS service_category,
             ps.duration_mins AS service_duration_mins,
             ps.deity AS service_deity,
             t.name AS temple_name,
             t.name_local AS temple_name_local,
             t.slug AS temple_slug,
             t.address AS temple_address,
             t.city AS temple_city,
             t.state AS temple_state,
             t.pincode AS temple_pincode,
             t.timings AS temple_timings,
             t.phone AS temple_phone,
             ld.darshan_status,
             ld.queue_wait_mins,
             ld.next_aarti_name,
             ld.next_aarti_time,
             ld.prasad_status
           FROM bookings b
           JOIN temples t ON t.id = b.temple_id
           LEFT JOIN poojas_services ps ON ps.id = b.service_id AND ps.temple_id = b.temple_id
           LEFT JOIN live_darshan_updates ld ON ld.temple_id = b.temple_id
           WHERE b.temple_id = $1
             AND UPPER(TRIM(b.booking_code)) = UPPER(TRIM($2))
             AND (
               b.devotee_user_id = $3
               OR (b.devotee_user_id IS NULL AND b.created_by_user_id = $3)
             )
           LIMIT 1`,
          [meta.id, bookingCode, userId]
        );
        return rows[0] || null;
      }
    );

    if (!ticket) return res.status(404).json(NOT_FOUND_BODY);
    res.json({ booking: ticket });
  } catch (err) {
    next(err);
  }
});

// Devotee self-service cancellation via narrow SECURITY DEFINER helper (unpaid pending/waitlist only)
router.post('/bookings/:id/cancel', requireAuth, blockFinanceDuringImpersonation, async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      return res.status(400).json({ error: 'Valid positive integer booking id is required', code: 'INVALID_BOOKING_ID' });
    }

    const templeId = parsePositiveInt(req.user.temple_id);
    if (!templeId) return res.status(403).json(TEMPLE_REQUIRED_BODY);

    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : null;

    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, templeId);
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const outcome = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id }),
      async (client) => {
        const { rows } = await client.query(
          `SELECT public.devotee_cancel_own_booking($1, $2) AS result`,
          [bookingId, reason]
        );
        const resObj = rows[0]?.result;
        if (!resObj) {
          return { status: 404, body: NOT_FOUND_BODY };
        }
        if (resObj.ok !== true) {
          return {
            status: 409,
            body: {
              error: resObj.error || 'Booking cannot be cancelled online.',
              code: resObj.code || 'INVALID_STATUS_TRANSITION',
            },
          };
        }

        const cancelledBooking = resObj.booking;
        await writeAuditLog(
          req,
          {
            action: 'booking.devotee_cancelled',
            entityType: 'booking',
            entityId: String(cancelledBooking.id),
            templeId: meta.id,
            oldValue: { status: resObj.previous_status },
            newValue: {
              status: cancelledBooking.status,
              reason,
              slot_released: Boolean(resObj.slot_released),
            },
          },
          { client, rethrow: true }
        );

        return {
          status: 200,
          body: {
            booking: cancelledBooking,
            slotReleased: Boolean(resObj.slot_released),
          },
        };
      }
    );

    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    next(err);
  }
});

// One-Tap Repeat Booking (pending flow: server-derived price, zero premature ledger_entries)
router.post('/repeat-booking/:bookingId', requireAuth, blockFinanceDuringImpersonation, async (req, res, next) => {
  try {
    const bookingId = parsePositiveInt(req.params.bookingId);
    if (!bookingId) return res.status(404).json(NOT_FOUND_BODY);

    const templeId = parsePositiveInt(req.user.temple_id);
    if (!templeId) return res.status(403).json(TEMPLE_REQUIRED_BODY);

    const userId = req.user.id;
    const bookingDate = req.body?.booking_date || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const code = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const pool = await getPgPool();

    const booking = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', templeId }),
      async (client) => {
        const userRowRes = await client.query(`SELECT phone, full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
        const userPhone = String(userRowRes.rows[0]?.phone ?? req.user.phone ?? '').trim();
        const userFullName = userRowRes.rows[0]?.full_name || req.user.full_name;
        const origRes = await client.query(
          `SELECT * FROM bookings
           WHERE id = $1 AND temple_id = $2
             AND (
               devotee_user_id = $3
               OR (
                 devotee_user_id IS NULL
                 AND (
                   created_by_user_id = $3
                   OR ($4::text != '' AND TRIM(COALESCE(devotee_phone, '')) = $4)
                 )
               )
             )`,
          [bookingId, templeId, userId, userPhone]
        );
        const orig = origRes.rows[0];
        if (!orig) return null;

        // Re-derive authoritative price strictly from active poojas_services in DB.
        const svcRes = orig.service_id
          ? await client.query(
              `SELECT id, name, price FROM poojas_services WHERE id = $1 AND temple_id = $2 AND is_active = TRUE LIMIT 1`,
              [orig.service_id, templeId]
            )
          : await client.query(
              `SELECT id, name, price FROM poojas_services WHERE name = $1 AND temple_id = $2 AND is_active = TRUE LIMIT 1`,
              [orig.service_name, templeId]
            );
        const serviceRow = svcRes.rows[0];
        if (!serviceRow) return null;

        const qty = Number.isInteger(Number(orig.quantity)) && Number(orig.quantity) >= 1 && Number(orig.quantity) <= 100
          ? Number(orig.quantity)
          : 1;
        const unitPaise = Math.round(Number(serviceRow.price) * 100);
        const netAmount = ((unitPaise * qty) / 100).toFixed(2);
        const slotLabel = orig.time_slot || '07:00 AM';

        const slotRes = await client.query(
          `SELECT public.reserve_seva_slot($1, $2, $3::date, $4, $5) AS new_booked`,
          [orig.temple_id, serviceRow.id, bookingDate, slotLabel, qty]
        );
        if (slotRes.rows[0]?.new_booked === null || slotRes.rows[0]?.new_booked === undefined) {
          return { conflict: true, serviceName: serviceRow.name, timeSlot: slotLabel };
        }

        const { rows } = await client.query(
          `INSERT INTO bookings (
             temple_id, booking_code, devotee_user_id, service_id, service_name, devotee_name, devotee_phone,
             gotra, nakshatra, booking_date, time_slot, quantity, amount, discount_amount,
             payment_mode, channel, created_by_user_id, payment_expires_at, status
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,0,'UPI','online',$3,NOW() + INTERVAL '10 minutes','pending')
           RETURNING *`,
          [
            orig.temple_id,
            code,
            userId,
            serviceRow.id,
            serviceRow.name,
            userFullName || orig.devotee_name,
            userPhone || orig.devotee_phone,
            orig.gotra,
            orig.nakshatra,
            bookingDate,
            slotLabel,
            qty,
            netAmount,
          ]
        );

        return rows[0];
      }
    );
    if (!booking) return res.status(404).json(NOT_FOUND_BODY);
    if (booking.conflict) {
      return res.status(409).json({
        error: `Slot capacity reached for ${booking.serviceName} at ${booking.timeSlot}.`,
        code: 'SLOT_CAPACITY_REACHED',
      });
    }

    res.status(201).json({ booking });
  } catch (err) {
    next(err);
  }
});

// Devotee online donation initiation (strictly pending; zero premature ledger_entries or 80G receipt).
// Future payment-gateway order creation (e.g., Razorpay Order API) attaches here before redirecting to checkout.
router.post('/donations/initiate', requireAuth, blockFinanceDuringImpersonation, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const assignedTempleId = parsePositiveInt(req.user.temple_id);
    if (!assignedTempleId) return res.status(403).json(TEMPLE_REQUIRED_BODY);

    const bodyTempleRaw = req.body?.temple_id;
    if (bodyTempleRaw !== undefined && bodyTempleRaw !== null && bodyTempleRaw !== '') {
      const requestedTempleId = parsePositiveInt(bodyTempleRaw);
      if (!requestedTempleId || requestedTempleId !== assignedTempleId) {
        return res.status(404).json(NOT_FOUND_BODY);
      }
    }

    const amtCheck = parsePositiveDonationPaise(req.body?.amount);
    if (!amtCheck.ok) {
      return res.status(422).json({ error: amtCheck.error, code: 'INVALID_AMOUNT' });
    }
    const amountDec = paiseToDecimal(amtCheck.paise);

    const rawCause = String(req.body?.cause || req.body?.purpose || req.body?.fund_category || 'Daily Annadhanam').trim();
    const cause = (rawCause || 'Daily Annadhanam').slice(0, 100);
    const rawMethod = String(req.body?.payment_method || 'UPI').trim();
    const paymentMethod = ALLOWED_ONLINE_DONATION_METHODS.has(rawMethod) ? rawMethod : 'UPI';
    const isAnonymous = Boolean(req.body?.is_anonymous);
    const showOnDonorWall = !isAnonymous && Boolean(req.body?.show_on_donor_wall);
    const is80g = req.body?.is_80g !== undefined ? Boolean(req.body.is_80g) : true;
    const sponsorDate =
      typeof req.body?.sponsor_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.sponsor_date.trim())
        ? req.body.sponsor_date.trim()
        : null;
    const message = req.body?.message ? String(req.body.message).trim().slice(0, 500) : null;

    const pool = await getPgPool();
    const meta = await resolvePublicTemple(pool, assignedTempleId);
    if (!meta) return res.status(404).json(NOT_FOUND_BODY);

    const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const pendingRef = `PEND-${dateTag}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const donation = await withTenantContext(
      pool,
      tenantContextFromReq(req, { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id }),
      async (client) => {
        // Fetch authoritative donor identity from DB inside RLS (auth JWTs omit phone).
        const uRes = await client.query(`SELECT full_name, email, phone FROM users WHERE id = $1 LIMIT 1`, [userId]);
        const u = uRes.rows[0];
        const donorName = isAnonymous
          ? 'Anonymous Devotee'
          : String(u?.full_name || req.user.full_name || 'Devotee').trim().slice(0, 140);
        const donorPhone = u?.phone ? String(u.phone).trim().slice(0, 30) : null;
        const donorEmail = (u?.email || req.user.email)
          ? String(u?.email || req.user.email).trim().toLowerCase().slice(0, 140)
          : null;

        const { rows } = await client.query(
          `INSERT INTO donations (
             temple_id, receipt_no, devotee_user_id, donor_name, donor_phone, donor_email,
             cause, amount, payment_method, status, paid_at, payment_expires_at,
             is_80g, is_anonymous, show_on_donor_wall, sponsor_date, message
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',NULL,NOW() + INTERVAL '15 minutes',$10,$11,$12,$13,$14)
           RETURNING id, temple_id, receipt_no, devotee_user_id, donor_name, cause, amount, payment_method,
                     status, paid_at, payment_expires_at, payment_reference, is_80g, is_anonymous,
                     show_on_donor_wall, sponsor_date, created_at`,
          [
            meta.id,
            pendingRef,
            userId,
            donorName,
            donorPhone,
            donorEmail,
            cause,
            amountDec,
            paymentMethod,
            is80g,
            isAnonymous,
            showOnDonorWall,
            sponsorDate,
            message,
          ]
        );
        const created = rows[0];

        await writeAuditLog(
          req,
          {
            action: 'donation.initiated',
            entityType: 'donation',
            entityId: String(created.id),
            templeId: meta.id,
            newValue: {
              receipt_no: created.receipt_no,
              amount: created.amount,
              cause: created.cause,
              payment_method: created.payment_method,
              status: created.status,
            },
          },
          { client, rethrow: true }
        );

        return created;
      }
    );

    res.status(201).json({
      donation,
      paymentPending: true,
      message: 'Donation initiated and pending payment verification.',
    });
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
