import jwt from 'jsonwebtoken';
import { query } from '../db/pool.js';
import { isModuleEnabled } from '../utils/templeConfig.js';

const JWT_SECRET = process.env.JWT_SECRET || 'templeos_dev_secret_change_in_production';

export const PLATFORM_ROLES = [
  'super_admin',
  'platform_admin',
  'support_executive',
  'platform_finance',
  'read_only_auditor',
];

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
        `SELECT revoked_at, expires_at FROM user_sessions WHERE jti = $1`,
        [decoded.jti]
      );
      const sess = sessRes.rows[0];
      if (sess && (sess.revoked_at || new Date(sess.expires_at) < new Date())) {
        return res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
      }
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
  if (req.user?.impersonated_by && !req.user?.allow_finance_impersonation) {
    return res.status(403).json({
      error: 'Finance modifications are blocked during support impersonation.',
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

export function enforceTenantScope(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role === 'devotee') {
    return res.status(403).json({ error: 'Temple staff or admin access required' });
  }
  if (PLATFORM_ROLES.includes(req.user.role)) {
    req.templeId = Number(req.query.templeId || req.body?.temple_id || 1);
    return next();
  }

  const userTempleId = Number(req.user.temple_id);
  if (!userTempleId) {
    return res.status(403).json({ error: 'User is not assigned to any temple' });
  }

  const requestedQueryId = req.query?.templeId ? Number(req.query.templeId) : null;
  const requestedBodyId = req.body?.temple_id ? Number(req.body.temple_id) : null;

  if (
    (requestedQueryId && requestedQueryId !== userTempleId) ||
    (requestedBodyId && requestedBodyId !== userTempleId)
  ) {
    return res.status(403).json({ error: 'Cross-tenant access denied' });
  }

  req.templeId = userTempleId;
  next();
}

export function requireModule(moduleKey) {
  return async (req, res, next) => {
    try {
      const tid = req.templeId || req.user?.temple_id;
      if (!tid) return next();
      const enabled = await isModuleEnabled(tid, moduleKey);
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
};

export function requireAdminPermission(moduleName, action = 'view') {
  const col = ADMIN_PERMISSION_COLUMNS[action] || 'can_view';
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (PLATFORM_ROLES.includes(req.user.role)) {
        return next();
      }
      const { rows } = await query(
        `SELECT can_view, can_create, can_edit, can_delete, can_approve
         FROM role_permissions
         WHERE role_name = $1 AND module = $2
         LIMIT 1`,
        [req.user.role, moduleName]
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
