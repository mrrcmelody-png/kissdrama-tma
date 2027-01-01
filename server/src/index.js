import { createApp } from './app.js';
import {
  registerTelegramWebhook,
  startTelegramBotPoller,
} from './bot/telegramBot.js';
import { loadConfig } from './config.js';
import { initDatabase } from './db.js';
import { seedDatabase } from './seed.js';

const config = loadConfig();
const db = initDatabase(config.dbPath);
const seedResult = seedDatabase(db);
if (seedResult.seeded) {
  console.log(`[seed] Seeded ${seedResult.dramaCount} dramas into SQLite.`);
}

const app = createApp(db, config);
const server = app.listen(config.port, () => {
  console.log(`[server] KissDrama API running on http://localhost:${config.port}`);
});

let botPoller = null;
if (config.botMode === 'webhook') {
  registerTelegramWebhook({
    botToken: config.botToken,
    webAppUrl: config.webAppUrl,
    secretToken: config.botWebhookSecret,
  }).catch((err) => {
    console.error('[bot] webhook registration failed:', err.message);
  });
} else if (config.botMode === 'polling') {
  botPoller = startTelegramBotPoller({
    botToken: config.botToken,
    webAppUrl: config.webAppUrl,
  });
}

function shutdown() {
  botPoller?.stop();
  app.locals.store?.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
