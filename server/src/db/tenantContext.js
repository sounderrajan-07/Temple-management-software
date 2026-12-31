const ALLOWED_ROLE_SCOPES = new Set(['public', 'devotee', 'tenant', 'org', 'platform']);
const PLATFORM_ROLES = new Set([
  'super_admin',
  'platform_admin',
  'support_executive',
  'platform_finance',
  'read_only_auditor',
]);

function normalizeSetting(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/**
 * Derives a fail-closed RLS context object from an authenticated Express `req`.
 * Throws if `req.user` is missing (never defaults to `'platform'`).
 * Active support grants / impersonation sessions map to tenant scope with
 * `supportGrantMode: true` so DB-layer FORCE RLS blocks financial writes.
 */
export function tenantContextFromReq(req, overrides = {}) {
  const user = req?.user;
  if (!user || !user.role) {
    throw new Error('tenantContextFromReq requires an authenticated req.user');
  }

  const isSupportSession = Boolean(
    req.supportGrantMode ||
      req.supportGrant ||
      user.impersonated_by ||
      user.support_grant_id
  );
  const isDirectPlatform = PLATFORM_ROLES.has(user.role) && !isSupportSession;

  const roleScope = isDirectPlatform
    ? 'platform'
    : user.role === 'devotee'
    ? 'devotee'
    : 'tenant';

  const templeId =
    req.templeId !== undefined && req.templeId !== null
      ? req.templeId
      : user.temple_id ?? null;
  const orgId =
    req.organizationId !== undefined && req.organizationId !== null
      ? req.organizationId
      : user.organization_id ?? null;

  return {
    roleScope,
    orgId,
    templeId,
    userId: user.id ?? null,
    supportGrantMode: isSupportSession,
    ...overrides,
  };
}

/**
 * Runs `fn(client)` inside a PostgreSQL transaction with transaction-local
 * RLS context variables set via parameterized `set_config(..., $2, true)`.
 *
 * All five variables automatically revert when the transaction commits or
 * rolls back, preventing context bleed across pooled connections (PgBouncer
 * transaction mode safe).
 *
 * @param {import('pg').Pool} pool
 * @param {{
 *   roleScope?: 'public'|'devotee'|'tenant'|'org'|'platform',
 *   orgId?: string|number|null,
 *   templeId?: string|number|null,
 *   userId?: string|number|null,
 *   supportGrantMode?: boolean,
 * }} ctx
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 * @template T
 */
export async function withTenantContext(pool, ctx, fn) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new Error('withTenantContext requires a pg Pool instance.');
  }
  const roleScope = ctx?.roleScope ?? 'public';
  if (!ALLOWED_ROLE_SCOPES.has(roleScope)) {
    throw new Error(`Invalid app.role_scope: ${roleScope}`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const settings = [
      ['app.role_scope', roleScope],
      ['app.current_org_id', normalizeSetting(ctx?.orgId)],
      ['app.current_temple_id', normalizeSetting(ctx?.templeId)],
      ['app.current_user_id', normalizeSetting(ctx?.userId)],
      ['app.support_grant_mode', ctx?.supportGrantMode ? 'true' : 'false'],
    ];

    for (const [key, val] of settings) {
      await client.query('SELECT set_config($1, $2, true)', [key, val]);
    }

    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve original error if rollback fails on a broken connection.
    }
    throw err;
  } finally {
    client.release();
  }
}
