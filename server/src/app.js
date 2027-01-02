import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { extractBearerToken, verifySessionToken } from './auth/telegramAuth.js';
import { createRuntimeStore } from './cache/store.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createBotWebhookRouter } from './routes/botWebhook.js';
import { createDramasRouter } from './routes/dramas.js';
import { createEpisodesRouter } from './routes/episodes.js';
import {
  injectOgTagsIntoHtml,
  renderShareLandingHtml,
  resolveShareMeta,
} from './shareMeta.js';
import { syncCatalogToR2 } from './storage/catalogSync.js';

export function createApp(db, config) {
  const app = express();
  const store = createRuntimeStore(db, {
    onSyncNeeded:
      config.r2?.enabled && !config.r2?.skipNetworkSync
        ? () => syncCatalogToR2(db, config.r2, config.authSecret)
        : null,
  });
  store.startFlushTimer();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const generalLimiter = createRateLimiter({
    windowMs: 60_000,
    max: Number(config.rateLimitMax) || 180,
  });
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    max: Number(config.authRateLimitMax) || 60,
  });
  const adminLimiter = createRateLimiter({
    windowMs: 60_000,
    max: Number(config.adminRateLimitMax) || 40,
  });

  // Attach req.user if valid Bearer session token is present
  app.use((req, _res, next) => {
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifySessionToken(token, config.authSecret);
      if (payload?.uid) {
        const user = db
          .prepare(
            'SELECT id, telegram_id, username, first_name, last_name, photo_url, language_code, is_dev, can_notify FROM users WHERE id = ?',
          )
          .get(payload.uid);
        if (user) {
          req.user = user;
        }
      }
    }
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return next();
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'kissdrama-api',
      uptimeSec: Math.round(process.uptime()),
      devAuthEnabled: config.allowDevAuth,
      telegramConfigured: Boolean(config.botToken),
      botMode: config.botMode || 'off',
      cache: store.stats(),
    });
  });

  // Bot webhook is verified by X-Telegram-Bot-Api-Secret-Token
  app.use('/api/bot', createBotWebhookRouter(config, db, store));

  app.use('/api/', generalLimiter);
  app.use('/api/auth', authLimiter, createAuthRouter(db, config, store));
  app.use('/api/dramas', createDramasRouter(db, requireAuth, store));
  app.use('/api/episodes', createEpisodesRouter(db, requireAuth, store, config));
  app.use('/api/admin', adminLimiter, createAdminRouter(db, config, store));

  // Social Share Preview pages for Facebook / Telegram / WhatsApp / Messenger crawlers
  app.get(['/s', '/s/:dramaId', '/s/:dramaId/:ep', '/s/:dramaId/:ep/:slug'], (req, res) => {
    const dramaId = req.params.dramaId ?? req.query.drama ?? null;
    const epNum = req.params.ep ?? req.query.ep ?? null;
    const meta = resolveShareMeta(req, db, config, {
      dramaId,
      episodeNumber: epNum,
      sharePath: req.originalUrl,
    });
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(renderShareLandingHtml(meta));
  });

  // Serve built client static files with long-lived CDN/browser cache headers
  if (config.clientDistDir && fs.existsSync(config.clientDistDir)) {
    const indexHtmlPath = path.join(config.clientDistDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : null;

    app.use(
      '/assets',
      express.static(path.join(config.clientDistDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      }),
    );
    app.use(
      '/posters',
      express.static(path.join(config.clientDistDir, 'posters'), {
        maxAge: '1d',
      }),
    );
    app.use(
      express.static(config.clientDistDir, {
        index: false,
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      if (cachedIndexHtml) {
        const meta = resolveShareMeta(req, db, config, {
          dramaId: req.query.drama ?? null,
          episodeNumber: req.query.ep ?? null,
        });
        return res.type('html').send(injectOgTagsIntoHtml(cachedIndexHtml, meta));
      }
      return res.sendFile(indexHtmlPath);
    });
  }

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  app.locals.store = store;
  return app;
}
