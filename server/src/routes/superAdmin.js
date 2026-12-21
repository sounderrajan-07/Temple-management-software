import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { query } from '../db/pool.js';
import { requireAuth, requirePlatformRole, requirePlatformPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { DEFAULT_MODULES, sanitizePaymentSettings, validateAndApplyCoupon } from '../utils/templeConfig.js';
import customizationRoutes from './superAdminCustomization.js';
import plansRoutes from './superAdminPlans.js';
import billingRoutes from './superAdminBilling.js';
import usersRoutes from './superAdminUsers.js';
import settingsRoutes from './superAdminSettings.js';
import ticketsRoutes from './superAdminTickets.js';
import dashboardRoutes from './superAdminDashboard.js';

const router = express.Router();

// Every /api/super/* route requires an authenticated platform role
router.use(requireAuth, requirePlatformRole);
router.use(dashboardRoutes);
router.use(usersRoutes);
router.use(plansRoutes);
router.use(billingRoutes);
router.use(settingsRoutes);
router.use(ticketsRoutes);
router.use(['/temples', '/temples/*'], (req, res, next) => {
  const action = req.method === 'GET' ? 'can_view' : req.method === 'POST' ? 'can_create' : 'can_edit';
  return requirePlatformPermission('Temples', action)(req, res, next);
});
router.use('/audit-logs', requirePlatformPermission('Audit', 'can_view'));
router.use('/temples/:id/customization', customizationRoutes);

function generateTempPassword() {
  return 'Tpl#' + crypto.randomBytes(4).toString('hex');
}

// GET /api/super/temples — Searchable, filterable, sortable, paginated directory
router.get('/temples', async (req, res, next) => {
  try {
    const {
      q = '',
      status = '',
      plan_id = '',
      country = '',
      state = '',
      verification_status = '',
      sort_by = 'created_at',
      sort_dir = 'desc',
      page = 1,
      limit = 15,
    } = req.query;

    const conditions = [];
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(t.name ILIKE $${params.length} OR t.city ILIKE $${params.length} OR t.slug ILIKE $${params.length} OR COALESCE(t.reg_number,'') ILIKE $${params.length})`);
    }
    if (status) {
      params.push(status);
      conditions.push(`t.status = $${params.length}`);
    }
    if (plan_id) {
      params.push(Number(plan_id));
      conditions.push(`t.plan_id = $${params.length}`);
    }
    if (country) {
      params.push(country);
      conditions.push(`t.country ILIKE $${params.length}`);
    }
    if (state) {
      params.push(state);
      conditions.push(`t.state ILIKE $${params.length}`);
    }
    if (verification_status) {
      params.push(verification_status);
      conditions.push(`t.verification_status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const allowedSort = {
      name: 't.name',
      city: 't.city',
      status: 't.status',
      created_at: 't.created_at',
      last_activity_at: 't.last_activity_at',
      devotees_count: 'devotees_count',
    };
    const sortCol = allowedSort[sort_by] || 't.created_at';
    const dir = String(sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const pageNum = Math.max(Number(page) || 1, 1);
    const pageSize = Math.min(Math.max(Number(limit) || 15, 1), 100);
    const offset = (pageNum - 1) * pageSize;

    const countRes = await query(`SELECT COUNT(*)::int AS total FROM temples t ${whereClause}`, params);
    const total = countRes.rows[0].total;

    const listParams = [...params, pageSize, offset];
    const { rows } = await query(
      `SELECT t.*,
              sp.name AS plan_name,
              sp.price_monthly,
              (SELECT COUNT(*)::int FROM devotees d WHERE d.temple_id = t.id) AS devotees_count,
              (SELECT COUNT(*)::int FROM bookings b WHERE b.temple_id = t.id) AS bookings_count,
              COALESCE((SELECT ts.status FROM temple_subscriptions ts WHERE ts.temple_id = t.id ORDER BY ts.id DESC LIMIT 1), 'none') AS subscription_status
       FROM temples t
       LEFT JOIN subscription_plans sp ON sp.id = t.plan_id
       ${whereClause}
       ORDER BY ${sortCol} ${dir} NULLS LAST, t.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({
      items: rows.map((r) => ({ ...r, payment_settings: sanitizePaymentSettings(r.payment_settings) })),
      total,
      page: pageNum,
      limit: pageSize,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/super/temples/check-availability
router.get('/temples/check-availability', async (req, res, next) => {
  try {
    const { slug, email, phone, excludeTempleId } = req.query;
    const exId = excludeTempleId ? Number(excludeTempleId) : 0;

    let slugAvailable = true;
    let emailAvailable = true;
    let phoneAvailable = true;

    if (slug) {
      const r = await query(`SELECT id FROM temples WHERE slug = $1 AND id != $2`, [slug, exId]);
      slugAvailable = r.rows.length === 0;
    }
    if (email) {
      const r = await query(`SELECT id FROM users WHERE email = $1`, [email]);
      emailAvailable = r.rows.length === 0;
    }
    if (phone) {
      const r = await query(`SELECT id FROM temples WHERE phone = $1 AND id != $2`, [phone, exId]);
      phoneAvailable = r.rows.length === 0;
    }

    res.json({ slugAvailable, emailAvailable, phoneAvailable });
  } catch (err) {
    next(err);
  }
});

// GET /api/super/temples/:id — Full Temple 360 profile
router.get('/temples/:id', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const tRes = await query(
      `SELECT t.*, sp.name AS plan_name, sp.price_monthly, sp.price_yearly, sp.max_staff, sp.max_monthly_bookings, sp.features AS plan_features
       FROM temples t
       LEFT JOIN subscription_plans sp ON sp.id = t.plan_id
       WHERE t.id = $1`,
      [templeId]
    );
    const temple = tRes.rows[0];
    if (!temple) return res.status(404).json({ error: 'Temple not found' });

    const [
      devoteesRes,
      bookingsRes,
      donationsRes,
      lastLoginRes,
      subsRes,
      invoicesRes,
      usersRes,
      auditRes,
      ticketsRes,
    ] = await Promise.all([
      query(`SELECT COUNT(*)::int AS count FROM devotees WHERE temple_id = $1`, [templeId]),
      query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total FROM bookings WHERE temple_id = $1`, [templeId]),
      query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0)::numeric AS total FROM donations WHERE temple_id = $1`, [templeId]),
      query(`SELECT MAX(last_login_at) AS last_login_at FROM users WHERE temple_id = $1`, [templeId]),
      query(
        `SELECT ts.*, sp.name AS plan_name FROM temple_subscriptions ts
         LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
         WHERE ts.temple_id = $1 ORDER BY ts.id DESC`,
        [templeId]
      ),
      query(`SELECT * FROM platform_invoices WHERE temple_id = $1 ORDER BY created_at DESC`, [templeId]),
      query(
        `SELECT id, temple_id, full_name, email, phone, role, preferred_language, is_active, must_change_password, last_login_at, created_at
         FROM users WHERE temple_id = $1 ORDER BY id ASC`,
        [templeId]
      ),
      query(
        `SELECT * FROM audit_logs WHERE temple_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`,
        [templeId]
      ),
      query(
        `SELECT *, (sla_due_at < NOW() AND status NOT IN ('resolved', 'closed')) AS is_sla_breached
         FROM support_tickets WHERE temple_id = $1 ORDER BY created_at DESC`,
        [templeId]
      ),
    ]);

    res.json({
      temple: { ...temple, payment_settings: sanitizePaymentSettings(temple.payment_settings) },
      kpis: {
        devoteesCount: devoteesRes.rows[0].count,
        bookingsCount: bookingsRes.rows[0].count,
        bookingVolume: Number(bookingsRes.rows[0].total),
        donationsCount: donationsRes.rows[0].count,
        donationsTotal: Number(donationsRes.rows[0].total),
        lastLoginAt: lastLoginRes.rows[0].last_login_at,
        storageBytes: 0,
      },
      subscription: subsRes.rows[0] || null,
      subscriptionsHistory: subsRes.rows,
      invoices: invoicesRes.rows,
      users: usersRes.rows,
      auditLogs: auditRes.rows,
      tickets: ticketsRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples — Manual onboarding wizard (or approving a registration)
router.post('/temples', async (req, res, next) => {
  try {
    const {
      registration_temple_id = null,
      // Step 1
      name,
      name_local,
      category = 'Shiva',
      management_type = 'Private Trust',
      deity,
      address,
      country = 'India',
      state,
      city,
      pincode,
      phone,
      email,
      slug,
      trust_name,
      reg_number,
      timings = '06:00 AM - 12:30 PM, 04:00 PM - 09:00 PM',
      // Step 2
      trustee_name,
      trustee_phone,
      trustee_email,
      admin_name,
      admin_email,
      admin_phone,
      send_invite_only = false,
      // Step 3
      plan_id = 3,
      billing_cycle = 'monthly',
      trial_days = 14,
      start_date,
      payment_mode = 'pay_later',
      is_free_pilot = false,
      pilot_expiry = null,
      // Step 4
      enabled_modules = ['overview', 'devotees', 'services', 'counter', 'bookings', 'finance', 'festivals', 'communications', 'roles'],
      limit_overrides = {},
      // Step 5
      branding = {
        primary_color: '#E8751A',
        logo_url: '/images/asset_1.png',
        language: 'en',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        date_format: 'DD/MM/YYYY',
      },
    } = req.body;

    if (!name || !slug || !city || !state || !admin_name || !admin_email) {
      return res.status(400).json({ error: 'Temple name, slug, city, state, admin name, and admin email are required.' });
    }

    const excludeId = registration_temple_id ? Number(registration_temple_id) : 0;

    const dupSlug = await query(`SELECT id FROM temples WHERE slug = $1 AND id != $2`, [slug, excludeId]);
    if (dupSlug.rows.length > 0) {
      return res.status(409).json({ error: `Website slug "${slug}" is already taken.` });
    }

    const dupEmail = await query(`SELECT id FROM users WHERE email = $1`, [admin_email]);
    if (dupEmail.rows.length > 0) {
      return res.status(409).json({ error: `Admin email "${admin_email}" is already registered.` });
    }

    if (phone) {
      const dupPhone = await query(`SELECT id FROM temples WHERE phone = $1 AND id != $2`, [phone, excludeId]);
      if (dupPhone.rows.length > 0) {
        return res.status(409).json({ error: `Temple phone "${phone}" is already registered.` });
      }
    }

    let temple;
    if (registration_temple_id) {
      const upRes = await query(
        `UPDATE temples
         SET name = $1, name_local = $2, slug = $3, deity = $4, category = $5, management_type = $6,
             address = $7, country = $8, state = $9, city = $10, pincode = $11, phone = $12, email = $13,
             trust_name = $14, reg_number = $15, timings = $16, trustee_name = $17, trustee_phone = $18,
             trustee_email = $19, plan_id = $20, enabled_modules = $21::jsonb, limit_overrides = $22::jsonb,
             branding = $23::jsonb, status = 'verified', verification_status = 'verified', verified_at = NOW()
         WHERE id = $24 RETURNING *`,
        [
          name,
          name_local || null,
          slug,
          deity || category,
          category,
          management_type,
          address || null,
          country,
          state,
          city,
          pincode || null,
          phone || null,
          email || admin_email,
          trust_name || name,
          reg_number || null,
          timings,
          trustee_name || admin_name,
          trustee_phone || admin_phone || phone || null,
          trustee_email || admin_email,
          Number(plan_id),
          JSON.stringify(enabled_modules),
          JSON.stringify(limit_overrides),
          JSON.stringify(branding),
          Number(registration_temple_id),
        ]
      );
      if (!upRes.rows[0]) return res.status(404).json({ error: 'Registration temple not found' });
      temple = upRes.rows[0];
    } else {
      const insRes = await query(
        `INSERT INTO temples (
           name, name_local, slug, deity, category, management_type, address, country, state, city, pincode,
           phone, email, trust_name, reg_number, timings, trustee_name, trustee_phone, trustee_email,
           plan_id, enabled_modules, limit_overrides, branding, status, verification_status, verified_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22::jsonb,$23::jsonb,'verified','verified',NOW()
         ) RETURNING *`,
        [
          name,
          name_local || null,
          slug,
          deity || category,
          category,
          management_type,
          address || null,
          country,
          state,
          city,
          pincode || null,
          phone || null,
          email || admin_email,
          trust_name || name,
          reg_number || null,
          timings,
          trustee_name || admin_name,
          trustee_phone || admin_phone || phone || null,
          trustee_email || admin_email,
          Number(plan_id),
          JSON.stringify(enabled_modules),
          JSON.stringify(limit_overrides),
          JSON.stringify(branding),
        ]
      );
      temple = insRes.rows[0];
    }

    // Create Temple Admin user
    const tempPassword = generateTempPassword();
    const hash = await bcrypt.hash(tempPassword, 10);
    const userRes = await query(
      `INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, preferred_language, is_active, must_change_password)
       VALUES ($1, $2, $3, $4, $5, 'temple_admin', $6, TRUE, TRUE)
       RETURNING id, temple_id, full_name, email, phone, role, preferred_language, must_change_password`,
      [temple.id, admin_name, admin_email, admin_phone || phone || null, hash, branding.language || 'en']
    );
    const adminUser = userRes.rows[0];

    // Subscription record
    const planRes = await query(`SELECT * FROM subscription_plans WHERE id = $1`, [Number(plan_id)]);
    const plan = planRes.rows[0];
    const subAmount = is_free_pilot
      ? 0
      : billing_cycle === 'yearly'
      ? Number(plan?.price_yearly || 0)
      : Number(plan?.price_monthly || 0);
    const subStatus = is_free_pilot ? 'pilot' : Number(trial_days) > 0 && payment_mode !== 'manual_paid' ? 'trial' : 'active';

    const startDateObj = start_date ? new Date(start_date) : new Date();
    const endDateObj = new Date(startDateObj);
    if (subStatus === 'trial') endDateObj.setDate(endDateObj.getDate() + (Number(trial_days) || 14));
    else if (billing_cycle === 'yearly') endDateObj.setFullYear(endDateObj.getFullYear() + 1);
    else endDateObj.setMonth(endDateObj.getMonth() + 1);

    const startDateStr = startDateObj.toISOString().slice(0, 10);
    const endDateStr = endDateObj.toISOString().slice(0, 10);

    const subRes = await query(
      `INSERT INTO temple_subscriptions (
         temple_id, plan_id, billing_cycle, status, trial_days, grace_days, start_date, end_date,
         payment_mode, is_free_pilot, pilot_expiry, amount
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, $10, $11::date, $12)
       RETURNING *`,
      [
        temple.id,
        Number(plan_id),
        billing_cycle,
        subStatus,
        Number(trial_days) || 0,
        Number(plan?.grace_days ?? 7),
        startDateStr,
        endDateStr,
        payment_mode,
        Boolean(is_free_pilot),
        pilot_expiry || null,
        subAmount,
      ]
    );
    const subscription = subRes.rows[0];

    if (payment_mode === 'manual_paid' && subAmount > 0) {
      const invNo = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      await query(
        `INSERT INTO platform_invoices (invoice_no, temple_id, subscription_id, amount, status, paid_at)
         VALUES ($1, $2, $3, $4, 'paid', NOW())`,
        [invNo, temple.id, subscription.id, subAmount]
      );
    }

    // Seed default poojas & live darshan for the new tenant
    const existingServices = await query(`SELECT COUNT(*)::int AS cnt FROM poojas_services WHERE temple_id = $1`, [temple.id]);
    if (existingServices.rows[0].cnt === 0) {
      await query(
        `INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, description, schedule_slots)
         VALUES
           ($1, 'Daily Archana', 'Archana', $2, 20, 151, 'Daily sanctum archana with family sankalpa.', '["07:30 AM","10:30 AM","06:00 PM"]'::jsonb),
           ($1, 'Special Abhishekam', 'Abhishekam', $2, 45, 501, 'Sacred abhishekam & deeparadhana.', '["06:30 AM","05:30 PM"]'::jsonb)`,
        [temple.id, temple.deity]
      );
    }

    await query(
      `INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status, updated_by)
       VALUES ($1, 'Sarva Darshan Open', 10, 'Evening Deeparadhana', '06:30 PM', 'Prasadam Available', $2)
       ON CONFLICT (temple_id) DO NOTHING`,
      [temple.id, req.user.full_name || 'Super Admin']
    );

    await writeAuditLog(req, {
      action: registration_temple_id ? 'temple.approved_onboarded' : 'temple.created',
      entityType: 'temple',
      entityId: temple.id,
      templeId: temple.id,
      oldValue: null,
      newValue: { name: temple.name, slug: temple.slug, plan_id: temple.plan_id, admin_email },
    });

    res.status(201).json({
      temple,
      adminCredentials: {
        email: adminUser.email,
        tempPassword: send_invite_only ? null : tempPassword,
        inviteMode: Boolean(send_invite_only),
        mustChangePassword: true,
      },
      subscription,
      checklist: [
        { label: 'Tenant provisioned in PostgreSQL', done: true, link: `/super/temples/${temple.id}` },
        { label: 'Temple Admin account created', done: true, link: `/super/temples/${temple.id}` },
        { label: 'Default Poojas & Live Darshan seeded', done: true, link: `/website/${temple.slug}` },
        { label: 'Public Temple Website ready', done: true, link: `/website/${temple.slug}` },
      ],
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/temples/:id — Edit temple profile fields
router.patch('/temples/:id', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const oldRes = await query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
    const oldTemple = oldRes.rows[0];
    if (!oldTemple) return res.status(404).json({ error: 'Temple not found' });

    const fields = [
      'name', 'name_local', 'slug', 'deity', 'category', 'management_type',
      'address', 'country', 'city', 'state', 'pincode', 'trust_name', 'reg_number',
      'phone', 'email', 'website_url', 'timings', 'trustee_name', 'trustee_phone', 'trustee_email',
    ];

    if (req.body.slug && req.body.slug !== oldTemple.slug) {
      const dup = await query(`SELECT id FROM temples WHERE slug = $1 AND id != $2`, [req.body.slug, templeId]);
      if (dup.rows.length > 0) return res.status(409).json({ error: 'Slug already in use' });
    }

    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        params.push(req.body[f]);
        updates.push(`${f} = $${params.length}`);
      }
    }
    for (const jf of ['documents', 'enabled_modules', 'limit_overrides', 'branding']) {
      if (req.body[jf] !== undefined) {
        params.push(JSON.stringify(req.body[jf]));
        updates.push(`${jf} = $${params.length}::jsonb`);
      }
    }

    if (updates.length === 0) return res.json(oldTemple);

    params.push(templeId);
    const { rows } = await query(
      `UPDATE temples SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );

    await writeAuditLog(req, {
      action: 'temple.updated',
      entityType: 'temple',
      entityId: templeId,
      templeId,
      oldValue: { name: oldTemple.name, city: oldTemple.city, deity: oldTemple.deity, phone: oldTemple.phone, timings: oldTemple.timings },
      newValue: { name: rows[0].name, city: rows[0].city, deity: rows[0].deity, phone: rows[0].phone, timings: rows[0].timings },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/temples/:id/status — Activate / Deactivate / Suspend / Reactivate
router.patch('/temples/:id/status', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { status, reason = '' } = req.body;
    if (!['verified', 'suspended', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Status must be verified, suspended, or inactive' });
    }
    if (status === 'suspended' && !reason.trim()) {
      return res.status(400).json({ error: 'Suspension reason is required' });
    }

    const oldRes = await query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
    const oldTemple = oldRes.rows[0];
    if (!oldTemple) return res.status(404).json({ error: 'Temple not found' });

    const isSuspending = status === 'suspended';
    const isReactivating = status === 'verified';

    const { rows } = await query(
      `UPDATE temples
       SET status = $1,
           suspended_reason = CASE WHEN $2::boolean THEN $3 WHEN $4::boolean THEN NULL ELSE suspended_reason END,
           suspended_at = CASE WHEN $2::boolean THEN NOW() WHEN $4::boolean THEN NULL ELSE suspended_at END
       WHERE id = $5 RETURNING *`,
      [status, isSuspending, reason, isReactivating, templeId]
    );

    const actionName = isSuspending ? 'temple.suspended' : isReactivating ? 'temple.reactivated' : 'temple.deactivated';
    await writeAuditLog(req, {
      action: actionName,
      entityType: 'temple',
      entityId: templeId,
      templeId,
      oldValue: { status: oldTemple.status, suspended_reason: oldTemple.suspended_reason },
      newValue: { status: rows[0].status, suspended_reason: rows[0].suspended_reason },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/temples/:id/verification — Approve / Reject / Request Changes
router.patch('/temples/:id/verification', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { verification_status, verification_notes = '' } = req.body;
    if (!['verified', 'rejected', 'changes_requested', 'pending'].includes(verification_status)) {
      return res.status(400).json({ error: 'Invalid verification status' });
    }
    if ((verification_status === 'rejected' || verification_status === 'changes_requested') && !verification_notes.trim()) {
      return res.status(400).json({ error: 'Notes / reason are required when rejecting or requesting changes' });
    }

    const oldRes = await query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
    const oldTemple = oldRes.rows[0];
    if (!oldTemple) return res.status(404).json({ error: 'Temple not found' });

    const { rows } = await query(
      `UPDATE temples
       SET verification_status = $1,
           status = CASE WHEN $4::boolean THEN 'verified' WHEN $5::boolean THEN 'rejected' ELSE status END,
           verification_notes = $2,
           verified_at = CASE WHEN $4::boolean THEN NOW() ELSE verified_at END
       WHERE id = $3 RETURNING *`,
      [
        verification_status,
        verification_notes,
        templeId,
        verification_status === 'verified',
        verification_status === 'rejected',
      ]
    );

    await writeAuditLog(req, {
      action: `temple.verification_${verification_status}`,
      entityType: 'temple',
      entityId: templeId,
      templeId,
      oldValue: { verification_status: oldTemple.verification_status, verification_notes: oldTemple.verification_notes },
      newValue: { verification_status: rows[0].verification_status, verification_notes: rows[0].verification_notes },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/temples/:id/plan — Assign or change subscription plan
router.patch('/temples/:id/plan', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const { plan_id, billing_cycle = 'monthly', reset_overrides = false, coupon_code = '', generate_invoice = true } = req.body;
    const oldRes = await query(`SELECT * FROM temples WHERE id = $1`, [templeId]);
    const oldTemple = oldRes.rows[0];
    if (!oldTemple) return res.status(404).json({ error: 'Temple not found' });

    const planRes = await query(`SELECT * FROM subscription_plans WHERE id = $1`, [Number(plan_id)]);
    const plan = planRes.rows[0];
    if (!plan) return res.status(404).json({ error: 'Subscription plan not found' });

    const planMods = Array.isArray(plan.default_modules) ? plan.default_modules : DEFAULT_MODULES;
    let rows;
    if (reset_overrides) {
      const r = await query(
        `UPDATE temples SET plan_id = $1, limit_overrides = '{}'::jsonb, enabled_modules = $2::jsonb, modules_overridden = FALSE WHERE id = $3 RETURNING *`,
        [Number(plan_id), JSON.stringify(planMods), templeId]
      );
      rows = r.rows;
    } else if (!oldTemple.modules_overridden) {
      const r = await query(
        `UPDATE temples SET plan_id = $1, enabled_modules = $2::jsonb WHERE id = $3 RETURNING *`,
        [Number(plan_id), JSON.stringify(planMods), templeId]
      );
      rows = r.rows;
    } else {
      const r = await query(`UPDATE temples SET plan_id = $1 WHERE id = $2 RETURNING *`, [Number(plan_id), templeId]);
      rows = r.rows;
    }

    const subtotal = billing_cycle === 'yearly' ? Number(plan.price_yearly) : Number(plan.price_monthly);
    const setupFee = Number(plan.setup_fee || 0);
    const { coupon, discountAmount } = await validateAndApplyCoupon({
      code: coupon_code,
      planId: Number(plan_id),
      baseAmount: subtotal,
      incrementUse: Boolean(coupon_code),
    });
    const finalAmount = Math.max(subtotal - discountAmount, 0) + setupFee;

    const subRes = await query(
      `INSERT INTO temple_subscriptions (temple_id, plan_id, billing_cycle, status, trial_days, coupon_code, discount_amount, setup_fee, amount)
       VALUES ($1, $2, $3, 'active', $4, $5, $6, $7, $8) RETURNING *`,
      [templeId, Number(plan_id), billing_cycle, Number(plan.trial_days || 0), coupon?.code || null, discountAmount, setupFee, finalAmount]
    );

    if (generate_invoice) {
      const invNo = `INV-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
      await query(
        `INSERT INTO platform_invoices (invoice_no, temple_id, subscription_id, subtotal, coupon_code, discount_amount, amount, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)`,
        [
          invNo,
          templeId,
          subRes.rows[0].id,
          subtotal + setupFee,
          coupon?.code || null,
          discountAmount,
          finalAmount,
          coupon ? `Coupon ${coupon.code} applied (-₹${discountAmount})` : `${plan.name} (${billing_cycle})`,
        ]
      );
    }

    await writeAuditLog(req, {
      action: 'temple.plan_changed',
      entityType: 'temple',
      entityId: templeId,
      templeId,
      oldValue: { plan_id: oldTemple.plan_id, limit_overrides: oldTemple.limit_overrides },
      newValue: { plan_id: Number(plan_id), billing_cycle, reset_overrides: Boolean(reset_overrides), coupon_code: coupon?.code || null, discountAmount },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/:id/users/:userId/reset-password
router.post('/temples/:id/users/:userId/reset-password', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const userId = Number(req.params.userId);
    const tempPassword = generateTempPassword();
    const hash = await bcrypt.hash(tempPassword, 10);

    const { rows } = await query(
      `UPDATE users SET password_hash = $1, must_change_password = TRUE
       WHERE id = $2 AND temple_id = $3 RETURNING id, email, full_name`,
      [hash, userId, templeId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found for this temple' });

    await writeAuditLog(req, {
      action: 'user.password_reset',
      entityType: 'user',
      entityId: userId,
      templeId,
      oldValue: null,
      newValue: { email: rows[0].email, must_change_password: true },
    });

    res.json({ tempPassword, user: rows[0] });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/temples/:id/users/:userId/toggle
router.patch('/temples/:id/users/:userId/toggle', async (req, res, next) => {
  try {
    const templeId = Number(req.params.id);
    const userId = Number(req.params.userId);
    const oldRes = await query(`SELECT id, email, is_active FROM users WHERE id = $1 AND temple_id = $2`, [userId, templeId]);
    if (!oldRes.rows[0]) return res.status(404).json({ error: 'User not found for this temple' });

    const newActive = !oldRes.rows[0].is_active;
    const { rows } = await query(
      `UPDATE users SET is_active = $1 WHERE id = $2 AND temple_id = $3 RETURNING id, email, full_name, is_active`,
      [newActive, userId, templeId]
    );

    await writeAuditLog(req, {
      action: newActive ? 'user.activated' : 'user.deactivated',
      entityType: 'user',
      entityId: userId,
      templeId,
      oldValue: { is_active: oldRes.rows[0].is_active },
      newValue: { is_active: newActive },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/temples/bulk-announcement
router.post('/temples/bulk-announcement', async (req, res, next) => {
  try {
    const { temple_ids = [], title, body } = req.body;
    if (!Array.isArray(temple_ids) || temple_ids.length === 0 || !title || !body) {
      return res.status(400).json({ error: 'Select at least one temple and provide title and message body' });
    }
    for (const tid of temple_ids) {
      await query(
        `INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count, created_by)
         VALUES ($1, $2, $3, 'all_devotees', 'in_app', 'en', 'normal', 1, $4)`,
        [Number(tid), title, body, req.user.full_name || 'Super Admin']
      );
    }
    await writeAuditLog(req, {
      action: 'temple.bulk_announcement',
      entityType: 'announcement',
      entityId: temple_ids.join(','),
      oldValue: null,
      newValue: { temple_ids, title },
    });
    res.json({ sent: temple_ids.length });
  } catch (err) {
    next(err);
  }
});

// Drafts for + Add Temple wizard
router.get('/drafts', async (_req, res, next) => {
  try {
    const { rows } = await query(`SELECT * FROM temple_drafts ORDER BY updated_at DESC LIMIT 10`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/drafts', async (req, res, next) => {
  try {
    const { id, temple_name, step = 1, payload = {} } = req.body;
    if (id) {
      const { rows } = await query(
        `UPDATE temple_drafts SET temple_name = $1, step = $2, payload = $3::jsonb, updated_at = NOW()
         WHERE id = $4 RETURNING *`,
        [temple_name || 'Untitled Temple', Number(step), JSON.stringify(payload), Number(id)]
      );
      return res.json(rows[0]);
    }
    const { rows } = await query(
      `INSERT INTO temple_drafts (created_by, temple_name, step, payload)
       VALUES ($1, $2, $3, $4::jsonb) RETURNING *`,
      [req.user.id || null, temple_name || 'Untitled Temple', Number(step), JSON.stringify(payload)]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete('/drafts/:id', async (req, res, next) => {
  try {
    await query(`DELETE FROM temple_drafts WHERE id = $1`, [Number(req.params.id)]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/super/audit-logs
router.get('/audit-logs', async (req, res, next) => {
  try {
    const { temple_id, action, actor, from, to, limit = 100 } = req.query;
    const conditions = [];
    const params = [];

    if (temple_id) {
      params.push(Number(temple_id));
      conditions.push(`al.temple_id = $${params.length}`);
    }
    if (action) {
      params.push(`%${action}%`);
      conditions.push(`al.action ILIKE $${params.length}`);
    }
    if (actor) {
      params.push(`%${actor}%`);
      conditions.push(`al.actor_email ILIKE $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`al.created_at >= $${params.length}::timestamptz`);
    }
    if (to) {
      params.push(to);
      conditions.push(`al.created_at <= $${params.length}::timestamptz`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(Math.min(Number(limit) || 100, 500));

    const { rows } = await query(
      `SELECT al.*, t.name AS temple_name
       FROM audit_logs al
       LEFT JOIN temples t ON t.id = al.temple_id
       ${whereClause}
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT $${params.length}`,
      params
    );

    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
