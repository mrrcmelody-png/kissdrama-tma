import crypto from 'node:crypto';
import express from 'express';
import { handleTelegramUpdate } from '../bot/telegramBot.js';

function timingSafeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createBotWebhookRouter(config) {
  const router = express.Router();

  /**
   * POST /api/bot/webhook
   * Verifies X-Telegram-Bot-Api-Secret-Token and processes update asynchronously.
   */
  router.post('/webhook', (req, res) => {
    if (!config.botToken || !config.botWebhookSecret) {
      return res.status(503).json({ error: 'Bot webhook not configured' });
    }

    const provided = (
      req.headers['x-telegram-bot-api-secret-token'] || ''
    ).toString();
    if (!timingSafeMatch(provided, config.botWebhookSecret)) {
      return res.status(401).json({ error: 'Invalid webhook secret token' });
    }

    // Respond 200 OK immediately so Telegram never retries due to slow I/O
    res.json({ ok: true });

    handleTelegramUpdate(req.body, {
      botToken: config.botToken,
      webAppUrl: config.webAppUrl,
    }).catch((err) => {
      console.error('[bot] webhook update error:', err.message);
    });
  });

  return router;
}
