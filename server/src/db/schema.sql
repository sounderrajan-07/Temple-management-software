-- TempleOS PostgreSQL Schema

CREATE TABLE IF NOT EXISTS subscription_plans (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  tagline VARCHAR(160),
  price_monthly NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_yearly NUMERIC(10, 2) NOT NULL DEFAULT 0,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_staff INTEGER NOT NULL DEFAULT 5,
  max_monthly_bookings INTEGER NOT NULL DEFAULT 500,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS temples (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  deity VARCHAR(120) NOT NULL,
  city VARCHAR(80) NOT NULL,
  state VARCHAR(80) NOT NULL,
  trust_name VARCHAR(160),
  reg_number VARCHAR(80),
  phone VARCHAR(30),
  email VARCHAR(120),
  timings VARCHAR(160) DEFAULT '06:00 AM - 12:30 PM, 04:00 PM - 09:00 PM',
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('verified', 'pending', 'rejected')),
  verification_notes TEXT,
  plan_id INTEGER REFERENCES subscription_plans(id),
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
  role VARCHAR(40) NOT NULL DEFAULT 'devotee' CHECK (role IN ('super_admin', 'temple_admin', 'priest', 'accountant', 'counter_staff', 'devotee')),
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  role_name VARCHAR(40) NOT NULL,
  module VARCHAR(60) NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_create BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  can_delete BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(role_name, module)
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
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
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
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'pending', 'completed', 'cancelled')),
  sankalpa_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  message TEXT,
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
  status VARCHAR(30) NOT NULL DEFAULT 'reconciled' CHECK (status IN ('reconciled', 'pending', 'flagged')),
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
  budget NUMERIC(12, 2) DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'ongoing', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique Effective Communication Features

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
  reply_text TEXT,
  replied_by VARCHAR(100),
  replied_at TIMESTAMPTZ,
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

CREATE INDEX IF NOT EXISTS idx_bookings_temple_date ON bookings(temple_id, booking_date);
CREATE INDEX IF NOT EXISTS idx_ledger_temple_date ON ledger_entries(temple_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_seva_messages_temple ON seva_messages(temple_id, status);
CREATE INDEX IF NOT EXISTS idx_announcements_temple ON announcements(temple_id, created_at DESC);
