/**
 * Lightweight Telegram Bot API poller for /start command.
 * Responds with an inline WebApp button launching the KissDrama Mini App.
 */
export function startTelegramBotPoller({ botToken, webAppUrl }) {
  if (!botToken) {
    console.warn('[bot] BOT_TOKEN is empty; Telegram bot polling skipped.');
    return { stop: () => {} };
  }

  const baseUrl = `https://api.telegram.org/bot${botToken}`;
  let offset = 0;
  let stopped = false;

  async function callTelegram(method, payload) {
    const res = await fetch(`${baseUrl}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Telegram API ${method} HTTP ${res.status}`);
    }
    return res.json();
  }

  async function handleUpdate(update) {
    const msg = update.message;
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

      await callTelegram('sendMessage', {
        chat_id: chatId,
        text:
          `សួស្តី ${firstName}! 🍿\n` +
          `ស្វាគមន៍មកកាន់ KissDrama — កម្មវិធីទស្សនាឈុតរឿងភាគខ្លីៗបែបបញ្ឈរ!\n\n` +
          `Welcome to KissDrama! Tap the button below to launch the Drama Shots Mini App.`,
        reply_markup: replyMarkup,
      });
    }
  }

  async function poll() {
    while (!stopped) {
      try {
        const data = await callTelegram('getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message'],
        });
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = update.update_id + 1;
            await handleUpdate(update).catch((err) =>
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
