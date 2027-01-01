import { upsertUser } from '../db.js';

/**
 * Shared Telegram Bot API helpers supporting Webhook, Long-Polling,
 * and rate-safe new-release notifications to opted-in users.
 */
export async function callTelegramApi(botToken, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const err = new Error(
      data.description || `Telegram API ${method} HTTP ${res.status}`,
    );
    err.statusCode = data.error_code || res.status;
    throw err;
  }
  return data;
}

export async function handleTelegramUpdate(
  update,
  { botToken, webAppUrl, db = null, store = null },
) {
  const msg = update?.message;
  if (!msg || !msg.text) return;

  if (msg.text.startsWith('/start')) {
    const chatId = msg.chat.id;
    const from = msg.from;
    const firstName = from?.first_name || 'Friend';

    // Record user as reachable when they /start the bot
    if (db && from?.id) {
      upsertUser(db, {
        telegram_id: String(from.id),
        username: from.username || null,
        first_name: from.first_name || 'Viewer',
        last_name: from.last_name || null,
        language_code: from.language_code || 'km',
        is_dev: false,
        can_notify: true,
      });
      store?.markStateDirty();
    }

    const replyMarkup = webAppUrl.startsWith('https://')
      ? {
          inline_keyboard: [
            [
              {
                text: '🎬 បើក KissDrama Shots / Watch Now',
                web_app: { url: webAppUrl },
              },
            ],
          ],
        }
      : undefined;

    await callTelegramApi(botToken, 'sendMessage', {
      chat_id: chatId,
      text:
        `សួស្តី ${firstName}! 🍿\n` +
        `ស្វាគមន៍មកកាន់ KissDrama — កម្មវិធីទស្សនាឈុតរឿងភាគខ្លីៗបែបបញ្ឈរ!\n\n` +
        `Welcome to KissDrama! Tap the button below to launch the Drama Shots Mini App.`,
      reply_markup: replyMarkup,
    });
  }
}

/**
 * Send a rate-limited release notification (~25 msg/sec) to all opted-in users.
 */
export async function broadcastNewRelease({
  db,
  botToken,
  webAppUrl,
  drama,
  episode = null,
  store = null,
}) {
  if (!botToken || !webAppUrl?.startsWith('https://')) {
    return { sent: 0, failed: 0, total: 0 };
  }

  const recipients = db
    .prepare(
      'SELECT telegram_id FROM users WHERE can_notify = 1 AND is_dev = 0 ORDER BY last_seen_at DESC',
    )
    .all();

  if (recipients.length === 0) {
    return { sent: 0, failed: 0, total: 0 };
  }

  const epNum = episode?.episode_number || 1;
  const base = webAppUrl.replace(/\/+$/, '');
  const launchUrl = `${base}/?drama=${drama.id}&ep=${epNum}`;

  const text = episode
    ? `🔥 ភាគថ្មីចេញហើយ!\n\n🎬 ${drama.title_km}\n📌 EP ${epNum}: ${episode.title_km || episode.title_en}\n\nចុចប៊ូតុងខាងក្រោមដើម្បីទស្សនាឥឡូវនេះ!`
    : `✨ រឿងថ្មីមកដល់ហើយ!\n\n🎬 ${drama.title_km} (${drama.title_en})\n🏷 ${drama.genre}\n\nចុចប៊ូតុងខាងក្រោមដើម្បីទស្សនាឥឡូវនេះ!`;

  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: episode
            ? `▶️ មើលភាគទី ${epNum} ឥឡូវនេះ`
            : '▶️ មើលរឿងថ្មីឥឡូវនេះ',
          web_app: { url: launchUrl },
        },
      ],
    ],
  };

  let sent = 0;
  let failed = 0;

  for (const row of recipients) {
    try {
      await callTelegramApi(botToken, 'sendMessage', {
        chat_id: row.telegram_id,
        text,
        reply_markup: replyMarkup,
      });
      sent += 1;
    } catch (err) {
      failed += 1;
      // Disable notifications for users who blocked the bot
      if (err.statusCode === 403 || err.statusCode === 400) {
        db.prepare('UPDATE users SET can_notify = 0 WHERE telegram_id = ?').run(
          row.telegram_id,
        );
        store?.markStateDirty();
      }
    }
    // ~25 msgs/sec pacing to stay safely under Telegram's 30 msg/sec limit
    await new Promise((r) => setTimeout(r, 40));
  }

  return { sent, failed, total: recipients.length };
}

export async function fetchBotUsername(botToken) {
  if (!botToken) return '';
  try {
    const data = await callTelegramApi(botToken, 'getMe', {});
    return data.result?.username || '';
  } catch (err) {
    console.warn('[bot] getMe failed:', err.message);
    return '';
  }
}

export async function registerTelegramWebhook({
  botToken,
  webAppUrl,
  secretToken,
}) {
  if (!botToken || !webAppUrl.startsWith('https://')) {
    console.warn(
      '[bot] Webhook registration skipped (requires BOT_TOKEN and https WEBAPP_URL).',
    );
    return false;
  }

  const webhookUrl = `${webAppUrl.replace(/\/+$/, '')}/api/bot/webhook`;
  const result = await callTelegramApi(botToken, 'setWebhook', {
    url: webhookUrl,
    secret_token: secretToken,
    allowed_updates: ['message'],
    drop_pending_updates: false,
  });
  console.log('[bot] Telegram webhook registered:', webhookUrl, result.ok);
  return Boolean(result.ok);
}

export function startTelegramBotPoller({
  botToken,
  webAppUrl,
  db = null,
  store = null,
}) {
  if (!botToken) {
    console.warn('[bot] BOT_TOKEN is empty; Telegram bot polling skipped.');
    return { stop: () => {} };
  }

  let offset = 0;
  let stopped = false;

  async function poll() {
    while (!stopped) {
      try {
        const data = await callTelegramApi(botToken, 'getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message'],
        });
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = update.update_id + 1;
            await handleTelegramUpdate(update, {
              botToken,
              webAppUrl,
              db,
              store,
            }).catch((err) =>
              console.error('[bot] handleUpdate error:', err.message),
            );
          }
        }
      } catch (err) {
        if (!stopped) {
          console.error('[bot] polling error:', err.message);
          await new Promise((r) => setTimeout(r, 4000));
        }
      }
    }
  }

  console.log('[bot] Telegram Bot /start poller started.');
  poll();

  return {
    stop() {
      stopped = true;
    },
  };
}
