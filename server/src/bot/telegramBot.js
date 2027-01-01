/**
 * Shared Telegram Bot API helpers supporting both Webhook (multi-instance scalable)
 * and Long-Polling (local dev without public HTTPS).
 */
export async function callTelegramApi(botToken, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Telegram API ${method} HTTP ${res.status}`);
  }
  return res.json();
}

export async function handleTelegramUpdate(update, { botToken, webAppUrl }) {
  const msg = update?.message;
  if (!msg || !msg.text) return;

  if (msg.text.startsWith('/start')) {
    const chatId = msg.chat.id;
    const firstName = msg.from?.first_name || 'Friend';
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

export function startTelegramBotPoller({ botToken, webAppUrl }) {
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
            await handleTelegramUpdate(update, { botToken, webAppUrl }).catch(
              (err) => console.error('[bot] handleUpdate error:', err.message),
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
