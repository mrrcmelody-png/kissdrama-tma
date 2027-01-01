import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { extractBearerToken, verifySessionToken } from './auth/telegramAuth.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createDramasRouter } from './routes/dramas.js';
import { createEpisodesRouter } from './routes/episodes.js';

export function createApp(db, config) {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Attach req.user if valid Bearer session token is present
  app.use((req, _res, next) => {
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifySessionToken(token, config.authSecret);
      if (payload?.uid) {
        const user = db
          .prepare(
            'SELECT id, telegram_id, username, first_name, last_name, photo_url, language_code, is_dev FROM users WHERE id = ?',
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
      devAuthEnabled: config.allowDevAuth,
      telegramConfigured: Boolean(config.botToken),
    });
  });

  app.use('/api/auth', createAuthRouter(db, config));
  app.use('/api/dramas', createDramasRouter(db, requireAuth));
  app.use('/api/episodes', createEpisodesRouter(db, requireAuth));
  app.use('/api/admin', createAdminRouter(db, config));

  // Serve built client static files in production (if client/dist exists)
  if (config.clientDistDir && fs.existsSync(config.clientDistDir)) {
    app.use(express.static(config.clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  }

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
