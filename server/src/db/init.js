import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { execSql, query } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function initDatabase({ forceReseed = false } = {}) {
  if (!forceReseed) {
    try {
      const check = await query(`
        SELECT
          (SELECT COUNT(*)::int FROM temples) AS temple_cnt,
          (SELECT COUNT(*)::int FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'platform_invoices' AND column_name = 'notes') AS has_latest_col
      `);
      if (check.rows[0]?.temple_cnt > 0 && check.rows[0]?.has_latest_col > 0) {
        if (!forceReseed) await seedDemoOperationalData();
        return { seeded: false, fastPath: true };
      }
    } catch {
      // Tables or columns not created yet — proceed with full schema & migrations
    }
  }

  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await execSql(schemaSql);

  // Idempotent migrations for existing databases
  await execSql(`
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS name_local VARCHAR(160);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS category VARCHAR(80) DEFAULT 'Shiva';
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS management_type VARCHAR(80) DEFAULT 'Private Trust';
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS address TEXT;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS country VARCHAR(80) DEFAULT 'India';
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS pincode VARCHAR(20);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS website_url VARCHAR(200);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS verification_status VARCHAR(30) DEFAULT 'pending';
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS trustee_name VARCHAR(140);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS trustee_phone VARCHAR(30);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS trustee_email VARCHAR(140);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS documents JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS enabled_modules JSONB NOT NULL DEFAULT '["overview","devotees","services","counter","bookings","finance","festivals","communications","roles"]'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS limit_overrides JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS branding JSONB NOT NULL DEFAULT '{"primary_color":"#E8751A","logo_url":"/images/asset_1.png","language":"en","currency":"INR","timezone":"Asia/Kolkata","date_format":"DD/MM/YYYY"}'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS archived_reason TEXT;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS receipt_tax_settings JSONB NOT NULL DEFAULT '{"receipt_prefix":"TMP","next_receipt_number":1001,"enable_80g":true,"reg_80g_number":"","enable_gst":false,"gstin":"","default_tax_pct":0,"enable_fcra":false,"donation_categories":["Daily Annadhanam","Goshala & Cow Care","Gopuram Heritage Restoration"]}'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS payment_settings JSONB NOT NULL DEFAULT '{"provider":"manual","mode":"test","key_id":"","secret_encrypted":"","upi_id":"","display_upi":true}'::jsonb;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS communication_settings JSONB NOT NULL DEFAULT '{"sender_name":"","sender_email":"","whatsapp_number":"","templates":{"booking_confirm":"Namaste {{devotee_name}}! Your {{service_name}} ({{booking_code}}) on {{date}} at {{time_slot}} is confirmed.","receipt":"Thank you {{devotee_name}} for your {{amount}} offering ({{receipt_no}}).","reminder":"Reminder: {{service_name}} tomorrow at {{time_slot}}."}}'::jsonb;
    ALTER TABLE temples DROP CONSTRAINT IF EXISTS temples_status_check;
    ALTER TABLE temples ADD CONSTRAINT temples_status_check CHECK (status IN ('verified', 'pending', 'rejected', 'suspended', 'inactive', 'changes_requested', 'archived'));

    ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_fa_enabled BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_fa_secret VARCHAR(120);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor', 'temple_admin', 'priest', 'accountant', 'counter_staff', 'devotee'));

    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS prices_by_currency JSONB NOT NULL DEFAULT '{"INR":{"monthly":0,"yearly":0},"USD":{"monthly":0,"yearly":0}}'::jsonb;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 14;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS grace_days INTEGER NOT NULL DEFAULT 7;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active';
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS custom_temple_id INTEGER;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS default_modules JSONB NOT NULL DEFAULT '["overview","devotees","services","counter","bookings","donations","finance","festivals","priest_staff","annadhanam","inventory","website","communications","reports_basic","reports_advanced","online_payments","whatsapp","sms","roles"]'::jsonb;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS default_limits JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS feature_bullets_override JSONB;

    ALTER TABLE temples ADD COLUMN IF NOT EXISTS suspension_type VARCHAR(30);
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS modules_overridden BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE temples ADD COLUMN IF NOT EXISTS temple_settings JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS grace_days INTEGER NOT NULL DEFAULT 7;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS payment_failed BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS last_payment_at TIMESTAMPTZ;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS last_payment_mode VARCHAR(40);
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS last_payment_ref VARCHAR(100);
    ALTER TABLE temple_subscriptions DROP CONSTRAINT IF EXISTS temple_subscriptions_status_check;
    ALTER TABLE temple_subscriptions ADD CONSTRAINT temple_subscriptions_status_check CHECK (status IN ('trial', 'active', 'grace', 'expired', 'suspended', 'paused', 'cancelled', 'pilot'));

    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS gst_pct NUMERIC(5, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(40);
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS payment_ref VARCHAR(100);
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS refund_reason TEXT;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
    ALTER TABLE platform_invoices DROP CONSTRAINT IF EXISTS platform_invoices_status_check;
    ALTER TABLE platform_invoices ADD CONSTRAINT platform_invoices_status_check CHECK (status IN ('paid', 'pending', 'unpaid', 'refunded', 'void'));

    INSERT INTO platform_settings (key, value, updated_by)
    VALUES ('billing_settings', '{"invoice_prefix":"INV","next_invoice_number":1001,"reminder_days_before":7,"show_maintenance_on_suspended_site":false,"maintenance_message":"Temple portal is temporarily paused for billing renewal."}'::jsonb, 'system')
    ON CONFLICT (key) DO NOTHING;

    UPDATE role_permissions
    SET can_view = FALSE, can_create = FALSE, can_edit = FALSE, can_delete = FALSE, can_approve = FALSE
    WHERE role_name = 'counter_staff' AND module IN ('Settings & RBAC', 'Finance Ledger');
    UPDATE role_permissions
    SET can_view = FALSE, can_create = FALSE, can_edit = FALSE, can_delete = FALSE, can_approve = FALSE
    WHERE role_name = 'accountant' AND module = 'Settings & RBAC';

    ALTER TABLE counter_day_closes ADD COLUMN IF NOT EXISTS opening_float NUMERIC(12, 2) NOT NULL DEFAULT 0;
    ALTER TABLE counter_day_closes ADD COLUMN IF NOT EXISTS approved_by VARCHAR(140);
    ALTER TABLE counter_day_closes ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
    ALTER TABLE counter_day_closes DROP CONSTRAINT IF EXISTS counter_day_closes_status_check;
    ALTER TABLE counter_day_closes ADD CONSTRAINT counter_day_closes_status_check CHECK (status IN ('locked', 'pending_approval', 'reopened'));

    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_split JSONB;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS family_members JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS discount_reason TEXT;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS channel VARCHAR(30) NOT NULL DEFAULT 'counter';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_reason TEXT;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS rescheduled_from JSONB;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMPTZ;
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
    ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (status IN ('confirmed', 'pending', 'completed', 'cancelled', 'no_show', 'waitlist'));

    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS area VARCHAR(100);
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS consent JSONB NOT NULL DEFAULT '{"whatsapp":true,"sms":true,"email":true}'::jsonb;
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS family_members JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS occasions JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE devotees ADD COLUMN IF NOT EXISTS last_visit_at DATE;

    ALTER TABLE donations ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE donations ADD COLUMN IF NOT EXISTS sponsor_date DATE;

    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS vendor_name VARCHAR(140);
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS attachment_url TEXT;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS source_type VARCHAR(30) DEFAULT 'manual';
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS source_id INTEGER;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS created_by_email VARCHAR(140);
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS approved_by_email VARCHAR(140);
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS reversed_entry_id INTEGER;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS bank_account_id INTEGER;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS is_settled BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_status_check;
    ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_status_check CHECK (status IN ('reconciled', 'pending', 'pending_approval', 'approved', 'rejected', 'flagged', 'reversed'));

    ALTER TABLE donations ADD COLUMN IF NOT EXISTS festival_id INTEGER;
    ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS festival_id INTEGER;

    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS capacity INTEGER DEFAULT 500;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS registered_count INTEGER DEFAULT 0;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS schedule JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS sponsorships JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS volunteer_duties JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS poster_url TEXT;
    ALTER TABLE festivals ADD COLUMN IF NOT EXISTS published BOOLEAN NOT NULL DEFAULT TRUE;

    ALTER TABLE seva_messages ADD COLUMN IF NOT EXISTS assigned_to VARCHAR(140);
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS segment_filter JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40);
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE temple_subscriptions ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40);
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE platform_invoices ADD COLUMN IF NOT EXISTS notes TEXT;
  `);

  const platformAreas = ['Temples', 'Verification', 'Plans', 'Billing', 'Users', 'Tickets', 'Settings', 'Audit'];
  const platformDefaults = {
    super_admin: () => ({ v: true, c: true, e: true, d: true, a: true, imp: true }),
    platform_admin: (area) => ({
      v: true,
      c: area !== 'Users',
      e: area !== 'Users' && area !== 'Settings',
      d: false,
      a: area === 'Verification' || area === 'Temples',
      imp: area === 'Temples',
    }),
    support_executive: (area) => ({
      v: area === 'Temples' || area === 'Tickets',
      c: area === 'Tickets',
      e: area === 'Tickets',
      d: false,
      a: false,
      imp: area === 'Temples',
    }),
    platform_finance: (area) => ({
      v: area === 'Billing' || area === 'Plans' || area === 'Temples',
      c: area === 'Billing',
      e: area === 'Billing',
      d: false,
      a: area === 'Billing',
      imp: false,
    }),
    read_only_auditor: (area) => ({
      v: area !== 'Settings',
      c: false,
      e: false,
      d: false,
      a: false,
      imp: false,
    }),
  };

  for (const [role, fn] of Object.entries(platformDefaults)) {
    for (const area of platformAreas) {
      const p = fn(area);
      await query(
        `INSERT INTO platform_role_permissions (role_name, area, can_view, can_create, can_edit, can_delete, can_approve, can_impersonate)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (role_name, area) DO NOTHING`,
        [role, area, p.v, p.c, p.e, p.d, p.a, p.imp]
      );
    }
  }

  await query(`
    UPDATE temples
    SET verification_status = CASE
      WHEN status IN ('verified', 'pending', 'rejected', 'changes_requested') THEN status
      ELSE COALESCE(verification_status, 'verified')
    END
    WHERE verification_status IS NULL OR (status = 'verified' AND verification_status = 'pending')
  `);

  await query(`ALTER TABLE donations ADD COLUMN IF NOT EXISTS show_on_donor_wall BOOLEAN NOT NULL DEFAULT FALSE`);
  await query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS sanctum_status VARCHAR(24) NOT NULL DEFAULT 'queued'`);
  await query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS prep_checklist JSONB NOT NULL DEFAULT '{"kalasam":false,"flowers":false,"dravya":false,"deepam":false,"prasad":false}'::jsonb`);
  await query(`
    UPDATE role_permissions
    SET can_view = FALSE, can_create = FALSE, can_edit = FALSE, can_delete = FALSE, can_approve = FALSE
    WHERE role_name = 'priest' AND module IN ('Finance Ledger', 'Donations', 'Settings & RBAC')
  `);

  const existing = await query('SELECT COUNT(*)::int AS cnt FROM temples');
  if (existing.rows[0].cnt > 0 && !forceReseed) {
    const existingAudit = await query('SELECT COUNT(*)::int AS cnt FROM audit_logs');
    if (existingAudit.rows[0].cnt === 0) {
      await query(`
        INSERT INTO audit_logs (actor_email, actor_role, action, entity_type, entity_id, temple_id, new_value)
        VALUES
          ('superadmin@templeos.in', 'super_admin', 'platform.initialized', 'platform_settings', 'feature_flags', NULL, '{"demo_mode_enabled":true,"seeded":true}'::jsonb),
          ('superadmin@templeos.in', 'super_admin', 'temple.verified', 'temple', '1', 1, '{"status":"verified","name":"Sri Kapaleeshwarar Temple"}'::jsonb),
          ('admin@kapaleeshwarar.org', 'temple_admin', 'darshan.updated', 'live_darshan_updates', '1', 1, '{"darshan_status":"Sarva Darshan Open","queue_wait_mins":15}'::jsonb)
      `);
    }
    const existingMedia = await query('SELECT COUNT(*)::int AS cnt FROM temple_media');
    if (existingMedia.rows[0].cnt === 0) {
      await query(`
        INSERT INTO temple_media (temple_id, category, url, title_en, title_ta, alt_en, alt_ta, crop_focus, is_hero, is_gallery)
        VALUES
          (1, 'temple', '/images/temple-hero.png', 'Sri Kapaleeshwarar Rajagopuram', 'ஸ்ரீ கபாலீஸ்வரர் ராஜகோபுரம்', 'Golden hour view of Sri Kapaleeshwarar Temple gopuram in Mylapore', 'மயிலாப்பூர் ஸ்ரீ கபாலீஸ்வரர் கோவில் ராஜகோபுரம்', 'center', TRUE, TRUE),
          (1, 'deity', '/images/deity-sanctum.png', 'Sanctum Deepam & Sacred Offerings', 'கருவறை தீபம் மற்றும் புனித அர்ச்சனை', 'Brass kuthuvilakku oil lamp with jasmine and marigold garlands', 'மல்லிகை மற்றும் சாமந்தி மாலையுடன் பித்தளை குத்துவிளக்கு', 'center', FALSE, TRUE),
          (1, 'festival', '/images/festival-deepam.png', 'Karthigai Deepam Mahotsavam', 'கார்த்திகை தீபப் பெருவிழா', 'Rows of glowing ghee oil lamps lit on temple stone steps', 'கோவில் படிக்கட்டுகளில் ஏற்றப்பட்ட கார்த்திகை தீப விளக்குகள்', 'center', FALSE, TRUE),
          (1, 'annadhanam', '/images/annadhanam-prasad.png', 'Daily Annadhanam Prasadam', 'தினசரி அன்னதான பிரசாதம்', 'Traditional South Indian Annadhanam served on fresh banana leaf', 'வாழை இலையில் பரிமாறப்படும் திருக்கோவில் அன்னதான பிரசாதம்', 'center', FALSE, TRUE)
      `);
    }
    return { seeded: false };
  }

  if (forceReseed) {
    await execSql(`
      TRUNCATE notification_logs, seva_messages, announcements, live_darshan_updates,
               festivals, ledger_entries, donations, bookings, devotees, poojas_services,
               role_permissions, users, temples, subscription_plans RESTART IDENTITY CASCADE;
    `);
  }

  // 1. Subscription Plans
  await query(`
    INSERT INTO subscription_plans (name, tagline, price_monthly, price_yearly, is_popular, features, max_staff, max_monthly_bookings)
    VALUES
      ('Starter', 'For neighborhood shrines & daily poojas', 1499, 14990, false,
       '["Up to 5 Staff Accounts","500 Monthly Pooja Bookings","Basic Receipt Printing","Email Support"]'::jsonb, 5, 500),
      ('Standard', 'For growing temples with festival crowds', 3999, 39990, false,
       '["Up to 15 Staff Accounts","2,500 Monthly Bookings","80G Donation Receipts","SMS & WhatsApp Templates","Multi-language Portal"]'::jsonb, 15, 2500),
      ('Professional', 'Complete trust ledger, comms & mobile app', 7999, 79990, true,
       '["Up to 40 Staff Accounts","Unlimited Bookings","Trust Finance & Reconciliation","Devotee Mobile App + Live Darshan","Two-Way Seva Helpdesk"]'::jsonb, 40, 50000),
      ('Enterprise', 'Multi-temple trusts & heritage networks', 18999, 189990, false,
       '["Unlimited Staff & Multi-Branch","Custom Domain & Dedicated DB","Audit Trail & RBAC Matrix","Priority 24/7 Priest & Ops Support","API & Webhook Integrations"]'::jsonb, 999, 999999)
  `);

  // 2. Temples
  await query(`
    INSERT INTO temples (name, slug, deity, city, state, trust_name, reg_number, phone, email, timings, status, verification_notes, plan_id, verified_at)
    VALUES
      ('Sri Kapaleeshwarar Temple', 'kapaleeshwarar', 'Lord Shiva & Karpagambal', 'Mylapore, Chennai', 'Tamil Nadu',
       'Sri Kapaleeshwarar Devasthanam Trust', 'TN-HRCE-00142', '+91 44 2464 1670', 'admin@kapaleeshwarar.org',
       '05:30 AM - 12:30 PM, 04:00 PM - 09:30 PM', 'verified', 'HRCE verified heritage temple.', 3, NOW() - INTERVAL '45 days'),
      ('Sri Lakshmi Narasimha Temple', 'lakshmi-narasimha', 'Lord Narasimha Swamy', 'Yadadri', 'Telangana',
       'Yadadri Narasimha Seva Trust', 'TS-ENDOW-00891', '+91 8685 236 600', 'trust@yadadrinarasimha.org',
       '04:30 AM - 01:00 PM, 03:30 PM - 09:30 PM', 'pending', 'Trust deed uploaded; awaiting bank mandate confirmation.', 3, NULL),
      ('Sri Meenakshi Sundareswarar Temple', 'meenakshi-madurai', 'Goddess Meenakshi & Sundareswarar', 'Madurai', 'Tamil Nadu',
       'Madurai Meenakshi Amman Trust', 'TN-HRCE-00018', '+91 452 234 4360', 'office@maduraimeenakshi.org',
       '05:00 AM - 12:30 PM, 04:00 PM - 10:00 PM', 'verified', 'Verified Enterprise trust.', 4, NOW() - INTERVAL '120 days'),
      ('Sri Chamundeshwari Hill Temple', 'chamundeshwari-mysuru', 'Goddess Chamundeshwari', 'Mysuru', 'Karnataka',
       'Chamundi Hill Endowment Trust', 'KA-MUZ-00412', '+91 821 259 0127', 'seva@chamundihill.org',
       '07:30 AM - 02:00 PM, 03:30 PM - 09:00 PM', 'pending', 'Pending priest KYC documents.', 2, NULL)
  `);

  // 3. Users (password: Temple@123 for all demo accounts)
  const hash = await bcrypt.hash('Temple@123', 10);
  await query(`
    INSERT INTO users (temple_id, full_name, email, phone, password_hash, role, preferred_language)
    VALUES
      (NULL, 'Arvind Narayan', 'superadmin@templeos.in', '+91 98400 10001', $1, 'super_admin', 'en'),
      (1, 'Meenakshi Sundaram', 'admin@kapaleeshwarar.org', '+91 98400 20001', $1, 'temple_admin', 'ta'),
      (1, 'Pt. Subramanian Shastri', 'priest@kapaleeshwarar.org', '+91 98400 20002', $1, 'priest', 'ta'),
      (1, 'Raghavan Iyer', 'finance@kapaleeshwarar.org', '+91 98400 20003', $1, 'accountant', 'en'),
      (1, 'Karthik Venkat', 'counter@kapaleeshwarar.org', '+91 98400 20004', $1, 'counter_staff', 'ta'),
      (1, 'Ananya Krishnan', 'devotee@templeos.in', '+91 98400 30001', $1, 'devotee', 'en')
  `, [hash]);

  // 4. Role Permissions
  const modules = ['Overview', 'Devotees', 'Poojas & Services', 'Bookings', 'Donations', 'Finance Ledger', 'Communications', 'Settings & RBAC'];
  const roleDefaults = {
    temple_admin: { view: true, create: true, edit: true, del: true, approve: true },
    priest: { view: true, create: true, edit: true, del: false, approve: false },
    accountant: { view: true, create: true, edit: true, del: false, approve: true },
    counter_staff: { view: true, create: true, edit: false, del: false, approve: false },
    devotee: { view: true, create: false, edit: false, del: false, approve: false },
  };
  for (const [role, perms] of Object.entries(roleDefaults)) {
    for (const mod of modules) {
      const isRestrictedCounterSettings = role === 'counter_staff' && mod === 'Settings & RBAC';
      const isRestrictedAccountantSettings = role === 'accountant' && mod === 'Settings & RBAC';
      const deniedSettings = isRestrictedCounterSettings || isRestrictedAccountantSettings;
      await query(`
        INSERT INTO role_permissions (role_name, module, can_view, can_create, can_edit, can_delete, can_approve)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [role, mod, deniedSettings ? false : perms.view, deniedSettings ? false : perms.create, deniedSettings ? false : perms.edit, deniedSettings ? false : perms.del, deniedSettings ? false : perms.approve]);
    }
  }

  // 5. Poojas & Services (Temple 1)
  await query(`
    INSERT INTO poojas_services (temple_id, name, category, deity, duration_mins, price, description, schedule_slots)
    VALUES
      (1, 'Rudra Abhishekam', 'Abhishekam', 'Lord Kapaleeshwarar', 45, 751, 'Sacred Panchamrita & Rudram chanting abhishekam in the sanctum.', '["06:30 AM","08:30 AM","05:30 PM"]'::jsonb),
      (1, 'Navagraha Archana', 'Archana', 'Navagraha Sannidhi', 20, 251, 'Planetary peace archana with nine-grain offering and sankalpa.', '["07:00 AM","10:00 AM","06:00 PM"]'::jsonb),
      (1, 'Karpagambal Kumkum Archana', 'Archana', 'Goddess Karpagambal', 30, 351, 'Lalita Sahasranama kumkum archana for family wellbeing.', '["08:00 AM","11:00 AM","05:00 PM"]'::jsonb),
      (1, 'Ganapathi Homam', 'Homam', 'Sri Vinayagar', 90, 2501, 'Vedic fire ritual for auspicious beginnings and obstacle removal.', '["06:00 AM","09:00 AM"]'::jsonb),
      (1, 'Annadhanam Seva Sponsorship', 'Annadhanam', 'Temple Annakoodam', 60, 5001, 'Sponsor full midday sacred meal for 100 visiting devotees.', '["12:00 PM"]'::jsonb),
      (1, 'Pradosham Special Pooja', 'Festival Seva', 'Lord Nandikeshwarar', 60, 1101, 'Trayodashi evening special abhishekam and deeparadhana.', '["04:30 PM","06:00 PM"]'::jsonb)
  `);

  // 6. Devotees
  await query(`
    INSERT INTO devotees (temple_id, full_name, phone, email, gotra, nakshatra, rashi, preferred_language, notes)
    VALUES
      (1, 'Ananya Krishnan', '+91 98400 30001', 'devotee@templeos.in', 'Bharadwaja', 'Rohini', 'Vrishabha', 'en', 'Regular Pradosham sponsor'),
      (1, 'Suresh Balasubramanian', '+91 98401 44512', 'suresh.bala@example.com', 'Kashyapa', 'Ashwini', 'Mesha', 'ta', 'Prefers Tamil sankalpa'),
      (1, 'Lakshmi Narayanan', '+91 94440 88219', 'lakshmi.n@example.com', 'Vasishta', 'Swati', 'Tula', 'ta', 'Annual Annadhanam donor'),
      (1, 'Vikramaditya Rao', '+91 99001 77321', 'vikram.rao@example.com', 'Atreya', 'Pushya', 'Karkata', 'te', 'Visits during Karthigai Deepam')
  `);

  // 7. Bookings
  await query(`
    INSERT INTO bookings (temple_id, booking_code, devotee_id, devotee_name, devotee_phone, gotra, nakshatra, service_id, service_name, booking_date, time_slot, priest_name, payment_mode, amount, status, sankalpa_notes)
    VALUES
      (1, 'BK-2026-1041', 1, 'Ananya Krishnan', '+91 98400 30001', 'Bharadwaja', 'Rohini', 1, 'Rudra Abhishekam', CURRENT_DATE, '06:30 AM', 'Pt. Subramanian Shastri', 'UPI', 751, 'confirmed', 'Family health & peace'),
      (1, 'BK-2026-1042', 2, 'Suresh Balasubramanian', '+91 98401 44512', 'Kashyapa', 'Ashwini', 2, 'Navagraha Archana', CURRENT_DATE, '10:00 AM', 'Pt. Venkatesh', 'Cash', 251, 'confirmed', 'Daughter exam success'),
      (1, 'BK-2026-1043', 3, 'Lakshmi Narayanan', '+91 94440 88219', 'Vasishta', 'Swati', 3, 'Karpagambal Kumkum Archana', CURRENT_DATE, '05:00 PM', 'Pt. Subramanian Shastri', 'Card', 351, 'pending', 'Wedding anniversary sankalpa'),
      (1, 'BK-2026-1044', 4, 'Vikramaditya Rao', '+91 99001 77321', 'Atreya', 'Pushya', 4, 'Ganapathi Homam', CURRENT_DATE + INTERVAL '1 day', '06:00 AM', 'Pt. Narasimhan', 'UPI', 2501, 'confirmed', 'New venture Griha Pravesh')
  `);

  // 8. Donations
  await query(`
    INSERT INTO donations (temple_id, receipt_no, devotee_id, donor_name, donor_phone, donor_email, cause, amount, payment_method, is_80g, message)
    VALUES
      (1, 'DON-80G-9012', 3, 'Lakshmi Narayanan', '+91 94440 88219', 'lakshmi.n@example.com', 'Daily Annadhanam', 11000, 'UPI', true, 'In memory of parents'),
      (1, 'DON-80G-9013', 1, 'Ananya Krishnan', '+91 98400 30001', 'devotee@templeos.in', 'Goshala & Cow Care', 5001, 'NetBanking', true, 'Monthly Gau Seva'),
      (1, 'DON-80G-9014', 4, 'Vikramaditya Rao', '+91 99001 77321', 'vikram.rao@example.com', 'Gopuram Heritage Restoration', 25000, 'Card', true, 'For Karthigai renovation')
  `);

  // 9. Ledger Entries
  await query(`
    INSERT INTO ledger_entries (temple_id, entry_date, entry_type, category, description, reference_code, amount, payment_mode, status)
    VALUES
      (1, CURRENT_DATE, 'income', 'Pooja & Seva', 'Counter & Online Pooja Collections', 'BK-BATCH-1211', 18450, 'UPI / Cash', 'reconciled'),
      (1, CURRENT_DATE, 'income', 'Donations (80G)', 'Annadhanam & Goshala Offerings', 'DON-BATCH-901', 41001, 'UPI / NetBanking', 'reconciled'),
      (1, CURRENT_DATE - INTERVAL '1 day', 'expense', 'Prasadam & Kitchen', 'Rice, Ghee & Vegetables for Annadhanam', 'EXP-KIT-441', 12400, 'Bank Transfer', 'reconciled'),
      (1, CURRENT_DATE - INTERVAL '2 days', 'expense', 'Priest Dakshina & Staff', 'Weekly Veda Parayanam & Archaka Stipend', 'EXP-STF-209', 24500, 'Bank Transfer', 'reconciled'),
      (1, CURRENT_DATE - INTERVAL '3 days', 'expense', 'Flowers & Deepam', 'Jasmine garlands, Bilva leaves & Gingelly oil', 'EXP-FLW-118', 6850, 'Cash', 'pending')
  `);

  // 10. Festivals
  await query(`
    INSERT INTO festivals (temple_id, title, festival_date, description, expected_devotees, budget, status)
    VALUES
      (1, 'Karthigai Deepam Mahotsavam', CURRENT_DATE + INTERVAL '4 days', '1,008 clay lamps lit across the temple tank & gopuram with Maha Deeparadhana.', 12000, 185000, 'upcoming'),
      (1, 'Arudra Darshanam (Thiruvathirai)', CURRENT_DATE + INTERVAL '18 days', 'Grand Nataraja Abhishekam at 04:00 AM and street procession.', 8500, 140000, 'upcoming'),
      (1, 'Pradosham Mahotsavam', CURRENT_DATE + INTERVAL '2 days', 'Special Nandikeshwarar Abhishekam & silver Rishaba Vahana.', 3500, 45000, 'upcoming')
  `);

  // 11. Live Darshan Status (Communication Feature)
  await query(`
    INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status, advisory_note, updated_by)
    VALUES
      (1, 'Sarva Darshan Open', 15, 'Sayarakshai Deeparadhana', '06:30 PM', 'Annadhanam & Laddu Prasadam Available',
       'East Gopuram senior citizen queue is open. Mobile phones in silent mode inside Prakaram.', 'Meenakshi Sundaram')
  `);

  // 12. Announcements (Communication Feature)
  await query(`
    INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count, created_by)
    VALUES
      (1, 'Karthigai Deepam — 1,008 Lamps Sponsorship Open',
       'Devotees are invited to sponsor sacred ghee lamps for Karthigai Deepam Mahotsavam. Prasadam & Deepam Kumkum will be distributed at the East Mandapam.',
       'all_devotees', 'in_app', 'en', 'festival', 1420, 'Meenakshi Sundaram'),
      (1, 'Pradosham Abhishekam Timing Update',
       'This Saturday Pradosham Abhishekam begins promptly at 04:30 PM. Booked devotees are requested to arrive 20 minutes early for Sankalpa.',
       'booked_today', 'whatsapp_template', 'ta', 'urgent', 215, 'Pt. Subramanian Shastri')
  `);

  // 13. Seva Messages (Two-way Devotee <-> Temple Helpdesk)
  await query(`
    INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, category, subject, message, status, reply_text, replied_by, replied_at)
    VALUES
      (1, 'Ananya Krishnan', '+91 98400 30001', 'devotee@templeos.in', 'Sankalpa Query',
       'Can I add 4 family members to Rudra Abhishekam Sankalpa?',
       'Namaste! I booked Rudra Abhishekam for tomorrow morning. Can my parents and spouse names with Bharadwaja Gotra be included in the Sankalpa?',
       'replied',
       'Namaste Ananya ji! Yes, please share all 4 names and Nakshatras at the counter or here — Pt. Subramanian Shastri will include them in the morning Sankalpa.',
       'Pt. Subramanian Shastri', NOW() - INTERVAL '2 hours'),
      (1, 'Suresh Balasubramanian', '+91 98401 44512', 'suresh.bala@example.com', '80G Receipt',
       'Need PDF copy of Annadhanam 80G receipt',
       'Vanakkam, I donated ₹5,001 last week via UPI. Could you please resend the 80G tax exemption receipt to my email?',
       'open', NULL, NULL, NULL)
  `);

  // 14. Notification Logs
  await query(`
    INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
    VALUES
      (1, 'Ananya Krishnan', '+91 98400 30001', 'WhatsApp', 'pooja_booking_confirmed',
       'Namaste Ananya Krishnan! Your Rudra Abhishekam (BK-2026-1041) at 06:30 AM is confirmed. Gotra: Bharadwaja.', 'delivered'),
      (1, 'Lakshmi Narayanan', '+91 94440 88219', 'Email', 'donation_80g_receipt',
       'Thank you for your ₹11,000 offering toward Daily Annadhanam. Receipt DON-80G-9012 is attached.', 'delivered')
  `);

  // 15. Initial Audit Logs & Temple Media (after temples exist)
  await query(`
    INSERT INTO audit_logs (actor_email, actor_role, action, entity_type, entity_id, temple_id, new_value)
    VALUES
      ('superadmin@templeos.in', 'super_admin', 'platform.initialized', 'platform_settings', 'feature_flags', NULL, '{"demo_mode_enabled":true,"seeded":true}'::jsonb),
      ('superadmin@templeos.in', 'super_admin', 'temple.verified', 'temple', '1', 1, '{"status":"verified","name":"Sri Kapaleeshwarar Temple"}'::jsonb),
      ('admin@kapaleeshwarar.org', 'temple_admin', 'darshan.updated', 'live_darshan_updates', '1', 1, '{"darshan_status":"Sarva Darshan Open","queue_wait_mins":15}'::jsonb)
  `);

  await query(`
    INSERT INTO temple_media (temple_id, category, url, title_en, title_ta, alt_en, alt_ta, crop_focus, is_hero, is_gallery)
    VALUES
      (1, 'temple', '/images/temple-hero.png', 'Sri Kapaleeshwarar Rajagopuram', 'ஸ்ரீ கபாலீஸ்வரர் ராஜகோபுரம்', 'Golden hour view of Sri Kapaleeshwarar Temple gopuram in Mylapore', 'மயிலாப்பூர் ஸ்ரீ கபாலீஸ்வரர் கோவில் ராஜகோபுரம்', 'center', TRUE, TRUE),
      (1, 'deity', '/images/deity-sanctum.png', 'Sanctum Deepam & Sacred Offerings', 'கருவறை தீபம் மற்றும் புனித அர்ச்சனை', 'Brass kuthuvilakku oil lamp with jasmine and marigold garlands', 'மல்லிகை மற்றும் சாமந்தி மாலையுடன் பித்தளை குத்துவிளக்கு', 'center', FALSE, TRUE),
      (1, 'festival', '/images/festival-deepam.png', 'Karthigai Deepam Mahotsavam', 'கார்த்திகை தீபப் பெருவிழா', 'Rows of glowing ghee oil lamps lit on temple stone steps', 'கோவில் படிக்கட்டுகளில் ஏற்றப்பட்ட கார்த்திகை தீப விளக்குகள்', 'center', FALSE, TRUE),
      (1, 'annadhanam', '/images/annadhanam-prasad.png', 'Daily Annadhanam Prasadam', 'தினசரி அன்னதான பிரசாதம்', 'Traditional South Indian Annadhanam served on fresh banana leaf', 'வாழை இலையில் பரிமாறப்படும் திருக்கோவில் அன்னதான பிரசாதம்', 'center', FALSE, TRUE)
  `);

  await seedDemoOperationalData();
  return { seeded: true };
}

export async function seedDemoOperationalData() {
  // Never populate demo operational data in production.
  if (process.env.NODE_ENV === 'production') {
    return { skipped: true, reason: 'production' };
  }
  try {
    const templeRes = await query('SELECT id FROM temples ORDER BY id ASC LIMIT 1');
    const templeId = templeRes.rows[0]?.id;
    if (!templeId) return;

    const count = async (table, where = '', params = []) =>
      (await query(`SELECT COUNT(*)::int AS cnt FROM ${table} ${where}`, params)).rows[0].cnt;

    const usersRes = await query(
      `SELECT id, email, full_name, role FROM users WHERE temple_id = $1 ORDER BY id ASC`,
      [templeId]
    );
    const usersByEmail = Object.fromEntries(usersRes.rows.map((u) => [u.email, u.id]));
    const adminUserId = usersByEmail['admin@kapaleeshwarar.org'] || null;
    const superRes = await query(`SELECT id, email FROM users WHERE role = 'super_admin' ORDER BY id ASC LIMIT 1`);
    const superUser = superRes.rows[0] || null;

    // 1. Priests & staff roster / leave queue
    if ((await count('staff_schedules_leaves', 'WHERE temple_id = $1', [templeId])) === 0) {
      await query(
        `INSERT INTO staff_schedules_leaves
           (temple_id, user_id, staff_name, role_type, department, specialization, shift_date, shift_slot, duty_note, leave_status, attendance)
         VALUES
           ($1, $2, 'Pt. Subramanian Shastri', 'priest', 'Sanctum', 'Rudra Abhishekam & Veda Parayanam', CURRENT_DATE, 'Morning (06:00 - 12:30)', 'Sanctum abhishekam lead', 'on_duty', 'present'),
           ($1, $3, 'Raghavan Iyer', 'accountant', 'Accounts', 'Trust ledger & 80G receipts', CURRENT_DATE, 'Morning (09:00 - 05:00)', 'Monthly ledger reconciliation', 'on_duty', 'present'),
           ($1, $4, 'Karthik Venkat', 'counter_staff', 'Counter', 'Pooja counter & receipt printing', CURRENT_DATE + INTERVAL '1 day', 'Evening (04:00 - 09:30)', 'Festival counter support', 'leave_pending', 'pending'),
           ($1, $2, 'Pt. Subramanian Shastri', 'priest', 'Sanctum', 'Pradosham special pooja', CURRENT_DATE + INTERVAL '2 days', 'Evening (04:00 - 09:30)', 'Pradosham abhishekam', 'leave_approved', 'on_leave')`,
        [
          templeId,
          usersByEmail['priest@kapaleeshwarar.org'] || null,
          usersByEmail['finance@kapaleeshwarar.org'] || null,
          usersByEmail['counter@kapaleeshwarar.org'] || null,
        ]
      );
    }

    // 2. Annadhanam sessions
    if ((await count('annadhanam_logs', 'WHERE temple_id = $1', [templeId])) === 0) {
      await query(
        `INSERT INTO annadhanam_logs (temple_id, service_date, session_name, meal_count, sponsor_name, volunteers, inventory_used, notes)
         VALUES
           ($1, CURRENT_DATE, 'Midday Annadhanam', 250, 'Lakshmi Narayanan', 'Meenakshi Sundaram, Karthik Venkat', 'Raw Rice 25 kg, Ghee 1.5 kg, Vegetables', 'Daily sacred meal served on banana leaf'),
           ($1, CURRENT_DATE - INTERVAL '1 day', 'Evening Prasadam', 180, 'Ananya Krishnan', 'Karthik Venkat', 'Raw Rice 18 kg, Jaggery 4 kg', 'Special Friday evening prasadam distribution'),
           ($1, CURRENT_DATE - INTERVAL '2 days', 'Midday Annadhanam', 320, 'Vikramaditya Rao', 'Meenakshi Sundaram, Volunteers', 'Raw Rice 32 kg, Ghee 2 kg, Vegetables', 'Karthigai Deepam seva meal')`,
        [templeId]
      );
    }

    // 3. Inventory items & movements
    if ((await count('inventory_items', 'WHERE temple_id = $1', [templeId])) === 0) {
      await query(
        `INSERT INTO inventory_items (temple_id, name, category, unit, quantity, min_threshold, vendor_name, item_type, next_maintenance_date)
         VALUES
           ($1, 'Gingelly Oil (Deepam)', 'Pooja Samagri', 'litre', 8, 10, 'Sri Murugan Oil Traders', 'consumable', NULL),
           ($1, 'Raw Rice (Annadhanam)', 'Annadhanam', 'kg', 120, 40, 'Mylapore Wholesale Grains', 'consumable', NULL),
           ($1, 'Pure Ghee', 'Pooja Samagri', 'kg', 4.5, 5, 'Aavin Dairy', 'consumable', NULL),
           ($1, 'Jasmine & Bilva Garland', 'Flowers', 'bunch', 40, 15, 'Mylapore Flower Market', 'consumable', NULL),
           ($1, 'Brass Kuthuvilakku', 'Assets', 'unit', 12, 2, 'Swamimalai Brass Works', 'asset', CURRENT_DATE + INTERVAL '90 days')`,
        [templeId]
      );
      if ((await count('inventory_movements', 'WHERE temple_id = $1', [templeId])) === 0) {
        const itemRes = await query(`SELECT id, name FROM inventory_items WHERE temple_id = $1`, [templeId]);
        const itemIdByName = Object.fromEntries(itemRes.rows.map((r) => [r.name, r.id]));
        const actorEmail = 'admin@kapaleeshwarar.org';
        const movements = [
          ['Gingelly Oil (Deepam)', 'out', 2, 'Morning deeparadhana refill'],
          ['Raw Rice (Annadhanam)', 'in', 50, 'Annadhanam stock replenishment'],
          ['Pure Ghee', 'out', 1.5, 'Special abhishekam offering'],
          ['Jasmine & Bilva Garland', 'in', 20, 'Daily flower delivery'],
        ];
        for (const [itemName, movementType, qty, reason] of movements) {
          const itemId = itemIdByName[itemName];
          if (!itemId) continue;
          await query(
            `INSERT INTO inventory_movements (temple_id, item_id, movement_type, quantity, reason, actor_email)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [templeId, itemId, movementType, qty, reason, actorEmail]
          );
        }
      }
    }

    // 4. Reports Centre presets
    if ((await count('saved_report_schedules', 'WHERE temple_id = $1', [templeId])) === 0) {
      await query(
        `INSERT INTO saved_report_schedules (temple_id, name, report_type, filters, schedule_cron, recipient_email)
         VALUES
           ($1, 'Daily Collection to Trustee', 'daily_collection', '{}'::jsonb, 'daily', 'trustee@kapaleeshwarar.org'),
           ($1, 'Weekly Annadhanam & Inventory Summary', 'weekly_summary', '{}'::jsonb, 'weekly', 'trustee@kapaleeshwarar.org')`,
        [templeId]
      );
    }

    // 5. Support tickets (shared by temple-admin /admin/support and super-admin /super/tickets)
    if ((await count('support_tickets')) === 0) {
      const ticketRes = await query(
        `INSERT INTO support_tickets
           (ticket_code, temple_id, created_by_user_id, created_by_email, subject, category, priority, status, assigned_to_user_id, assigned_to_email, sla_due_at, resolved_at)
         VALUES
           ('TKT-2026-4101', $1, $2, 'admin@kapaleeshwarar.org', '80G receipt PDF not downloading on mobile', 'Technical', 'high', 'open', $3, $4, NOW() + INTERVAL '18 hours', NULL),
           ('TKT-2026-4102', $1, $2, 'admin@kapaleeshwarar.org', 'Add Tamil receipt template for Karthigai Deepam', 'Customization', 'medium', 'in_progress', $3, $4, NOW() + INTERVAL '2 days', NULL)
         RETURNING id, ticket_code`,
        [templeId, adminUserId, superUser?.id || null, superUser?.email || 'superadmin@templeos.in']
      );
      if ((await count('support_ticket_messages')) === 0) {
        const byCode = Object.fromEntries(ticketRes.rows.map((r) => [r.ticket_code, r.id]));
        const t1 = byCode['TKT-2026-4101'];
        const t2 = byCode['TKT-2026-4102'];
        if (t1) {
          await query(
            `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message)
             VALUES
               ($1, $2, 'admin@kapaleeshwarar.org', 'temple_admin', FALSE, 'Devotees on mobile cannot download the 80G receipt PDF after the latest update. Please check the print layout.'),
               ($1, $3, 'superadmin@templeos.in', 'super_admin', FALSE, 'Namaste! We are reproducing the mobile PDF issue and will share a fix update shortly.'),
               ($1, $3, 'superadmin@templeos.in', 'super_admin', TRUE, 'Internal: verify PDF font embedding before release.')`,
            [t1, adminUserId, superUser?.id || null]
          );
        }
        if (t2) {
          await query(
            `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message)
             VALUES
               ($1, $2, 'admin@kapaleeshwarar.org', 'temple_admin', FALSE, 'Please add a Tamil receipt template for the upcoming Karthigai Deepam donation receipts.'),
               ($1, $3, 'superadmin@templeos.in', 'super_admin', FALSE, 'We have scheduled this customization for the next maintenance window.')`,
            [t2, adminUserId, superUser?.id || null]
          );
        }
      }
    }

    // 6. Subscriptions across temples (powers /super/subscriptions, /super/revenue, /super/overview)
    if ((await count('temple_subscriptions')) === 0) {
      const templesRes = await query(`SELECT id FROM temples ORDER BY id ASC LIMIT 4`);
      const plansRes = await query(`SELECT id, name FROM subscription_plans`);
      const planId = Object.fromEntries(plansRes.rows.map((p) => [p.name, p.id]));
      const configs = [
        { plan: 'Professional', status: 'active', cycle: 'monthly', amount: 7999, startOffset: -25, endOffset: 5, paymentMode: 'UPI', ref: 'UTR-DEMO-1001', paid: true },
        { plan: 'Professional', status: 'trial', cycle: 'monthly', amount: 0, startOffset: -3, endOffset: 11, paymentMode: 'pay_later', ref: null, paid: false },
        { plan: 'Enterprise', status: 'active', cycle: 'yearly', amount: 189990, startOffset: -40, endOffset: 325, paymentMode: 'Bank Transfer', ref: 'NEFT-DEMO-2002', paid: true },
        { plan: 'Standard', status: 'grace', cycle: 'monthly', amount: 3999, startOffset: -32, endOffset: -2, paymentMode: 'pay_later', ref: null, paid: false, failed: true },
      ];
      for (let i = 0; i < templesRes.rows.length; i += 1) {
        const t = templesRes.rows[i];
        const c = configs[i] || configs[configs.length - 1];
        await query(
          `INSERT INTO temple_subscriptions
             (temple_id, plan_id, billing_cycle, status, trial_days, grace_days, payment_failed, start_date, end_date, payment_mode,
              last_payment_at, last_payment_mode, last_payment_ref, is_free_pilot, amount, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE + ($8 * INTERVAL '1 day'), CURRENT_DATE + ($9 * INTERVAL '1 day'), $10,
                   $11, $12, $13, FALSE, $14, $15)`,
          [
            t.id,
            planId[c.plan] || null,
            c.cycle,
            c.status,
            c.status === 'trial' ? 14 : 0,
            c.status === 'grace' ? 7 : 7,
            Boolean(c.failed),
            c.startOffset,
            c.endOffset,
            c.paymentMode,
            c.paid ? new Date() : null,
            c.paid ? c.paymentMode : null,
            c.paid ? c.ref : null,
            c.amount,
            'Demo seed subscription',
          ]
        );
      }
    }

    // 7. Platform invoices (paid invoices feed /super/revenue collections & MRR)
    if ((await count('platform_invoices')) === 0) {
      const subsRes = await query(
        `SELECT ts.id, ts.temple_id, ts.amount, ts.billing_cycle, sp.name AS plan_name
         FROM temple_subscriptions ts
         LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
         ORDER BY ts.id ASC`
      );
      const subsByTemple = Object.fromEntries(subsRes.rows.map((r) => [r.temple_id, r]));
      const invoiceSeeds = [
        { templeId: 1, status: 'paid', amount: 7999, gstPct: 0, paidDaysAgo: 2, createdDaysAgo: 3, mode: 'UPI', ref: 'UTR-DEMO-1001' },
        { templeId: 3, status: 'paid', amount: 189990, gstPct: 18, paidDaysAgo: 15, createdDaysAgo: 16, mode: 'Bank Transfer', ref: 'NEFT-DEMO-2002' },
        { templeId: 4, status: 'pending', amount: 3999, gstPct: 18, paidDaysAgo: null, createdDaysAgo: 1, mode: null, ref: null },
      ];
      let invNum = 1001;
      for (const inv of invoiceSeeds) {
        const sub = subsByTemple[inv.templeId];
        if (!sub) continue;
        const subtotal = inv.gstPct > 0 ? Math.round((inv.amount / (1 + inv.gstPct / 100)) * 100) / 100 : inv.amount;
        const gstAmount = Math.round((inv.amount - subtotal) * 100) / 100;
        await query(
          `INSERT INTO platform_invoices
             (invoice_no, temple_id, subscription_id, subtotal, gst_pct, gst_amount, amount, status, payment_mode, payment_ref, notes, paid_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                   CASE WHEN $12::int IS NULL THEN NULL ELSE NOW() - ($12 * INTERVAL '1 day') END,
                   NOW() - ($13 * INTERVAL '1 day'))`,
          [
            `INV-2026-${invNum}`,
            inv.templeId,
            sub.id,
            subtotal,
            inv.gstPct,
            gstAmount,
            inv.amount,
            inv.status,
            inv.mode,
            inv.ref,
            inv.status === 'paid' ? 'Demo seed invoice' : 'Awaiting payment confirmation',
            inv.paidDaysAgo,
            inv.createdDaysAgo,
          ]
        );
        invNum += 1;
      }
    }

    // 8. Platform broadcasts (super-admin tickets/broadcast log)
    if ((await count('platform_broadcasts')) === 0) {
      await query(
        `INSERT INTO platform_broadcasts (title, body, channel, segment, recipient_count, delivery_log, created_by, created_at)
         VALUES
           ('Karthigai Deepam Readiness Checklist', 'Please verify festival slots, annadhanam stock, and counter terminals ahead of Karthigai Deepam.', 'both', '{}'::jsonb, 4,
            '[{"temple_id":1,"temple_name":"Sri Kapaleeshwarar Temple","email":"admin@kapaleeshwarar.org","status":"delivered"}]'::jsonb, 'superadmin@templeos.in', NOW() - INTERVAL '4 days'),
           ('Platform Maintenance Window', 'Scheduled maintenance on Sunday 02:00–02:30 IST. No action needed from temple staff.', 'in_app', '{}'::jsonb, 3,
            '[{"temple_id":1,"temple_name":"Sri Kapaleeshwarar Temple","email":"admin@kapaleeshwarar.org","status":"delivered"}]'::jsonb, 'superadmin@templeos.in', NOW() - INTERVAL '1 day')`
      );
    }

    // 9. Coupons (super-admin plans/coupons widget)
    if ((await count('coupons')) === 0) {
      await query(
        `INSERT INTO coupons (code, discount_type, discount_value, valid_from, valid_until, max_uses, used_count, applicable_plan_ids, apply_scope, is_active)
         VALUES
           ('KARTHIGAI20', 'percent', 20, CURRENT_DATE - INTERVAL '10 days', CURRENT_DATE + INTERVAL '60 days', 50, 3, '[3,4]'::jsonb, 'first_cycle', TRUE),
           ('TEMPLE500', 'flat', 500, CURRENT_DATE - INTERVAL '30 days', CURRENT_DATE + INTERVAL '30 days', 25, 1, '[]'::jsonb, 'first_cycle', TRUE)`
      );
    }

    // 10. Impersonation audit history (super-admin overview safety centre)
    if ((await count('audit_logs', `WHERE action = 'support.impersonation_started'`)) === 0) {
      await query(
        `INSERT INTO audit_logs (actor_email, actor_role, action, entity_type, entity_id, temple_id, new_value)
         VALUES
           ('superadmin@templeos.in', 'super_admin', 'support.impersonation_started', 'temple', $2, $1,
            '{"session_id":"demo-support-001","duration_minutes":30,"reason":"Verify 80G receipt printing with temple admin"}'::jsonb),
           ('superadmin@templeos.in', 'super_admin', 'support.impersonation_ended', 'temple', $2, $1,
            '{"session_id":"demo-support-001","reason":"Support task completed"}'::jsonb)`,
        [templeId, String(templeId)]
      );
    }
  } catch (err) {
    console.warn('[seedDemoOperationalData] skipped:', err.message);
  }
}

if (process.argv[1] && process.argv[1].endsWith('init.js')) {
  initDatabase({ forceReseed: process.argv.includes('--force') })
    .then((res) => {
      console.log('Database init complete:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database init failed:', err);
      process.exit(1);
    });
}
