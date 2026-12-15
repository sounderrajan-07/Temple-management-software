import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { execSql, query } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function initDatabase({ forceReseed = false } = {}) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await execSql(schemaSql);

  const existing = await query('SELECT COUNT(*)::int AS cnt FROM temples');
  if (existing.rows[0].cnt > 0 && !forceReseed) {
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
      await query(`
        INSERT INTO role_permissions (role_name, module, can_view, can_create, can_edit, can_delete, can_approve)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [role, mod, perms.view, perms.create, perms.edit, perms.del, perms.approve]);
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

  return { seeded: true };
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
