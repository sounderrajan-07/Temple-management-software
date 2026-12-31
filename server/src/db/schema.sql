-- TempleOS PostgreSQL Schema

CREATE TABLE IF NOT EXISTS subscription_plans (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  tagline VARCHAR(160),
  description TEXT,
  price_monthly NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_yearly NUMERIC(10, 2) NOT NULL DEFAULT 0,
  prices_by_currency JSONB NOT NULL DEFAULT '{"INR":{"monthly":0,"yearly":0},"USD":{"monthly":0,"yearly":0}}'::jsonb,
  trial_days INTEGER NOT NULL DEFAULT 14,
  grace_days INTEGER NOT NULL DEFAULT 7,
  setup_fee NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  custom_temple_id INTEGER,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_modules JSONB NOT NULL DEFAULT '["overview","devotees","services","counter","bookings","donations","finance","festivals","priest_staff","annadhanam","inventory","website","communications","reports_basic","reports_advanced","online_payments","whatsapp","sms","roles"]'::jsonb,
  default_limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  feature_bullets_override JSONB,
  max_staff INTEGER NOT NULL DEFAULT 5,
  max_monthly_bookings INTEGER NOT NULL DEFAULT 500,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temples (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  name_local VARCHAR(160),
  slug VARCHAR(120) NOT NULL UNIQUE,
  deity VARCHAR(120) NOT NULL,
  category VARCHAR(80) DEFAULT 'Shiva',
  management_type VARCHAR(80) DEFAULT 'Private Trust',
  address TEXT,
  country VARCHAR(80) DEFAULT 'India',
  city VARCHAR(80) NOT NULL,
  state VARCHAR(80) NOT NULL,
  pincode VARCHAR(20),
  trust_name VARCHAR(160),
  reg_number VARCHAR(80),
  phone VARCHAR(30),
  email VARCHAR(120),
  website_url VARCHAR(200),
  timings VARCHAR(160) DEFAULT '06:00 AM - 12:30 PM, 04:00 PM - 09:00 PM',
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('verified', 'pending', 'rejected', 'suspended', 'inactive', 'changes_requested', 'archived')),
  verification_status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('verified', 'pending', 'rejected', 'changes_requested')),
  verification_notes TEXT,
  suspended_reason TEXT,
  suspended_at TIMESTAMPTZ,
  suspension_type VARCHAR(30),
  archived_reason TEXT,
  archived_at TIMESTAMPTZ,
  trustee_name VARCHAR(140),
  trustee_phone VARCHAR(30),
  trustee_email VARCHAR(140),
  documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled_modules JSONB NOT NULL DEFAULT '["overview","devotees","services","counter","bookings","donations","finance","festivals","priest_staff","annadhanam","inventory","website","communications","reports_basic","reports_advanced","online_payments","whatsapp","sms","roles"]'::jsonb,
  modules_overridden BOOLEAN NOT NULL DEFAULT FALSE,
  limit_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  branding JSONB NOT NULL DEFAULT '{"primary_color":"#E8751A","secondary_color":"#7A1F2B","logo_url":"/images/asset_1.png","favicon_url":"/images/asset_1.png","theme":"sacred-ivory","custom_domain":"","custom_domain_status":"not_configured","language":"en","supported_languages":["en","ta"],"currency":"INR","timezone":"Asia/Kolkata","date_format":"DD/MM/YYYY","time_format":"12h","number_format":"en-IN","fy_start_month":4}'::jsonb,
  receipt_tax_settings JSONB NOT NULL DEFAULT '{"receipt_prefix":"TMP","next_receipt_number":1001,"enable_80g":true,"reg_80g_number":"","enable_gst":false,"gstin":"","default_tax_pct":0,"enable_fcra":false,"donation_categories":["Daily Annadhanam","Goshala & Cow Care","Gopuram Heritage Restoration"]}'::jsonb,
  payment_settings JSONB NOT NULL DEFAULT '{"provider":"manual","mode":"test","key_id":"","secret_encrypted":"","upi_id":"","display_upi":true}'::jsonb,
  communication_settings JSONB NOT NULL DEFAULT '{"sender_name":"","sender_email":"","whatsapp_number":"","templates":{"booking_confirm":"Namaste {{devotee_name}}! Your {{service_name}} ({{booking_code}}) on {{date}} at {{time_slot}} is confirmed.","receipt":"Thank you {{devotee_name}} for your {{amount}} offering ({{receipt_no}}).","reminder":"Reminder: {{service_name}} tomorrow at {{time_slot}}."}}'::jsonb,
  temple_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan_id INTEGER REFERENCES subscription_plans(id),
  last_activity_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER REFERENCES temples(id) ON DELETE SET NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(140) NOT NULL UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'devotee' CHECK (role IN (
    'super_admin', 'platform_admin', 'support_executive', 'platform_finance', 'read_only_auditor',
    'temple_admin', 'accountant', 'counter_staff', 'priest_coordinator', 'priest',
    'storekeeper', 'event_lead', 'gate_staff', 'volunteer', 'comms_coordinator',
    'devotee'
  )),
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  two_fa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  two_fa_secret TEXT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_role_permissions (
  id SERIAL PRIMARY KEY,
  role_name VARCHAR(40) NOT NULL,
  area VARCHAR(40) NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT FALSE,
  can_create BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  can_delete BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  can_impersonate BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(role_name, area)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  jti VARCHAR(64) NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_email VARCHAR(140),
  user_role VARCHAR(40),
  ip_address VARCHAR(64),
  user_agent TEXT,
  is_impersonation BOOLEAN NOT NULL DEFAULT FALSE,
  impersonated_by_id INTEGER,
  impersonated_by_email VARCHAR(140),
  impersonation_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id SERIAL PRIMARY KEY,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jti VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temple_subscriptions (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES subscription_plans(id),
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
  status VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('trial', 'active', 'grace', 'expired', 'suspended', 'paused', 'cancelled', 'pilot')),
  trial_days INTEGER NOT NULL DEFAULT 0,
  grace_days INTEGER NOT NULL DEFAULT 7,
  payment_failed BOOLEAN NOT NULL DEFAULT FALSE,
  cancel_reason TEXT,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE,
  payment_mode VARCHAR(40) NOT NULL DEFAULT 'pay_later',
  last_payment_at TIMESTAMPTZ,
  last_payment_mode VARCHAR(40),
  last_payment_ref VARCHAR(100),
  is_free_pilot BOOLEAN NOT NULL DEFAULT FALSE,
  pilot_expiry DATE,
  coupon_code VARCHAR(40),
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  setup_fee NUMERIC(10, 2) NOT NULL DEFAULT 0,
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_invoices (
  id SERIAL PRIMARY KEY,
  invoice_no VARCHAR(40) NOT NULL UNIQUE,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  subscription_id INTEGER REFERENCES temple_subscriptions(id) ON DELETE SET NULL,
  subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  coupon_code VARCHAR(40),
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  gst_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('paid', 'pending', 'unpaid', 'refunded', 'void')),
  payment_mode VARCHAR(40),
  payment_ref VARCHAR(100),
  refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  refund_reason TEXT,
  refunded_at TIMESTAMPTZ,
  notes TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(80) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by VARCHAR(140),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupons (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  discount_type VARCHAR(20) NOT NULL CHECK (discount_type IN ('percent', 'flat')),
  discount_value NUMERIC(10, 2) NOT NULL,
  valid_from DATE,
  valid_until DATE,
  max_uses INTEGER NOT NULL DEFAULT 100,
  used_count INTEGER NOT NULL DEFAULT 0,
  applicable_plan_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  apply_scope VARCHAR(20) NOT NULL DEFAULT 'first_cycle' CHECK (apply_scope IN ('first_cycle', 'recurring')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temple_drafts (
  id SERIAL PRIMARY KEY,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  temple_name VARCHAR(160),
  step INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  temple_id INTEGER REFERENCES temples(id) ON DELETE CASCADE,
  role_name VARCHAR(40) NOT NULL,
  module VARCHAR(60) NOT NULL,
  module_key VARCHAR(64),
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_create BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  can_delete BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  can_export BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS poojas_services (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'Daily Seva',
  deity VARCHAR(100),
  duration_mins INTEGER NOT NULL DEFAULT 30,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  description TEXT,
  schedule_slots JSONB NOT NULL DEFAULT '["07:00 AM", "09:30 AM", "06:00 PM"]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devotees (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  full_name VARCHAR(140) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(140),
  gotra VARCHAR(80),
  nakshatra VARCHAR(80),
  rashi VARCHAR(80),
  area VARCHAR(100),
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  consent JSONB NOT NULL DEFAULT '{"whatsapp":true,"sms":true,"email":true}'::jsonb,
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  occasions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_visit_at DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  booking_code VARCHAR(40) NOT NULL UNIQUE,
  devotee_id INTEGER REFERENCES devotees(id) ON DELETE SET NULL,
  devotee_name VARCHAR(140) NOT NULL,
  devotee_phone VARCHAR(30) NOT NULL,
  gotra VARCHAR(80),
  nakshatra VARCHAR(80),
  service_id INTEGER REFERENCES poojas_services(id) ON DELETE SET NULL,
  service_name VARCHAR(140) NOT NULL,
  booking_date DATE NOT NULL,
  time_slot VARCHAR(40) NOT NULL,
  priest_name VARCHAR(100) DEFAULT 'Pt.Subramanian',
  payment_mode VARCHAR(40) NOT NULL DEFAULT 'UPI',
  payment_split JSONB,
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  discount_reason TEXT,
  channel VARCHAR(30) NOT NULL DEFAULT 'counter',
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  refund_reason TEXT,
  rescheduled_from JSONB,
  payment_expires_at TIMESTAMPTZ,
  status VARCHAR(30) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'pending', 'completed', 'cancelled', 'no_show', 'waitlist')),
  sankalpa_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS counter_day_closes (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  close_date DATE NOT NULL DEFAULT CURRENT_DATE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_email VARCHAR(140),
  opening_float NUMERIC(12, 2) NOT NULL DEFAULT 0,
  expected_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  expected_upi NUMERIC(12, 2) NOT NULL DEFAULT 0,
  expected_card NUMERIC(12, 2) NOT NULL DEFAULT 0,
  counted_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  variance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  variance_note TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'pending_approval', 'reopened')),
  approved_by VARCHAR(140),
  approved_at TIMESTAMPTZ,
  reopened_by VARCHAR(140),
  reopened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(temple_id, close_date, user_id)
);

CREATE TABLE IF NOT EXISTS donations (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  receipt_no VARCHAR(40) NOT NULL UNIQUE,
  devotee_id INTEGER REFERENCES devotees(id) ON DELETE SET NULL,
  donor_name VARCHAR(140) NOT NULL,
  donor_phone VARCHAR(30),
  donor_email VARCHAR(140),
  cause VARCHAR(100) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  payment_method VARCHAR(40) NOT NULL DEFAULT 'UPI',
  is_80g BOOLEAN NOT NULL DEFAULT TRUE,
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  sponsor_date DATE,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recurring_donations (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  devotee_id INTEGER REFERENCES devotees(id) ON DELETE SET NULL,
  donor_name VARCHAR(140) NOT NULL,
  donor_phone VARCHAR(30),
  cause VARCHAR(100) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  frequency VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'quarterly', 'yearly')),
  next_due_date DATE NOT NULL,
  last_reminded_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('income', 'expense')),
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  reference_code VARCHAR(50),
  amount NUMERIC(12, 2) NOT NULL,
  payment_mode VARCHAR(40) NOT NULL DEFAULT 'Bank Transfer',
  vendor_name VARCHAR(140),
  attachment_url TEXT,
  source_type VARCHAR(30) DEFAULT 'manual',
  source_id INTEGER,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_email VARCHAR(140),
  approved_by_email VARCHAR(140),
  approved_at TIMESTAMPTZ,
  reversed_entry_id INTEGER,
  bank_account_id INTEGER,
  is_settled BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(30) NOT NULL DEFAULT 'reconciled' CHECK (status IN ('reconciled', 'pending', 'pending_approval', 'approved', 'rejected', 'flagged', 'reversed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temple_bank_accounts (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  account_name VARCHAR(140) NOT NULL,
  bank_name VARCHAR(120) NOT NULL,
  account_number_masked VARCHAR(40) NOT NULL,
  ifsc VARCHAR(20),
  opening_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS finance_period_locks (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  period_month VARCHAR(7) NOT NULL,
  locked_by VARCHAR(140),
  locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(20) NOT NULL DEFAULT 'locked',
  UNIQUE(temple_id, period_month)
);

CREATE TABLE IF NOT EXISTS gateway_settlements (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  settlement_date DATE NOT NULL DEFAULT CURRENT_DATE,
  utr_ref VARCHAR(100) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  mode VARCHAR(30) NOT NULL DEFAULT 'UPI',
  matched_ledger_id INTEGER REFERENCES ledger_entries(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unmatched' CHECK (status IN ('matched', 'unmatched')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS festivals (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  festival_date DATE NOT NULL,
  end_date DATE,
  description TEXT,
  expected_devotees INTEGER DEFAULT 500,
  capacity INTEGER DEFAULT 500,
  registered_count INTEGER DEFAULT 0,
  budget NUMERIC(12, 2) DEFAULT 0,
  schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
  sponsorships JSONB NOT NULL DEFAULT '[]'::jsonb,
  volunteer_duties JSONB NOT NULL DEFAULT '[]'::jsonb,
  poster_url TEXT,
  published BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(30) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'ongoing', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS festival_registrations (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  festival_id INTEGER NOT NULL REFERENCES festivals(id) ON DELETE CASCADE,
  devotee_name VARCHAR(140) NOT NULL,
  devotee_phone VARCHAR(30) NOT NULL,
  members_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_schedules_leaves (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  staff_name VARCHAR(140) NOT NULL,
  role_type VARCHAR(20) NOT NULL DEFAULT 'priest',
  department VARCHAR(60) DEFAULT 'Sanctum',
  specialization VARCHAR(120),
  shift_date DATE NOT NULL DEFAULT CURRENT_DATE,
  shift_slot VARCHAR(40) DEFAULT 'Morning (06:00 - 12:30)',
  duty_note TEXT,
  leave_status VARCHAR(20) NOT NULL DEFAULT 'on_duty',
  attendance VARCHAR(20) NOT NULL DEFAULT 'present',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS annadhanam_logs (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  service_date DATE NOT NULL DEFAULT CURRENT_DATE,
  session_name VARCHAR(60) NOT NULL DEFAULT 'Midday Annadhanam',
  meal_count INTEGER NOT NULL DEFAULT 0,
  sponsor_name VARCHAR(140),
  donation_id INTEGER REFERENCES donations(id) ON DELETE SET NULL,
  volunteers TEXT,
  inventory_used TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Pooja Samagri',
  unit VARCHAR(30) NOT NULL DEFAULT 'kg',
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 0,
  min_threshold NUMERIC(10, 2) NOT NULL DEFAULT 10,
  vendor_name VARCHAR(140),
  item_type VARCHAR(20) NOT NULL DEFAULT 'consumable',
  next_maintenance_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  movement_type VARCHAR(20) NOT NULL CHECK (movement_type IN ('in', 'out', 'adjust')),
  quantity NUMERIC(10, 2) NOT NULL,
  reason TEXT,
  actor_email VARCHAR(140),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_darshan_updates (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL UNIQUE REFERENCES temples(id) ON DELETE CASCADE,
  darshan_status VARCHAR(40) NOT NULL DEFAULT 'Sarva Darshan Open',
  queue_wait_mins INTEGER NOT NULL DEFAULT 15,
  next_aarti_name VARCHAR(100) NOT NULL DEFAULT 'Sayarakshai Deeparadhana',
  next_aarti_time VARCHAR(40) NOT NULL DEFAULT '06:30 PM',
  prasad_status VARCHAR(100) NOT NULL DEFAULT 'Annadhanam & Laddu Prasadam Available',
  advisory_note TEXT DEFAULT 'Traditional dress code appreciated. Senior citizen & differently-abled queue open at East Gopuram.',
  updated_by VARCHAR(100) DEFAULT 'Temple Admin',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  audience VARCHAR(40) NOT NULL DEFAULT 'all_devotees',
  channel VARCHAR(40) NOT NULL DEFAULT 'in_app',
  language VARCHAR(10) NOT NULL DEFAULT 'en',
  priority VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent', 'festival')),
  sent_count INTEGER NOT NULL DEFAULT 0,
  created_by VARCHAR(100) DEFAULT 'Temple Admin',
  scheduled_at TIMESTAMPTZ,
  segment_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seva_messages (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  devotee_name VARCHAR(140) NOT NULL,
  devotee_phone VARCHAR(30),
  devotee_email VARCHAR(140),
  category VARCHAR(60) NOT NULL DEFAULT 'Seva Enquiry',
  subject VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'replied', 'resolved')),
  assigned_to VARCHAR(140),
  reply_text TEXT,
  replied_by VARCHAR(100),
  replied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scheduled_darshan_updates (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  darshan_status VARCHAR(40) NOT NULL,
  queue_wait_mins INTEGER NOT NULL DEFAULT 15,
  advisory_note TEXT,
  scheduled_for TIMESTAMPTZ NOT NULL,
  applied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_report_schedules (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  report_type VARCHAR(60) NOT NULL DEFAULT 'daily_collection',
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  schedule_cron VARCHAR(40) NOT NULL DEFAULT 'none',
  recipient_email VARCHAR(140),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  recipient_name VARCHAR(140) NOT NULL,
  recipient_phone VARCHAR(30),
  channel VARCHAR(30) NOT NULL DEFAULT 'WhatsApp',
  template_name VARCHAR(80) NOT NULL,
  message_preview TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'delivered',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(140),
  actor_role VARCHAR(40),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(60),
  temple_id INTEGER REFERENCES temples(id) ON DELETE SET NULL,
  old_value JSONB,
  new_value JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id SERIAL PRIMARY KEY,
  ticket_code VARCHAR(32) NOT NULL UNIQUE,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_email VARCHAR(140),
  subject VARCHAR(200) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'General',
  priority VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  assigned_to_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assigned_to_email VARCHAR(140),
  sla_due_at TIMESTAMPTZ NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sender_email VARCHAR(140),
  sender_role VARCHAR(40),
  is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
  message TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_broadcasts (
  id SERIAL PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  channel VARCHAR(30) NOT NULL DEFAULT 'both',
  segment JSONB NOT NULL DEFAULT '{}'::jsonb,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  delivery_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by VARCHAR(140),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_notifications (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  type VARCHAR(40) NOT NULL DEFAULT 'new_booking',
  title VARCHAR(180) NOT NULL,
  body TEXT,
  link VARCHAR(200),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_notification_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  new_booking BOOLEAN NOT NULL DEFAULT TRUE,
  payment BOOLEAN NOT NULL DEFAULT TRUE,
  query BOOLEAN NOT NULL DEFAULT TRUE,
  low_stock BOOLEAN NOT NULL DEFAULT TRUE,
  approval BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temple_media (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL DEFAULT 'temple' CHECK (category IN ('temple', 'deity', 'festival', 'priest', 'annadhanam', 'poster')),
  url TEXT NOT NULL,
  title_en VARCHAR(160) NOT NULL,
  title_ta VARCHAR(160) NOT NULL DEFAULT '',
  alt_en VARCHAR(240) NOT NULL DEFAULT '',
  alt_ta VARCHAR(240) NOT NULL DEFAULT '',
  crop_focus VARCHAR(20) NOT NULL DEFAULT 'center' CHECK (crop_focus IN ('center', 'top', 'bottom', 'left', 'right')),
  is_hero BOOLEAN NOT NULL DEFAULT FALSE,
  is_gallery BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devotee_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  temple_id INTEGER REFERENCES temples(id) ON DELETE SET NULL,
  gotra VARCHAR(80) DEFAULT '',
  nakshatra VARCHAR(80) DEFAULT '',
  rashi VARCHAR(80) DEFAULT '',
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  occasions JSONB NOT NULL DEFAULT '[]'::jsonb,
  elderly_mode BOOLEAN NOT NULL DEFAULT FALSE,
  notification_prefs JSONB NOT NULL DEFAULT '{"booking":true,"queue":true,"festival":true}'::jsonb,
  consent JSONB NOT NULL DEFAULT '{"whatsapp":true,"donor_wall":false}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS virtual_queue_tokens (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_code VARCHAR(24) NOT NULL,
  devotee_name VARCHAR(120) NOT NULL,
  party_size INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'called', 'completed', 'cancelled')),
  position_number INTEGER NOT NULL DEFAULT 1,
  estimated_wait_mins INTEGER NOT NULL DEFAULT 15,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_grants (
  id SERIAL PRIMARY KEY,
  temple_id INTEGER NOT NULL REFERENCES temples(id) ON DELETE CASCADE,
  approved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_exec_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  otp_verified_at TIMESTAMPTZ NULL,
  finance_locked BOOLEAN NOT NULL DEFAULT TRUE CHECK (finance_locked = TRUE),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_support_grants_distinct_actors CHECK (approved_by <> assigned_exec_id)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id BIGSERIAL PRIMARY KEY,
  scope_key TEXT NOT NULL,
  method VARCHAR(10) NOT NULL,
  route_key TEXT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed')),
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  CONSTRAINT uq_idempotency_scope_route_key
    UNIQUE (scope_key, method, route_key, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bookings_temple_date ON bookings(temple_id, booking_date);
CREATE INDEX IF NOT EXISTS idx_ledger_temple_date ON ledger_entries(temple_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_seva_messages_temple ON seva_messages(temple_id, status);
CREATE INDEX IF NOT EXISTS idx_announcements_temple ON announcements(temple_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_temple ON audit_logs(temple_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_temple_media_temple ON temple_media(temple_id, category);
CREATE INDEX IF NOT EXISTS idx_support_grants_active_lookup ON support_grants(temple_id, assigned_exec_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at ON idempotency_keys(expires_at);
