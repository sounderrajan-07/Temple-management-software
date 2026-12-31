import express from 'express';
import { query } from '../db/pool.js';
import { requireAuth, enforceTenantScope, requireModule, requireAdminPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();
const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };

function parsePositiveInt(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function requireMessagesReadAccess(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role === 'devotee') {
    return next();
  }
  return enforceTenantScope(req, res, (err) => {
    if (err) return next(err);
    return requireAdminPermission('Communications', 'view')(req, res, next);
  });
}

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

router.put('/darshan', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const temple_id = req.templeId;
    const {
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

    await writeAuditLog(req, {
      action: 'darshan.updated',
      entityType: 'live_darshan_updates',
      entityId: temple_id,
      templeId: temple_id,
      newValue: { darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time },
    });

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

router.post('/announcements', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'create'), async (req, res, next) => {
  try {
    const temple_id = req.templeId;
    const {
      title,
      body,
      audience = 'all_devotees',
      segment_tag = '',
      festival_id = null,
      channel = 'WhatsApp',
      language = 'en',
      priority = 'normal',
      scheduled_at = null,
      created_by = 'Temple Admin',
    } = req.body;

    if (!title || !body) return res.status(400).json({ error: 'Title and message body are required' });

    // Resolve exact target segment recipients
    let recipients = [];
    if (audience === 'tag' && segment_tag) {
      const r = await query(
        `SELECT full_name AS name, phone, email FROM devotees
         WHERE temple_id = $1 AND is_active = TRUE AND tags @> $2::jsonb`,
        [temple_id, JSON.stringify([segment_tag])]
      );
      recipients = r.rows;
    } else if (audience === 'donors') {
      const r = await query(
        `SELECT DISTINCT donor_name AS name, donor_phone AS phone, donor_email AS email
         FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE`,
        [temple_id]
      );
      recipients = r.rows;
    } else if (audience === 'festival_registrants' && festival_id) {
      const r = await query(
        `SELECT devotee_name AS name, devotee_phone AS phone, NULL::text AS email
         FROM festival_registrations WHERE temple_id = $1 AND festival_id = $2`,
        [temple_id, Number(festival_id)]
      );
      recipients = r.rows;
    } else {
      const r = await query(
        `SELECT full_name AS name, phone, email FROM devotees WHERE temple_id = $1 AND is_active = TRUE`,
        [temple_id]
      );
      recipients = r.rows;
    }

    const { rows } = await query(
      `INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count, scheduled_at, segment_filter, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING *`,
      [
        temple_id,
        title,
        body,
        audience,
        channel,
        language,
        priority,
        recipients.length,
        scheduled_at || null,
        JSON.stringify({ segment_tag, festival_id }),
        created_by,
      ]
    );

    const deliveryLogs = [];
    for (const rec of recipients) {
      const hasContact = channel === 'Email' ? Boolean(rec.email) : Boolean(rec.phone);
      const status = hasContact ? 'delivered' : 'failed';
      const contactStr = String(channel === 'Email' ? rec.email || 'No Email' : rec.phone || 'No Phone').slice(0, 30);
      const logRes = await query(
        `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
         VALUES ($1, $2, $3, $4, 'segment_broadcast', $5, $6) RETURNING *`,
        [temple_id, rec.name, contactStr, channel, `${title} — ${body.slice(0, 110)}`, status]
      );
      deliveryLogs.push(logRes.rows[0]);
    }

    res.status(201).json({ ...rows[0], recipientsCount: recipients.length, deliveryLogs });
  } catch (err) {
    next(err);
  }
});

// Two-way Devotee Helpdesk & Priest Sankalpa Messages (Auth required; devotees see only their own)
router.get('/messages', requireAuth, requireMessagesReadAccess, async (req, res, next) => {
  try {
    const { status } = req.query;
    if (req.user.role === 'devotee') {
      const userTempleId = parsePositiveInt(req.user.temple_id);
      if (!userTempleId) {
        return res.status(403).json({ error: 'User is not assigned to any temple' });
      }
      const queryTempleRaw = req.query?.templeId ?? req.query?.temple_id;
      if (queryTempleRaw !== undefined && queryTempleRaw !== null && queryTempleRaw !== '') {
        if (parsePositiveInt(queryTempleRaw) !== userTempleId) {
          return res.status(404).json(NOT_FOUND_BODY);
        }
      }
      let sql = `SELECT * FROM seva_messages
                 WHERE temple_id = $1
                   AND (($2::text IS NOT NULL AND devotee_email = $2)
                     OR ($3::text IS NOT NULL AND devotee_phone = $3))`;
      const params = [userTempleId, req.user.email || null, req.user.phone || null];
      if (status && status !== 'all') {
        params.push(status);
        sql += ` AND status = $4`;
      }
      sql += ` ORDER BY created_at DESC`;
      const { rows } = await query(sql, params);
      return res.json(rows);
    }

    let sql = `SELECT * FROM seva_messages WHERE temple_id = $1`;
    const params = [req.templeId];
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

router.patch('/messages/:id/reply', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const messageId = parsePositiveInt(req.params.id);
    if (!messageId) return res.status(404).json(NOT_FOUND_BODY);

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
       WHERE id = $4 AND temple_id = $5 RETURNING *`,
      [reply_text || null, replied_by, status, messageId, req.templeId]
    );
    if (!rows[0]) return res.status(404).json(NOT_FOUND_BODY);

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

router.patch('/messages/:id/assign', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const messageId = parsePositiveInt(req.params.id);
    if (!messageId) return res.status(404).json(NOT_FOUND_BODY);

    const { assigned_to } = req.body || {};
    const { rows } = await query(
      `UPDATE seva_messages SET assigned_to = $1 WHERE id = $2 AND temple_id = $3 RETURNING *`,
      [assigned_to || null, messageId, req.templeId]
    );
    if (!rows[0]) return res.status(404).json(NOT_FOUND_BODY);
    await writeAuditLog(req, {
      action: 'seva_message.assigned',
      entityType: 'seva_messages',
      entityId: String(rows[0].id),
      templeId: req.templeId,
      newValue: { assigned_to: rows[0].assigned_to },
    });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/darshan/schedule', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const { darshan_status, queue_wait_mins = 15, advisory_note = '', scheduled_for } = req.body || {};
    if (!darshan_status || !scheduled_for) return res.status(400).json({ error: 'darshan_status and scheduled_for required' });
    const { rows } = await query(
      `INSERT INTO scheduled_darshan_updates (temple_id, darshan_status, queue_wait_mins, advisory_note, scheduled_for)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.templeId, darshan_status, Number(queue_wait_mins), advisory_note, scheduled_for]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get('/darshan/scheduled', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM scheduled_darshan_updates WHERE temple_id = $1 ORDER BY scheduled_for ASC LIMIT 10`,
      [req.templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Notification Delivery Logs (Protected: temple staff only)
router.get('/logs', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM notification_logs WHERE temple_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.templeId]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
