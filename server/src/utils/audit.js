import { query } from '../db/pool.js';

export async function writeAuditLog(
  req,
  { action, entityType, entityId = null, templeId = null, oldValue = null, newValue = null },
  { client = null, rethrow = false } = {}
) {
  try {
    const actor = req?.user || {};
    const imp = actor.impersonated_by || null;
    const actorEmail = imp
      ? `${actor.email} (impersonated by ${imp.email})`
      : actor.email || 'anonymous';
    const enrichedNew = imp
      ? { ...(newValue || {}), _impersonated_by: imp.email, _impersonation_reason: actor.impersonation_reason || '' }
      : newValue;

    const forwarded = req?.headers?.['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
      req?.ip ||
      req?.socket?.remoteAddress ||
      null;

    const exec = client ? client.query.bind(client) : query;
    await exec(
      `INSERT INTO audit_logs (
         actor_user_id, actor_email, actor_role, action, entity_type, entity_id,
         temple_id, old_value, new_value, ip_address
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)`,
      [
        imp ? imp.id : actor.id || null,
        actorEmail,
        imp ? `${actor.role}|${imp.role}` : actor.role || 'unknown',
        action,
        entityType,
        entityId !== null && entityId !== undefined ? String(entityId) : null,
        templeId || null,
        oldValue ? JSON.stringify(oldValue) : null,
        enrichedNew ? JSON.stringify(enrichedNew) : null,
        ip,
      ]
    );
  } catch (err) {
    console.error('Audit log write failed:', err.message);
    if (rethrow) throw err;
  }
}
