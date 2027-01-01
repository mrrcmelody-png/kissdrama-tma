import express from 'express';
import { getAdminPublicProfile, upsertUser } from '../db.js';
import {
  signSessionToken,
  verifyTelegramInitData,
} from '../auth/telegramAuth.js';

export function resolveMiniAppLinkBase(config) {
  if (config.miniAppUrl) {
    return config.miniAppUrl.replace(/\/+$/, '');
  }
  const username = (config.botUsername || 'LinFaFaVIP_bot').replace(/^@/, '').trim();
  const shortName = (config.miniAppShortName || 'GroupVIP8').replace(/^\/+/, '').trim();
  if (shortName) {
    return `https://t.me/${username}/${shortName}`;
  }
  return `https://t.me/${username}`;
}

function isUserAdmin(user, config) {
  if (!user) return false;
  if (
    Array.isArray(config.adminTelegramIds) &&
    config.adminTelegramIds.includes(String(user.telegram_id))
  ) {
    return true;
  }
  if (config.allowDevAuth && !config.isProd && !config.adminKey && user.is_dev) {
    return true;
  }
  return false;
}

export function createAuthRouter(db, config, store = null) {
  const router = express.Router();

  router.get('/app-info', (_req, res) => {
    res.json({
      miniAppLinkBase: resolveMiniAppLinkBase(config),
      botUsername: config.botUsername || null,
      adminProfile: getAdminPublicProfile(db, config),
    });
  });

  /**
   * POST /api/auth/telegram
   * Body: { initData?: string, devProfile?: { id, first_name, username } }
   * Verifies Telegram WebApp initData HMAC-SHA256, or allows dev fallback when enabled.
   */
  router.post('/telegram', (req, res) => {
    const { initData, devProfile } = req.body || {};

    if (initData && typeof initData === 'string' && initData.trim().length > 0) {
      const verified = verifyTelegramInitData(initData, config.botToken);
      if (!verified.ok) {
        return res.status(401).json({
          error: 'Invalid Telegram initData',
          reason: verified.reason,
        });
      }

      const user = upsertUser(db, {
        ...verified.user,
        is_dev: false,
      });
      store?.markStateDirty();
      const token = signSessionToken(
        { uid: user.id, tid: user.telegram_id },
        config.authSecret,
      );
      return res.json({
        token,
        user: { ...user, is_admin: isUserAdmin(user, config) },
        mode: 'telegram',
        miniAppLinkBase: resolveMiniAppLinkBase(config),
        adminProfile: getAdminPublicProfile(db, config),
      });
    }

    if (config.allowDevAuth) {
      const profile = {
        telegram_id: String(devProfile?.id || '999000111'),
        username: devProfile?.username || 'morokot_dev',
        first_name: devProfile?.first_name || 'MOROKOT',
        last_name: devProfile?.last_name || null,
        language_code: devProfile?.language_code || 'km',
        is_dev: true,
      };
      const user = upsertUser(db, profile);
      store?.markStateDirty();
      const token = signSessionToken(
        { uid: user.id, tid: user.telegram_id, dev: true },
        config.authSecret,
      );
      return res.json({
        token,
        user: { ...user, is_admin: isUserAdmin(user, config) },
        mode: 'dev',
        miniAppLinkBase: resolveMiniAppLinkBase(config),
        adminProfile: getAdminPublicProfile(db, config),
      });
    }

    return res.status(401).json({
      error: 'Telegram initData is required',
      reason: 'missing_init_data',
    });
  });

  /**
   * GET /api/auth/me
   * Returns current authenticated user or 401.
   */
  router.get('/me', (req, res) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    return res.json({
      user: { ...req.user, is_admin: isUserAdmin(req.user, config) },
    });
  });

  /**
   * POST /api/auth/notify-permission
   * Body: { allowed: boolean }
   * Persists Telegram write-access permission granted by the user via + Follow.
   */
  router.post('/notify-permission', (req, res) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const allowed = Boolean(req.body?.allowed);
    db.prepare('UPDATE users SET can_notify = ? WHERE id = ?').run(
      allowed ? 1 : 0,
      req.user.id,
    );
    store?.markStateDirty();
    return res.json({ ok: true, can_notify: allowed });
  });

  return router;
}
