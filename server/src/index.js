import { createApp } from './app.js';
import {
  fetchBotUsername,
  registerTelegramWebhook,
  startTelegramBotPoller,
} from './bot/telegramBot.js';
import { loadConfig } from './config.js';
import { initDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import {
  restoreCatalogFromR2,
  syncCatalogToR2,
} from './storage/catalogSync.js';

const config = loadConfig();
if (config.botToken && !config.botUsername) {
  config.botUsername = await fetchBotUsername(config.botToken);
  if (config.botUsername) {
    console.log(`[bot] Resolved bot username: @${config.botUsername}`);
  }
}
const db = initDatabase(config.dbPath);

const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM dramas').get().cnt;
if (existingCount === 0) {
  let restoredFromR2 = false;
  if (config.r2?.enabled) {
    try {
      const res = await restoreCatalogFromR2(db, config.r2, config.authSecret);
      if (res.restored) {
        restoredFromR2 = true;
        console.log(
          `[r2-sync] Restored ${res.dramaCount} dramas, ${res.episodeCount} episodes, ${res.userCount || 0} users from Cloudflare R2.`,
        );
      }
    } catch (err) {
      console.error('[r2-sync] restore error:', err.message);
    }
  }

  const alreadyInitialized =
    db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('catalog_initialized')?.value === '1';

  if (!restoredFromR2 && !alreadyInitialized) {
    const seedResult = seedDatabase(db);
    if (seedResult.seeded) {
      console.log(`[seed] Seeded ${seedResult.dramaCount} dramas into SQLite.`);
      if (config.r2?.enabled) {
        syncCatalogToR2(db, config.r2, config.authSecret).catch((err) =>
          console.error('[r2-sync] initial backup failed:', err.message),
        );
      }
    }
  }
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
    db,
    store: app.locals.store,
    config,
  });
}

async function shutdown() {
  botPoller?.stop();
  await app.locals.store?.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
