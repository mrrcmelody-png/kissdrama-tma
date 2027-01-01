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

export function loadConfig() {
  return {
    port: Number(process.env.PORT) || 4000,
    nodeEnv,
    isProd,
    botToken: (process.env.BOT_TOKEN || '').trim(),
    webAppUrl: (
      process.env.WEBAPP_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      ''
    ).trim(),
    authSecret: (process.env.AUTH_SECRET || '').trim() || fallbackSecret,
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
  };
}
