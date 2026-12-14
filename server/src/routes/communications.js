import express from 'express';
import { query } from '../db/pool.js';

const router = express.Router();

// Live Darshan & Queue Status
router.get('/darshan', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(`SELECT * FROM live_darshan_updates WHERE temple_id = $1`, [templeId]);
    res.json(rows[0] || null);
  } catch (err) {
    next(err);
  }
});

router.put('/darshan', async (req, res, next) => {
  try {
    const {
      temple_id = 1,
      darshan_status,
      queue_wait_mins,
      next_aarti_name,
      next_aarti_time,
      prasad_status,
      advisory_note,
      updated_by = 'Temple Admin',
    } = req.body;

    const { rows } = await query(
      `INSERT INTO live_darshan_updates (temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status, advisory_note, updated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
       ON CONFLICT (temple_id) DO UPDATE SET
         darshan_status = EXCLUDED.darshan_status,
         queue_wait_mins = EXCLUDED.queue_wait_mins,
         next_aarti_name = EXCLUDED.next_aarti_name,
         next_aarti_time = EXCLUDED.next_aarti_time,
         prasad_status = EXCLUDED.prasad_status,
         advisory_note = EXCLUDED.advisory_note,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING *`,
      [temple_id, darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time, prasad_status, advisory_note, updated_by]
    );

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Multi-lingual Announcements / Broadcasts
router.get('/announcements', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(
      `SELECT * FROM announcements WHERE temple_id = $1 ORDER BY created_at DESC`,
      [templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/announcements', async (req, res, next) => {
  try {
    const {
      temple_id = 1,
      title,
      body,
      audience = 'all_devotees',
      channel = 'in_app',
      language = 'en',
      priority = 'normal',
      created_by = 'Temple Admin',
    } = req.body;

    if (!title || !body) return res.status(400).json({ error: 'Title and message body are required' });

    const devCountRes = await query(`SELECT COUNT(*)::int AS cnt FROM devotees WHERE temple_id = $1`, [temple_id]);
    const estimatedReach = Math.max(devCountRes.rows[0].cnt, 1) * (audience === 'all_devotees' ? 120 : 25);

    const { rows } = await query(
      `INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [temple_id, title, body, audience, channel, language, priority, estimatedReach, created_by]
    );

    await query(
      `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
       VALUES ($1, $2, 'Broadcast', $3, 'temple_announcement', $4, 'delivered')`,
      [temple_id, `Audience: ${audience} (${language.toUpperCase()})`, channel, `${title} — ${body.slice(0, 110)}`]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Two-way Devotee Helpdesk & Priest Sankalpa Messages
router.get('/messages', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { status } = req.query;
    let sql = `SELECT * FROM seva_messages WHERE temple_id = $1`;
    const params = [templeId];
    if (status && status !== 'all') {
      params.push(status);
      sql += ` AND status = $2`;
    }
    sql += ` ORDER BY created_at DESC`;
    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/messages', async (req, res, next) => {
  try {
    const { temple_id = 1, devotee_name, devotee_phone, devotee_email, category = 'Seva Enquiry', subject, message } = req.body;
    if (!devotee_name || !subject || !message) {
      return res.status(400).json({ error: 'Name, subject, and message are required' });
    }
    const { rows } = await query(
      `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, category, subject, message, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'open') RETURNING *`,
      [temple_id, devotee_name, devotee_phone || null, devotee_email || null, category, subject, message]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/messages/:id/reply', async (req, res, next) => {
  try {
    const { reply_text, replied_by = 'Pt. Subramanian Shastri', status = 'replied' } = req.body;
    if (!reply_text && status !== 'resolved') {
      return res.status(400).json({ error: 'Reply text is required' });
    }
    const { rows } = await query(
      `UPDATE seva_messages
       SET reply_text = COALESCE($1, reply_text),
           replied_by = $2,
           replied_at = NOW(),
           status = $3
       WHERE id = $4 RETURNING *`,
      [reply_text || null, replied_by, status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Message not found' });

    const msg = rows[0];
    if (reply_text) {
      await query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, 'WhatsApp', 'seva_helpdesk_reply', $4, 'delivered')`,
        [msg.temple_id, msg.devotee_name, msg.devotee_phone || 'Portal', `Re: ${msg.subject} — ${reply_text.slice(0, 120)}`]
      );
    }

    res.json(msg);
  } catch (err) {
    next(err);
  }
});

// Notification Delivery Logs
router.get('/logs', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    const { rows } = await query(
      `SELECT * FROM notification_logs WHERE temple_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
