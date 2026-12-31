import express from 'express';
import { getPgPool, query } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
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

// Live Darshan & Queue Status (public read scoped to devotee RLS context)
router.get('/darshan', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    if (!Number.isInteger(templeId) || templeId <= 0) return res.json(null);
    const pool = await getPgPool();
    const metaRes = await pool.query(`SELECT id, organization_id FROM public.auth_lookup_temple_status($1)`, [templeId]);
    const meta = metaRes.rows[0];
    if (!meta) return res.json(null);
    const row = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const r = await client.query(`SELECT * FROM live_darshan_updates WHERE temple_id = $1`, [meta.id]);
        return r.rows[0] || null;
      }
    );
    res.json(row);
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

    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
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

      await writeAuditLog(
        req,
        {
          action: 'darshan.updated',
          entityType: 'live_darshan_updates',
          entityId: temple_id,
          templeId: temple_id,
          newValue: { darshan_status, queue_wait_mins, next_aarti_name, next_aarti_time },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });

    res.json(row);
  } catch (err) {
    next(err);
  }
});

// Multi-lingual Announcements / Broadcasts (public read scoped to devotee RLS context)
router.get('/announcements', async (req, res, next) => {
  try {
    const templeId = Number(req.query.templeId || 1);
    if (!Number.isInteger(templeId) || templeId <= 0) return res.json([]);
    const pool = await getPgPool();
    const metaRes = await pool.query(`SELECT id, organization_id FROM public.auth_lookup_temple_status($1)`, [templeId]);
    const meta = metaRes.rows[0];
    if (!meta) return res.json([]);
    const rows = await withTenantContext(
      pool,
      { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id },
      async (client) => {
        const r = await client.query(
          `SELECT * FROM announcements WHERE temple_id = $1 ORDER BY created_at DESC`,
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

    const pool = await getPgPool();
    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      // Resolve exact target segment recipients
      let recipients = [];
      if (audience === 'tag' && segment_tag) {
        const r = await client.query(
          `SELECT full_name AS name, phone, email FROM devotees
           WHERE temple_id = $1 AND is_active = TRUE AND tags @> $2::jsonb`,
          [temple_id, JSON.stringify([segment_tag])]
        );
        recipients = r.rows;
      } else if (audience === 'donors') {
        const r = await client.query(
          `SELECT DISTINCT donor_name AS name, donor_phone AS phone, donor_email AS email
           FROM donations WHERE temple_id = $1 AND is_anonymous = FALSE AND status = 'completed'`,
          [temple_id]
        );
        recipients = r.rows;
      } else if (audience === 'festival_registrants' && festival_id) {
        const r = await client.query(
          `SELECT devotee_name AS name, devotee_phone AS phone, NULL::text AS email
           FROM festival_registrations WHERE temple_id = $1 AND festival_id = $2`,
          [temple_id, Number(festival_id)]
        );
        recipients = r.rows;
      } else {
        const r = await client.query(
          `SELECT full_name AS name, phone, email FROM devotees WHERE temple_id = $1 AND is_active = TRUE`,
          [temple_id]
        );
        recipients = r.rows;
      }

      const { rows } = await client.query(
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
        const logRes = await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, $2, $3, $4, 'segment_broadcast', $5, $6) RETURNING *`,
          [temple_id, rec.name, contactStr, channel, `${title} — ${body.slice(0, 110)}`, status]
        );
        deliveryLogs.push(logRes.rows[0]);
      }

      return { ...rows[0], recipientsCount: recipients.length, deliveryLogs };
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Two-way Devotee Helpdesk & Priest Sankalpa Messages (Auth required; devotees see only their own)
router.get('/messages', requireAuth, requireMessagesReadAccess, async (req, res, next) => {
  try {
    const { status } = req.query;
    const pool = await getPgPool();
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
      const rows = await withTenantContext(
        pool,
        tenantContextFromReq(req, { roleScope: 'devotee', templeId: userTempleId }),
        async (client) => {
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
          const r = await client.query(sql, params);
          return r.rows;
        }
      );
      return res.json(rows);
    }

    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      let sql = `SELECT * FROM seva_messages WHERE temple_id = $1`;
      const params = [req.templeId];
      if (status && status !== 'all') {
        params.push(status);
        sql += ` AND status = $2`;
      }
      sql += ` ORDER BY created_at DESC`;
      const r = await client.query(sql, params);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/messages', async (req, res, next) => {
  try {
    const { temple_id = 1, devotee_name, devotee_phone, devotee_email, category = 'Seva Enquiry', subject, message } = req.body || {};
    if (!devotee_name || !subject || !message) {
      return res.status(400).json({ error: 'Name, subject, and message are required' });
    }
    const tid = parsePositiveInt(temple_id);
    if (!tid) return res.status(404).json(NOT_FOUND_BODY);

    const pool = await getPgPool();
    const metaRes = await pool.query('SELECT * FROM public.auth_lookup_temple_status($1)', [tid]);
    const meta = metaRes.rows[0];
    if (!meta || !['verified', 'suspended'].includes(meta.status)) {
      return res.status(404).json(NOT_FOUND_BODY);
    }

    const isAuthedTenant = req.user && req.user.role && req.user.role !== 'devotee';
    const ctx = isAuthedTenant
      ? tenantContextFromReq(req, { templeId: meta.id, orgId: meta.organization_id })
      : { roleScope: 'devotee', orgId: meta.organization_id, templeId: meta.id, userId: req.user?.id ?? null };

    const row = await withTenantContext(pool, ctx, async (client) => {
      if (isAuthedTenant) {
        const { rows } = await client.query(
          `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, category, subject, message, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'open') RETURNING *`,
          [meta.id, devotee_name, devotee_phone || null, devotee_email || null, category, subject, message]
        );
        return rows[0];
      }
      // Omit RETURNING * on public/devotee insert so strict own-row SELECT RLS does not block anonymous enquiries.
      await client.query(
        `INSERT INTO seva_messages (temple_id, devotee_name, devotee_phone, devotee_email, category, subject, message, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'open')`,
        [meta.id, devotee_name, devotee_phone || null, devotee_email || null, category, subject, message]
      );
      return {
        temple_id: meta.id,
        devotee_name,
        devotee_phone: devotee_phone || null,
        devotee_email: devotee_email || null,
        category,
        subject,
        message,
        status: 'open',
      };
    });
    res.status(201).json(row);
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
    const pool = await getPgPool();
    const msg = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE seva_messages
         SET reply_text = COALESCE($1, reply_text),
             replied_by = $2,
             replied_at = NOW(),
             status = $3
         WHERE id = $4 AND temple_id = $5 RETURNING *`,
        [reply_text || null, replied_by, status, messageId, req.templeId]
      );
      if (!rows[0]) return null;

      const updated = rows[0];
      if (reply_text) {
        await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, $2, $3, 'WhatsApp', 'seva_helpdesk_reply', $4, 'delivered')`,
          [updated.temple_id, updated.devotee_name, updated.devotee_phone || 'Portal', `Re: ${updated.subject} — ${reply_text.slice(0, 120)}`]
        );
      }
      return updated;
    });
    if (!msg) return res.status(404).json(NOT_FOUND_BODY);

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
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `UPDATE seva_messages SET assigned_to = $1 WHERE id = $2 AND temple_id = $3 RETURNING *`,
        [assigned_to || null, messageId, req.templeId]
      );
      if (!rows[0]) return null;
      await writeAuditLog(
        req,
        {
          action: 'seva_message.assigned',
          entityType: 'seva_messages',
          entityId: String(rows[0].id),
          templeId: req.templeId,
          newValue: { assigned_to: rows[0].assigned_to },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json(NOT_FOUND_BODY);

    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.post('/darshan/schedule', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'edit'), async (req, res, next) => {
  try {
    const { darshan_status, queue_wait_mins = 15, advisory_note = '', scheduled_for } = req.body || {};
    if (!darshan_status || !scheduled_for) return res.status(400).json({ error: 'darshan_status and scheduled_for required' });
    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO scheduled_darshan_updates (temple_id, darshan_status, queue_wait_mins, advisory_note, scheduled_for)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.templeId, darshan_status, Number(queue_wait_mins), advisory_note, scheduled_for]
      );
      return rows[0];
    });
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

router.get('/darshan/scheduled', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT * FROM scheduled_darshan_updates WHERE temple_id = $1 ORDER BY scheduled_for ASC LIMIT 10`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Notification Delivery Logs (Protected: temple staff only)
router.get('/logs', requireAuth, enforceTenantScope, requireModule('communications'), requireAdminPermission('Communications', 'view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(
        `SELECT * FROM notification_logs WHERE temple_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [req.templeId]
      );
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
