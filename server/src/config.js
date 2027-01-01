import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(serverDir, '..');

// Load root .env if present, then server/.env
for (const envPath of [path.join(rootDir, '.env'), path.join(serverDir, '.env')]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

// Ephemeral fallback secret for local dev only; never reused across prod restarts
const fallbackSecret = crypto.randomBytes(32).toString('hex');

function resolveBotMode() {
  const explicit = (process.env.BOT_MODE || '').trim().toLowerCase();
  if (explicit === 'webhook' || explicit === 'polling' || explicit === 'off') {
    return explicit;
  }
  return process.env.ENABLE_BOT_POLLING === 'true' ? 'polling' : 'off';
}

export function loadConfig() {
  const botToken = (process.env.BOT_TOKEN || '').trim();
  const authSecret = (process.env.AUTH_SECRET || '').trim() || fallbackSecret;
  const derivedWebhookSecret = botToken
    ? crypto
        .createHmac('sha256', authSecret)
        .update(`tg-webhook:${botToken}`)
        .digest('hex')
        .slice(0, 48)
    : '';

  return {
    port: Number(process.env.PORT) || 4000,
    nodeEnv,
    isProd,
    botToken,
    webAppUrl: (
      process.env.WEBAPP_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      ''
    ).trim(),
    miniAppUrl: (process.env.MINIAPP_URL || '').trim(),
    miniAppShortName: (process.env.MINIAPP_SHORT_NAME || '').trim(),
    botUsername: (process.env.BOT_USERNAME || '').trim(),
    authSecret,
    botMode: resolveBotMode(),
    botWebhookSecret:
      (process.env.BOT_WEBHOOK_SECRET || '').trim() || derivedWebhookSecret,
    adminKey: (process.env.ADMIN_KEY || '').trim(),
    adminTelegramIds: (process.env.ADMIN_TELEGRAM_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    allowDevAuth: isProd
      ? process.env.ALLOW_DEV_AUTH === 'true'
      : process.env.ALLOW_DEV_AUTH !== 'false',
    enableBotPolling: process.env.ENABLE_BOT_POLLING === 'true',
    dbPath: process.env.DB_PATH || path.join(serverDir, 'data', 'kissdrama.db'),
    clientDistDir: path.join(rootDir, 'client', 'dist'),
    r2: (() => {
      const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
      const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
      const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
      const bucket = (process.env.R2_BUCKET || 'kissdrama-media').trim();
      const publicUrl = (process.env.R2_PUBLIC_URL || '').trim();
      return {
        accountId,
        accessKeyId,
        secretAccessKey,
        bucket,
        publicUrl,
        enabled: Boolean(
          accountId && accessKeyId && secretAccessKey && bucket && publicUrl,
        ),
      };
    })(),
  };
}
