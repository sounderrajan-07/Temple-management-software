import jwt from 'jsonwebtoken';
import { getPgPool, query } from '../db/pool.js';
import { withTenantContext, tenantContextFromReq } from '../db/tenantContext.js';
import { isModuleEnabled } from '../utils/templeConfig.js';
import { isNonDevEnv } from '../utils/secretBox.js';

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  'templeos_dev_secret_change_in_production',
  'changeme',
  'secret',
  'dev_secret',
]);

export function resolveJwtSecret(env = process.env) {
  const secret = typeof env.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  const nonDev = isNonDevEnv(env.NODE_ENV);
  const isPlaceholder =
    KNOWN_PLACEHOLDER_SECRETS.has(secret) || /change_in_production/i.test(secret);

  if (nonDev) {
    if (!secret) {
      throw new Error('JWT_SECRET is required in non-dev environments.');
    }
    if (secret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in non-dev environments.');
    }
    if (isPlaceholder) {
      throw new Error('JWT_SECRET cannot be a placeholder/default value in non-dev environments.');
    }
    return secret;
  }

  return secret || 'templeos_dev_secret_change_in_production';
}

const JWT_SECRET = resolveJwtSecret();

export const PLATFORM_ROLES = [
  'super_admin',
  'platform_admin',
  'support_executive',
  'platform_finance',
  'read_only_auditor',
];

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const NOT_FOUND_BODY = { error: 'Resource not found', code: 'RESOURCE_NOT_FOUND' };

function isDirectPlatformUser(user) {
  return Boolean(user && PLATFORM_ROLES.includes(user.role) && !user.impersonated_by);
}

function collectDistinctTenantIds(rawValues) {
  const seen = new Set();
  for (const val of rawValues) {
    if (val === undefined || val === null || val === '') continue;
    seen.add(String(val).trim());
  }
  return Array.from(seen);
}

export function enforceTenantScope(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role === 'devotee') {
    return res.status(403).json({ error: 'Temple staff or admin access required' });
  }

  // Reject conflicting temple_id / organization_id across URL params, query, headers, and body.
  const templeIds = collectDistinctTenantIds([
    req.params?.templeId,
    req.params?.temple_id,
    req.query?.templeId,
    req.query?.temple_id,
    req.headers?.['x-temple-id'],
    req.body?.temple_id,
    req.body?.templeId,
  ]);
  if (templeIds.length > 1) {
    return res.status(422).json({
      error: 'Conflicting temple_id parameters across request URL, query, headers, or body',
      code: 'TENANT_PARAM_MISMATCH',
    });
  }

  const orgIds = collectDistinctTenantIds([
    req.params?.organizationId,
    req.params?.organization_id,
    req.query?.organizationId,
    req.query?.organization_id,
    req.headers?.['x-organization-id'],
    req.body?.organization_id,
    req.body?.organizationId,
  ]);
  if (orgIds.length > 1) {
    return res.status(422).json({
      error: 'Conflicting organization_id parameters across request URL, query, headers, or body',
      code: 'TENANT_PARAM_MISMATCH',
    });
  }

  const requestedTempleId = templeIds[0] !== undefined ? Number(templeIds[0]) : null;
  const requestedOrgId = orgIds[0] !== undefined ? orgIds[0] : null;

  if (PLATFORM_ROLES.includes(req.user.role)) {
    // Block direct platform -> tenant writes with zero ?templeId=/header/body bypass (P0-2).
    if (WRITE_METHODS.has(req.method) && !req.user.impersonated_by) {
      return res.status(403).json({
        error: 'Direct platform writes to tenant routes are forbidden. Use an approved support grant.',
        code: 'PLATFORM_DIRECT_WRITE_FORBIDDEN',
      });
    }
    req.templeId = requestedTempleId && Number.isInteger(requestedTempleId) && requestedTempleId > 0
      ? requestedTempleId
      : 1;
    return next();
  }

  const userTempleId = Number(req.user.temple_id);
  if (!userTempleId) {
    return res.status(403).json({ error: 'User is not assigned to any temple' });
  }

  // Uniform 404 masking for cross-tenant probes (do not leak temple existence).
  if (templeIds.length === 1) {
    if (!Number.isInteger(requestedTempleId) || requestedTempleId <= 0 || requestedTempleId !== userTempleId) {
      return res.status(404).json(NOT_FOUND_BODY);
    }
  }

  if (
    requestedOrgId !== null &&
    req.user.organization_id !== undefined &&
    req.user.organization_id !== null &&
    String(requestedOrgId) !== String(req.user.organization_id)
  ) {
    return res.status(404).json(NOT_FOUND_BODY);
  }

  req.templeId = userTempleId;
  next();
}

export function requireModule(moduleKey) {
  return async (req, res, next) => {
    try {
      const tid = req.templeId || req.user?.temple_id;
      if (!tid) return next();
      let enabled;
      if (req.user) {
        const pool = await getPgPool();
        enabled = await withTenantContext(pool, tenantContextFromReq(req), (client) =>
          isModuleEnabled(tid, moduleKey, { client })
        );
      } else {
        enabled = await isModuleEnabled(tid, moduleKey);
      }
      if (!enabled) {
        return res.status(403).json({
          error: `Module "${moduleKey}" is disabled for this temple. Contact Super Admin.`,
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

const ADMIN_PERMISSION_COLUMNS = {
  view: 'can_view',
  create: 'can_create',
  edit: 'can_edit',
  delete: 'can_delete',
  approve: 'can_approve',
  export: 'can_export',
};

export function requireAdminPermission(moduleName, action = 'view') {
  const col = ADMIN_PERMISSION_COLUMNS[action] || 'can_view';
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (isDirectPlatformUser(req.user)) {
        if (WRITE_METHODS.has(req.method) || action !== 'view') {
          return res.status(403).json({
            error: 'Direct platform writes to tenant routes are forbidden. Use an approved support grant.',
            code: 'PLATFORM_DIRECT_WRITE_FORBIDDEN',
          });
        }
        return next();
      }

      // Hard accountant hybrid cut: Settings & RBAC is always denied for accountant.
      if (req.user.role === 'accountant' && moduleName === 'Settings & RBAC') {
        return res.status(403).json({
          error: 'Accountant role is denied Settings & RBAC access',
          code: 'ACCOUNTANT_RBAC_CUT',
        });
      }

      const templeId = req.templeId || req.user?.temple_id || null;
      const pool = await getPgPool();
      // Resolve with precedence inside RLS context: temple override -> org default -> system default.
      const { rows } = await withTenantContext(pool, tenantContextFromReq(req), (client) =>
        client.query(
          `SELECT rp.can_view, rp.can_create, rp.can_edit, rp.can_delete, rp.can_approve, rp.can_export
           FROM role_permissions rp
           LEFT JOIN temples t ON t.id = $3
           WHERE rp.role_name = $1
             AND (rp.module = $2 OR rp.module_key = $2)
             AND (
               (rp.temple_id = $3 AND $3 IS NOT NULL)
               OR (rp.organization_id = t.organization_id AND rp.temple_id IS NULL AND t.organization_id IS NOT NULL)
               OR (rp.organization_id IS NULL AND rp.temple_id IS NULL)
             )
           ORDER BY
             CASE
               WHEN rp.temple_id = $3 THEN 0
               WHEN rp.organization_id = t.organization_id AND rp.temple_id IS NULL THEN 1
               ELSE 2
             END ASC
           LIMIT 1`,
          [req.user.role, moduleName, templeId ? Number(templeId) : null]
        )
      );
      const row = rows[0];
      if (!row) {
        if (req.user.role === 'temple_admin') return next();
        return res.status(403).json({
          error: `Permission denied: ${req.user.role} cannot ${action} ${moduleName}`,
        });
      }
      if (!row[col]) {
        return res.status(403).json({
          error: `Permission denied: ${req.user.role} cannot ${action} ${moduleName}`,
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function signToken(user, extraClaims = {}, expiresIn = '7d') {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      temple_id: user.temple_id,
      full_name: user.full_name,
      ...extraClaims,
    },
    JWT_SECRET,
    { expiresIn }
  );
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(header.slice(7), JWT_SECRET);
    } catch {
      req.user = null;
    }
  }
  next();
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const decoded = jwt.verify(header.slice(7), JWT_SECRET);
    if (decoded.jti) {
      const sessRes = await query(
        `SELECT revoked_at, expires_at FROM public.auth_lookup_session_by_jti($1)`,
        [decoded.jti]
      );
      const sess = sessRes.rows[0];
      if (!sess || sess.revoked_at || new Date(sess.expires_at) < new Date()) {
        return res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
      }
    }
    if (decoded.support_grant_id !== undefined && decoded.support_grant_id !== null) {
      const grantId = Number(decoded.support_grant_id);
      if (!Number.isInteger(grantId) || grantId <= 0) {
        return res.status(403).json({
          error: 'Support grant is invalid or inactive.',
          code: 'SUPPORT_GRANT_INVALID',
        });
      }
      const pool = await getPgPool();
      const grantRes = await withTenantContext(
        pool,
        {
          roleScope: decoded.temple_id ? 'tenant' : 'platform',
          templeId: decoded.temple_id ?? null,
          userId: decoded.id ?? null,
          supportGrantMode: true,
        },
        (client) =>
          client.query(
            `SELECT id, temple_id, approved_by, assigned_exec_id, otp_verified_at, finance_locked, expires_at, revoked_at
             FROM support_grants
             WHERE id = $1`,
            [grantId]
          )
      );
      const grant = grantRes.rows[0];
      if (!grant || grant.revoked_at || new Date(grant.expires_at) <= new Date()) {
        return res.status(403).json({
          error: 'Support grant is expired or revoked.',
          code: 'SUPPORT_GRANT_INACTIVE',
        });
      }
      if (!grant.otp_verified_at) {
        return res.status(403).json({
          error: 'Support grant requires verified 2FA OTP before use.',
          code: 'SUPPORT_GRANT_OTP_REQUIRED',
        });
      }
      req.supportGrant = grant;
      req.supportGrantMode = true;
    } else if (decoded.impersonated_by) {
      // Legacy impersonation token (not yet linked to support_grants row): still lock finance.
      req.supportGrantMode = true;
    }
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Super Admin access required' });
  }
  next();
}

export function requirePlatformRole(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!PLATFORM_ROLES.includes(req.user.role)) {
    return res.status(403).json({ error: 'Platform staff access required' });
  }
  next();
}

export function requirePlatformPermission(area, action = 'can_view') {
  return async (req, res, next) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'Authentication required' });
      if (req.user.role === 'super_admin') return next();
      if (!PLATFORM_ROLES.includes(req.user.role)) {
        return res.status(403).json({ error: 'Platform access required' });
      }
      const { rows } = await query(
        `SELECT * FROM platform_role_permissions WHERE role_name = $1 AND area = $2`,
        [req.user.role, area]
      );
      const perm = rows[0];
      if (!perm || !perm[action]) {
        return res.status(403).json({ error: `Permission denied: ${area} (${action.replace('can_', '')})` });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function blockFinanceDuringImpersonation(req, res, next) {
  // Hard unconditional Finance Lock for all impersonation / support_grant sessions.
  // Never honor allow_finance_impersonation overrides (SECURITY.md / DATABASE.md).
  const isSupportSession = Boolean(
    req.supportGrantMode ||
      req.supportGrant ||
      req.user?.impersonated_by ||
      req.user?.support_grant_id
  );
  if (isSupportSession) {
    return res.status(403).json({
      error: 'Finance modifications are blocked during support impersonation.',
      code: 'SUPPORT_FINANCE_LOCKED',
    });
  }
  next();
}

export function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}
