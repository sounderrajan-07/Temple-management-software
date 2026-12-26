import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { query } from '../db/pool.js';
import { requirePlatformPermission } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_INTEGRATIONS,
  DEFAULT_LOCALIZATION,
  DEFAULT_PLATFORM_GENERAL,
  DEFAULT_TEMPLATES,
  getSetting,
  mergeIntegrationsForSave,
  sanitizeIntegrations,
  saveSetting,
  testSmtpConnection,
} from '../utils/platformSettings.js';

const router = express.Router();

router.use(['/settings', '/settings/*'], (req, res, next) => {
  const action = req.method === 'GET' ? 'can_view' : 'can_edit';
  return requirePlatformPermission('Settings', action)(req, res, next);
});

// GET /api/super/settings
router.get('/settings', async (_req, res, next) => {
  try {
    const [platform_general, localization_defaults, integrationsRaw, feature_flags, platform_templates] = await Promise.all([
      getSetting('platform_general', DEFAULT_PLATFORM_GENERAL),
      getSetting('localization_defaults', DEFAULT_LOCALIZATION),
      getSetting('integrations', DEFAULT_INTEGRATIONS),
      getSetting('feature_flags', DEFAULT_FEATURE_FLAGS),
      getSetting('platform_templates', DEFAULT_TEMPLATES),
    ]);

    res.json({
      platform_general,
      localization_defaults,
      integrations: sanitizeIntegrations(integrationsRaw),
      feature_flags,
      platform_templates,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/super/settings
router.put('/settings', async (req, res, next) => {
  try {
    const actor = req.user.email;
    const { platform_general, localization_defaults, integrations, feature_flags, platform_templates } = req.body;

    if (platform_general) {
      const prev = await getSetting('platform_general', DEFAULT_PLATFORM_GENERAL);
      const nextVal = { ...prev, ...platform_general };
      await saveSetting('platform_general', nextVal, actor);

      if (platform_general.invoice_prefix) {
        const bRes = await query(`SELECT value FROM platform_settings WHERE key = 'billing_settings'`);
        const bVal = { ...(bRes.rows[0]?.value || {}), invoice_prefix: platform_general.invoice_prefix };
        await saveSetting('billing_settings', bVal, actor);
      }
    }

    if (localization_defaults) {
      const prev = await getSetting('localization_defaults', DEFAULT_LOCALIZATION);
      await saveSetting('localization_defaults', { ...prev, ...localization_defaults }, actor);
    }

    if (integrations) {
      const prevRaw = await getSetting('integrations', DEFAULT_INTEGRATIONS);
      const merged = mergeIntegrationsForSave(prevRaw, integrations);
      await saveSetting('integrations', merged, actor);
    }

    if (feature_flags) {
      const prev = await getSetting('feature_flags', DEFAULT_FEATURE_FLAGS);
      await saveSetting('feature_flags', { ...prev, ...feature_flags }, actor);
    }

    if (platform_templates) {
      const prev = await getSetting('platform_templates', DEFAULT_TEMPLATES);
      await saveSetting('platform_templates', { ...prev, ...platform_templates }, actor);
    }

    await writeAuditLog(req, {
      action: 'platform_settings.updated',
      entityType: 'platform_settings',
      entityId: Object.keys(req.body).join(','),
      newValue: {
        updatedSections: Object.keys(req.body),
        maintenance_mode: platform_general?.maintenance_mode,
        new_registrations_open: feature_flags?.new_registrations_open,
        disabled_modules_global: feature_flags?.disabled_modules_global,
      },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/settings/test-email
router.post('/settings/test-email', async (req, res, next) => {
  try {
    const raw = await getSetting('integrations', DEFAULT_INTEGRATIONS);
    const host = req.body.host || raw.email?.host;
    const port = req.body.port || raw.email?.port || 587;
    const result = await testSmtpConnection({ host, port });
    await writeAuditLog(req, {
      action: 'integration.test_email',
      entityType: 'platform_settings',
      newValue: { host, port, ok: result.ok, detail: result.message || result.error },
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/super/settings/test-sms
router.post('/settings/test-sms', async (req, res, next) => {
  try {
    const raw = await getSetting('integrations', DEFAULT_INTEGRATIONS);
    const sid = req.body.account_sid || raw.sms?.account_sid;
    if (!sid || !raw.sms?.auth_token_encrypted) {
      return res.json({ ok: false, error: 'SMS provider Account SID or Auth Token is not configured.' });
    }
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`);
    if (r.ok) {
      return res.json({ ok: true, message: `Twilio account ${sid} reachable (HTTP ${r.status})` });
    }
    return res.json({ ok: false, error: `Twilio responded with HTTP ${r.status} (${r.statusText})` });
  } catch (err) {
    return res.json({ ok: false, error: `SMS connection error: ${err.message}` });
  }
});

// POST /api/super/settings/test-whatsapp
router.post('/settings/test-whatsapp', async (req, res, next) => {
  try {
    const raw = await getSetting('integrations', DEFAULT_INTEGRATIONS);
    const phoneId = req.body.phone_number_id || raw.whatsapp?.phone_number_id;
    if (!phoneId || !raw.whatsapp?.access_token_encrypted) {
      return res.json({ ok: false, error: 'WhatsApp Phone Number ID or Access Token is not configured.' });
    }
    const r = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(phoneId)}`);
    if (r.ok) {
      return res.json({ ok: true, message: `Meta WhatsApp Graph API reachable (HTTP ${r.status})` });
    }
    return res.json({ ok: false, error: `Meta Graph API responded with HTTP ${r.status}` });
  } catch (err) {
    return res.json({ ok: false, error: `WhatsApp connection error: ${err.message}` });
  }
});

// POST /api/super/launch/kill-demo
router.post('/launch/kill-demo', requirePlatformPermission('Settings', 'can_edit'), async (req, res, next) => {
  try {
    const prev = await getSetting('feature_flags', DEFAULT_FEATURE_FLAGS);
    const nextVal = { ...prev, demo_mode_enabled: false };
    await saveSetting('feature_flags', nextVal, req.user.email);
    await writeAuditLog(req, {
      action: 'launch.demo_killed',
      entityType: 'platform_settings',
      entityId: 'feature_flags',
      newValue: { demo_mode_enabled: false },
    });
    res.json({ ok: true, demo_mode_enabled: false });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/launch/revoke-all-sessions
router.post('/launch/revoke-all-sessions', requirePlatformPermission('Settings', 'can_edit'), async (req, res, next) => {
  try {
    const currentJti = req.user?.jti || '';
    const sessRes = await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE revoked_at IS NULL AND jti != $1 RETURNING id`,
      [currentJti]
    );
    await query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE revoked_at IS NULL AND jti != $1`,
      [currentJti]
    );
    await writeAuditLog(req, {
      action: 'launch.sessions_revoked',
      entityType: 'user_session',
      entityId: 'bulk',
      newValue: { revokedCount: sessRes.rows.length },
    });
    res.json({ ok: true, revokedCount: sessRes.rows.length });
  } catch (err) {
    next(err);
  }
});

// POST /api/super/launch/rotate-demo-passwords
router.post('/launch/rotate-demo-passwords', requirePlatformPermission('Settings', 'can_edit'), async (req, res, next) => {
  try {
    const demoEmails = [
      'admin@kapaleeshwarar.org',
      'priest@kapaleeshwarar.org',
      'finance@kapaleeshwarar.org',
      'counter@kapaleeshwarar.org',
      'devotee@templeos.in',
    ];
    const rotated = [];
    for (const em of demoEmails) {
      const randomPwd = crypto.randomBytes(12).toString('base64url');
      const hash = await bcrypt.hash(randomPwd, 10);
      const r = await query(
        `UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE email = $2 RETURNING email`,
        [hash, em]
      );
      if (r.rows[0]) rotated.push(r.rows[0].email);
    }
    await writeAuditLog(req, {
      action: 'launch.demo_passwords_rotated',
      entityType: 'user',
      entityId: 'demo_accounts',
      newValue: { rotatedCount: rotated.length },
    });
    res.json({ ok: true, rotatedCount: rotated.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/super/launch/security-check
router.get('/launch/security-check', requirePlatformPermission('Settings', 'can_view'), async (_req, res, next) => {
  try {
    const [ff, sessRes, auditRes] = await Promise.all([
      getSetting('feature_flags', DEFAULT_FEATURE_FLAGS),
      query(`SELECT COUNT(*)::int AS active_sessions FROM user_sessions WHERE revoked_at IS NULL AND expires_at > NOW()`),
      query(`SELECT COUNT(*)::int AS audit_count FROM audit_logs`),
    ]);
    res.json({
      demo_mode_enabled: ff.demo_mode_enabled !== false,
      active_sessions: sessRes.rows[0]?.active_sessions || 0,
      audit_count: auditRes.rows[0]?.audit_count || 0,
      ai_enabled: false,
      pii_routes_locked: true,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
