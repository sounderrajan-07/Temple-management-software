import express from 'express';
import { getPgPool } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { PLATFORM_ROLES, requirePlatformPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';

const router = express.Router();

const SLA_HOURS = { urgent: 2, high: 8, medium: 24, low: 48 };

const CANNED_RESPONSES = [
  {
    label: 'Investigating',
    text: 'Namaste! We have received your ticket and our support team is reviewing your temple configuration. We will update you shortly.',
  },
  {
    label: 'Billing / Renewal Help',
    text: 'Namaste! Your subscription invoice has been generated. You can complete payment via UPI or bank transfer and share the UTR reference here.',
  },
  {
    label: 'Resolved',
    text: 'Namaste! The requested change has been applied and verified. Please refresh your Temple Admin portal and let us know if anything else is needed.',
  },
];

export function computeSlaDue(priority = 'medium') {
  const hrs = SLA_HOURS[priority] || 24;
  return new Date(Date.now() + hrs * 3600 * 1000).toISOString();
}

// GET /api/super/tickets
router.get('/tickets', requirePlatformPermission('Tickets', 'can_view'), async (req, res, next) => {
  try {
    const { status = '', priority = '', temple_id = '', assigned_to_user_id = '', sla_breached = '' } = req.query;
    const conditions = [];
    const params = [];

    if (status) {
      params.push(status);
      conditions.push(`st.status = $${params.length}`);
    }
    if (priority) {
      params.push(priority);
      conditions.push(`st.priority = $${params.length}`);
    }
    if (temple_id) {
      params.push(Number(temple_id));
      conditions.push(`st.temple_id = $${params.length}`);
    }
    if (assigned_to_user_id) {
      params.push(Number(assigned_to_user_id));
      conditions.push(`st.assigned_to_user_id = $${params.length}`);
    }
    if (sla_breached === 'true') {
      conditions.push(`st.sla_due_at < NOW() AND st.status NOT IN ('resolved', 'closed')`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const pool = await getPgPool();
    const { items, assignees } = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const listRes = await client.query(
        `SELECT st.*,
                t.name AS temple_name,
                (st.sla_due_at < NOW() AND st.status NOT IN ('resolved', 'closed')) AS is_sla_breached
         FROM support_tickets st
         JOIN temples t ON t.id = st.temple_id
         ${whereClause}
         ORDER BY is_sla_breached DESC, st.created_at DESC, st.id DESC`,
        params
      );

      // Eligible assignees: platform users whose role has Tickets.can_edit or super_admin
      const assigneesRes = await client.query(
        `SELECT u.id, u.full_name, u.email, u.role
         FROM users u
         WHERE u.is_active = TRUE
           AND u.role = ANY($1::text[])
           AND (
             u.role = 'super_admin'
             OR EXISTS (
               SELECT 1 FROM platform_role_permissions prp
               WHERE prp.role_name = u.role AND prp.area = 'Tickets' AND prp.can_edit = TRUE
             )
           )
         ORDER BY u.id ASC`,
        [PLATFORM_ROLES]
      );
      return { items: listRes.rows, assignees: assigneesRes.rows };
    });

    res.json({
      items,
      assignees,
      cannedResponses: CANNED_RESPONSES,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/super/tickets/:id
router.get('/tickets/:id', requirePlatformPermission('Tickets', 'can_view'), async (req, res, next) => {
  try {
    const tid = Number(req.params.id);
    if (!Number.isInteger(tid) || tid <= 0) {
      return res.status(404).json({ error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const pool = await getPgPool();
    const data = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(
        `SELECT st.*, t.name AS temple_name, t.email AS temple_email,
                (st.sla_due_at < NOW() AND st.status NOT IN ('resolved', 'closed')) AS is_sla_breached
         FROM support_tickets st JOIN temples t ON t.id = st.temple_id
         WHERE st.id = $1`,
        [tid]
      );
      if (!tRes.rows[0]) return null;

      const msgRes = await client.query(
        `SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY created_at ASC, id ASC`,
        [tid]
      );
      return { ticket: tRes.rows[0], messages: msgRes.rows };
    });
    if (!data) return res.status(404).json({ error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/tickets — Create ticket on behalf of temple
router.post('/tickets', requirePlatformPermission('Tickets', 'can_create'), async (req, res, next) => {
  try {
    const { temple_id, subject, category = 'General', priority = 'medium', message, attachments = [] } = req.body;
    if (!temple_id || !subject || !message) {
      return res.status(400).json({ error: 'Temple, subject, and message are required' });
    }

    const code = `TKT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const slaDue = computeSlaDue(priority);
    const pool = await getPgPool();

    const ticket = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const { rows } = await client.query(
        `INSERT INTO support_tickets (
           ticket_code, temple_id, created_by_user_id, created_by_email, subject, category, priority, status, sla_due_at, attachments
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8::timestamptz, $9::jsonb)
         RETURNING *`,
        [code, Number(temple_id), req.user.id, req.user.email, subject, category, priority, slaDue, JSON.stringify(attachments)]
      );

      const created = rows[0];
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message, attachments)
         VALUES ($1, $2, $3, $4, FALSE, $5, $6::jsonb)`,
        [created.id, req.user.id, req.user.email, req.user.role, message, JSON.stringify(attachments)]
      );

      await writeAuditLog(
        req,
        {
          action: 'ticket.created_by_support',
          entityType: 'support_ticket',
          entityId: created.id,
          templeId: created.temple_id,
          newValue: { ticket_code: code, subject, priority },
        },
        { client, rethrow: true }
      );
      return created;
    });

    res.status(201).json(ticket);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/super/tickets/:id — Assign, priority, status, SLA override
router.patch('/tickets/:id', requirePlatformPermission('Tickets', 'can_edit'), async (req, res, next) => {
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(404).json({ error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { assigned_to_user_id, priority, status, sla_due_at } = req.body;
    const pool = await getPgPool();

    const result = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const oldRes = await client.query(`SELECT * FROM support_tickets WHERE id = $1`, [ticketId]);
      const oldTicket = oldRes.rows[0];
      if (!oldTicket) return { status: 404, body: { error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' } };

      let assigneeEmail = oldTicket.assigned_to_email;
      let assigneeId = oldTicket.assigned_to_user_id;

      if (assigned_to_user_id !== undefined) {
        if (assigned_to_user_id === null || assigned_to_user_id === '') {
          assigneeId = null;
          assigneeEmail = null;
        } else {
          const uRes = await client.query(`SELECT id, email, role, is_active FROM users WHERE id = $1`, [Number(assigned_to_user_id)]);
          const u = uRes.rows[0];
          if (!u || !u.is_active || !PLATFORM_ROLES.includes(u.role)) {
            return { status: 400, body: { error: 'Assignee must be an active platform user' } };
          }
          if (u.role !== 'super_admin') {
            const pRes = await client.query(
              `SELECT can_edit FROM platform_role_permissions WHERE role_name = $1 AND area = 'Tickets'`,
              [u.role]
            );
            if (!pRes.rows[0]?.can_edit) {
              return { status: 403, body: { error: `User ${u.email} (${u.role}) does not have Tickets edit/support permission.` } };
            }
          }
          assigneeId = u.id;
          assigneeEmail = u.email;
        }
      }

      const nextStatus = status || oldTicket.status;
      const isResolved = nextStatus === 'resolved';
      const isClosed = nextStatus === 'closed';

      const { rows } = await client.query(
        `UPDATE support_tickets
         SET assigned_to_user_id = $1,
             assigned_to_email = $2,
             priority = COALESCE($3, priority),
             status = $4,
             sla_due_at = COALESCE($5::timestamptz, sla_due_at),
             resolved_at = CASE WHEN $6::boolean THEN NOW() ELSE resolved_at END,
             closed_at = CASE WHEN $7::boolean THEN NOW() ELSE closed_at END,
             updated_at = NOW()
         WHERE id = $8 RETURNING *`,
        [assigneeId, assigneeEmail, priority || null, nextStatus, sla_due_at || null, isResolved, isClosed, ticketId]
      );

      await writeAuditLog(
        req,
        {
          action: 'ticket.updated',
          entityType: 'support_ticket',
          entityId: ticketId,
          templeId: oldTicket.temple_id,
          oldValue: { status: oldTicket.status, priority: oldTicket.priority, assigned_to_email: oldTicket.assigned_to_email },
          newValue: { status: rows[0].status, priority: rows[0].priority, assigned_to_email: rows[0].assigned_to_email },
        },
        { client, rethrow: true }
      );
      return { status: 200, body: rows[0] };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/tickets/:id/messages — Reply or internal note
router.post('/tickets/:id/messages', requirePlatformPermission('Tickets', 'can_edit'), async (req, res, next) => {
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(404).json({ error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' });
    }
    const { message, is_internal_note = false, attachments = [] } = req.body;
    if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required' });

    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const tRes = await client.query(
        `SELECT st.*, t.email AS temple_email, t.name AS temple_name
         FROM support_tickets st JOIN temples t ON t.id = st.temple_id WHERE st.id = $1`,
        [ticketId]
      );
      const ticket = tRes.rows[0];
      if (!ticket) return null;

      const { rows } = await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_email, sender_role, is_internal_note, message, attachments)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING *`,
        [ticketId, req.user.id, req.user.email, req.user.role, Boolean(is_internal_note), message.trim(), JSON.stringify(attachments)]
      );

      if (!is_internal_note) {
        if (ticket.status === 'open') {
          await client.query(`UPDATE support_tickets SET status = 'waiting', updated_at = NOW() WHERE id = $1`, [ticketId]);
        } else {
          await client.query(`UPDATE support_tickets SET updated_at = NOW() WHERE id = $1`, [ticketId]);
        }

        const recipientEmail = ticket.created_by_email || ticket.temple_email || 'temple-admin';
        await client.query(
          `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
           VALUES ($1, $2, $3, 'Email', 'support_ticket_reply', $4, 'delivered')`,
          [
            ticket.temple_id,
            ticket.temple_name,
            String(recipientEmail).slice(0, 30),
            `[${ticket.ticket_code}] Reply from TempleOS Support: ${message.trim().slice(0, 140)}`,
          ]
        );
      }

      await writeAuditLog(
        req,
        {
          action: is_internal_note ? 'ticket.internal_note' : 'ticket.replied',
          entityType: 'support_ticket',
          entityId: ticketId,
          templeId: ticket.temple_id,
          newValue: { ticket_code: ticket.ticket_code, is_internal_note: Boolean(is_internal_note) },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });
    if (!row) return res.status(404).json({ error: 'Ticket not found', code: 'RESOURCE_NOT_FOUND' });

    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// Broadcasts to Temples
async function getMatchingTemples(segment = {}, { client }) {
  const conditions = [`status != 'archived'`];
  const params = [];
  if (segment.plan_id) {
    params.push(Number(segment.plan_id));
    conditions.push(`plan_id = $${params.length}`);
  }
  if (segment.country) {
    params.push(segment.country);
    conditions.push(`country ILIKE $${params.length}`);
  }
  if (segment.status) {
    params.push(segment.status);
    conditions.push(`status = $${params.length}`);
  }
  const { rows } = await client.query(
    `SELECT id, name, email, city, country, status FROM temples WHERE ${conditions.join(' AND ')} ORDER BY id ASC`,
    params
  );
  return rows;
}

router.post('/broadcasts/preview', requirePlatformPermission('Tickets', 'can_view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const recipients = await withTenantContext(pool, tenantContextFromReq(req), (client) =>
      getMatchingTemples(req.body.segment || {}, { client })
    );
    res.json({ recipientCount: recipients.length, recipients });
  } catch (err) {
    next(err);
  }
});

router.get('/broadcasts', requirePlatformPermission('Tickets', 'can_view'), async (req, res, next) => {
  try {
    const pool = await getPgPool();
    const rows = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const r = await client.query(`SELECT * FROM platform_broadcasts ORDER BY created_at DESC LIMIT 50`);
      return r.rows;
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/broadcasts', requirePlatformPermission('Tickets', 'can_create'), async (req, res, next) => {
  try {
    const { title, body, channel = 'both', segment = {} } = req.body;
    if (!title || !body) return res.status(400).json({ error: 'Title and body are required' });

    const pool = await getPgPool();
    const row = await withTenantContext(pool, tenantContextFromReq(req), async (client) => {
      const recipients = await getMatchingTemples(segment, { client });
      const deliveryLog = [];

      for (const t of recipients) {
        if (channel === 'in_app' || channel === 'both') {
          await client.query(
            `INSERT INTO announcements (temple_id, title, body, audience, channel, language, priority, sent_count, created_by)
             VALUES ($1, $2, $3, 'all_devotees', 'in_app', 'en', 'normal', 1, $4)`,
            [t.id, title, body, req.user.email]
          );
        }
        if (channel === 'email' || channel === 'both') {
          await client.query(
            `INSERT INTO notification_logs (temple_id, recipient_name, recipient_phone, channel, template_name, message_preview, status)
             VALUES ($1, $2, $3, 'Email', 'platform_broadcast', $4, 'delivered')`,
            [t.id, t.name, String(t.email || 'admin').slice(0, 30), `${title} — ${body.slice(0, 120)}`]
          );
        }
        deliveryLog.push({
          temple_id: t.id,
          temple_name: t.name,
          email: t.email || '—',
          status: 'delivered',
          sent_at: new Date().toISOString(),
        });
      }

      const { rows } = await client.query(
        `INSERT INTO platform_broadcasts (title, body, channel, segment, recipient_count, delivery_log, created_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7) RETURNING *`,
        [title, body, channel, JSON.stringify(segment), recipients.length, JSON.stringify(deliveryLog), req.user.email]
      );

      await writeAuditLog(
        req,
        {
          action: 'platform.broadcast_sent',
          entityType: 'platform_broadcast',
          entityId: rows[0].id,
          newValue: { title, channel, recipientCount: recipients.length, segment },
        },
        { client, rethrow: true }
      );
      return rows[0];
    });

    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

export default router;
