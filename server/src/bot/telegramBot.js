import crypto from 'node:crypto';
import { upsertUser } from '../db.js';
import { syncCatalogToR2 } from '../storage/catalogSync.js';
import { putR2BinaryObject } from '../storage/r2.js';
import {
  extractFirstHttpUrl,
  isVideoMediaUrl,
  resolveAndImportWebMedia,
} from '../storage/webMedia.js';

const BOT_MAX_FILE_BYTES = 20 * 1024 * 1024;
const mediaGroupBuffer = new Map();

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

function splitBotCaption(rawCaption, fallbackTitle) {
  const cleaned = String(rawCaption || '').trim();
  if (!cleaned) {
    return { title: fallbackTitle, caption: '' };
  }
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const title = (lines[0] || fallbackTitle).slice(0, 90);
  const caption = lines.slice(1).join(' ').slice(0, 260);
  return { title, caption };
}

async function downloadTelegramFile(botToken, fileId) {
  const info = await callTelegramApi(botToken, 'getFile', { file_id: fileId });
  const filePath = info?.result?.file_path;
  if (!filePath) {
    throw new Error('Missing Telegram file_path');
  }
  const fileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
  const res = await fetch(fileUrl);
  if (!res.ok) {
    throw new Error(`Download failed: HTTP ${res.status}`);
  }
  const arr = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    filePath,
  };
}

function getOrCreateBotDrama(db, posterFallback = '/posters/admin-avatar.jpg') {
  const slug = 'linfafa-vip8-drops';
  let drama = db.prepare('SELECT * FROM dramas WHERE slug = ?').get(slug);
  if (!drama) {
    const info = db
      .prepare(`
        INSERT INTO dramas (
          slug, title_en, title_km, synopsis_en, synopsis_km,
          genre, tags, poster_url, backdrop_url, is_featured, is_hot, release_year
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 2027)
      `)
      .run(
        slug,
        'LinFafa VIP8 Drops',
        'ឈុតពិសេស LinFafa VIP8',
        'Exclusive short videos & photo stories.',
        'ឈុតវីដេអូ និងរូបភាពពិសេសៗប្រចាំថ្ងៃ។',
        'Romance',
        JSON.stringify(['VIP8', 'Hot']),
        posterFallback,
        posterFallback,
      );
    drama = db
      .prepare('SELECT * FROM dramas WHERE id = ?')
      .get(Number(info.lastInsertRowid));
  }
  const maxEp =
    db
      .prepare('SELECT COALESCE(MAX(episode_number), 0) AS max_num FROM episodes WHERE drama_id = ?')
      .get(drama.id)?.max_num || 0;
  return { drama, nextEpisodeNumber: maxEp + 1 };
}

function syncAfterBotWrite(db, store, config) {
  store?.invalidateCatalog();
  store?.markStateDirty();
  if (config?.r2?.enabled && !config?.r2?.skipNetworkSync) {
    syncCatalogToR2(db, config.r2, config.authSecret).catch((err) => {
      console.error('[bot-r2-sync] error:', err.message);
    });
  }
}

function parseBotFloatingAdFlag(text) {
  const raw = String(text || '');
  const hasFlag = /(?:^|\s)(?:#ad|\/ad)\b/i.test(raw);
  const cleaned = raw.replace(/(?:^|\s)(?:#ad|\/ad)\b/gi, ' ').trim();
  return { showFloatingAd: hasFlag, cleanedText: cleaned };
}

function buildBotPostKeyboard(launchUrl, episodeId, showFloatingAd) {
  const rows = [];
  if (launchUrl) {
    rows.push([{ text: '▶️ បើកមើលក្នុង App', web_app: { url: launchUrl } }]);
  }
  if (episodeId) {
    const nextVal = showFloatingAd ? 0 : 1;
    rows.push([
      {
        text: showFloatingAd
          ? '📢 Floating AD: បើក ✅ (ចុចដើម្បីបិទ)'
          : '📢 បើក Floating AD (ចុចដើម្បីបើក)',
        callback_data: `toggle_ad:${episodeId}:${nextVal}`,
      },
    ]);
  }
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

async function publishPhotoPostFromBot({
  db,
  store,
  config,
  botToken,
  webAppUrl,
  chatId,
  captionText,
  photoUrls,
  thumbnailUrl = '',
  authorName = '',
  authorAvatarUrl = '',
  sourceDomain = '',
  audioUrl = '',
  showFloatingAd = false,
}) {
  const firstVideo = photoUrls.find((u) => isVideoMediaUrl(u)) || '';
  const firstImage = photoUrls.find((u) => !isVideoMediaUrl(u)) || '';
  const safeThumb =
    thumbnailUrl && !isVideoMediaUrl(thumbnailUrl)
      ? thumbnailUrl
      : firstImage || '/posters/admin-avatar.jpg';
  const fallbackTitle = firstVideo && firstImage
    ? 'ឈុតវីដេអូ និងរូបភាពថ្មី'
    : firstVideo
      ? 'វីដេអូអូសមើលថ្មី'
      : 'រូបភាពថ្មី';
  const { showFloatingAd: flagInCaption, cleanedText } = parseBotFloatingAdFlag(captionText);
  const enableFloatingAd = Boolean(showFloatingAd || flagInCaption);
  const { title, caption } = splitBotCaption(cleanedText, fallbackTitle);
  const { drama, nextEpisodeNumber } = getOrCreateBotDrama(db, safeThumb);

  let insertedEpisodeId = 0;
  db.exec('BEGIN');
  try {
    const info = db.prepare(`
      INSERT INTO episodes (
        drama_id, episode_number, title_en, title_km,
        caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_ep_label, show_floating_ad, author_name, author_photo_url, source_domain, audio_url,
        thumbnail_url, duration_sec
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'mp4', ?, 1, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      drama.id,
      nextEpisodeNumber,
      title,
      title,
      caption,
      caption,
      firstVideo || photoUrls[0],
      JSON.stringify(photoUrls),
      enableFloatingAd ? 1 : 0,
      authorName,
      authorAvatarUrl,
      sourceDomain,
      audioUrl,
      safeThumb,
      firstVideo ? 60 : 15,
    );
    insertedEpisodeId = Number(info.lastInsertRowid);
    db.prepare(
      'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
    ).run(drama.id, drama.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  syncAfterBotWrite(db, store, config);

  const launchUrl = webAppUrl?.startsWith('https://')
    ? `${webAppUrl.replace(/\/+$/, '')}/?drama=${drama.id}&ep=${nextEpisodeNumber}`
    : null;
  const kindLabel = firstVideo && firstImage
    ? `វីដេអូ + រូបភាពអូសមើល (${photoUrls.length} slides)`
    : firstVideo
      ? `វីដេអូអូសមើល (${photoUrls.length} ឈុត)`
      : `រូបភាព (${photoUrls.length} សន្លឹក)`;
  await callTelegramApi(botToken, 'sendMessage', {
    chat_id: chatId,
    text: `✅ បានផុស${kindLabel} ចូល LinFafa VIP8 រួចរាល់!\n📌 ${title}`,
    reply_markup: buildBotPostKeyboard(launchUrl, insertedEpisodeId, enableFloatingAd),
  });
}

export async function handleTelegramUpdate(
  update,
  { botToken, webAppUrl = '', db = null, store = null, config = null },
) {
  const cb = update?.callback_query;
  if (cb?.data && db) {
    const senderId = String(cb.from?.id || '');
    const adminIds = Array.isArray(config?.adminTelegramIds)
      ? config.adminTelegramIds
      : [];
    if (!adminIds.includes(senderId)) {
      await callTelegramApi(botToken, 'answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Admin only',
        show_alert: false,
      }).catch(() => {});
      return;
    }

    const match = /^toggle_ad:(\d+):(0|1)$/.exec(String(cb.data));
    if (match) {
      const episodeId = Number(match[1]);
      const nextVal = Number(match[2]) === 1 ? 1 : 0;
      const ep = db
        .prepare('SELECT id, drama_id, episode_number FROM episodes WHERE id = ?')
        .get(episodeId);
      if (!ep) {
        await callTelegramApi(botToken, 'answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'រកមិនឃើញផុសនេះទេ',
          show_alert: false,
        }).catch(() => {});
        return;
      }

      db.prepare('UPDATE episodes SET show_floating_ad = ? WHERE id = ?').run(
        nextVal,
        episodeId,
      );
      syncAfterBotWrite(db, store, config);

      const launchUrl = webAppUrl?.startsWith('https://')
        ? `${webAppUrl.replace(/\/+$/, '')}/?drama=${ep.drama_id}&ep=${ep.episode_number}`
        : null;
      const chatId = cb.message?.chat?.id;
      const messageId = cb.message?.message_id;
      if (chatId && messageId) {
        await callTelegramApi(botToken, 'editMessageReplyMarkup', {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: buildBotPostKeyboard(launchUrl, episodeId, nextVal === 1),
        }).catch(() => {});
      }
      await callTelegramApi(botToken, 'answerCallbackQuery', {
        callback_query_id: cb.id,
        text:
          nextVal === 1
            ? '📢 បានបើក Floating AD លើផុសនេះហើយ!'
            : '✅ បានបិទ Floating AD លើផុសនេះហើយ',
        show_alert: false,
      }).catch(() => {});
    }
    return;
  }

  const msg = update?.message;
  if (!msg) return;

  const chatId = msg.chat?.id;
  const from = msg.from;

  if (msg.text && msg.text.startsWith('/start')) {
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
                text: '🎬 បើក LinFafa VIP8 / Watch Now',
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
        `ស្វាគមន៍មកកាន់ LinFafa VIP8 — កម្មវិធីទស្សនាឈុតពិសេសៗ!\n\n` +
        `Welcome to LinFafa VIP8! Tap the button below to launch the Mini App.`,
      reply_markup: replyMarkup,
    });
    return;
  }

  // Handle Admin pasting a TikTok or website media link directly into Bot chat
  const webLink = msg.text ? extractFirstHttpUrl(msg.text) : null;
  if (webLink && db && msg.chat?.type === 'private') {
    const senderId = String(from?.id || '');
    const adminIds = Array.isArray(config?.adminTelegramIds)
      ? config.adminTelegramIds
      : [];
    if (!adminIds.includes(senderId)) return;

    const { showFloatingAd: enableFloatingAd } = parseBotFloatingAdFlag(msg.text);

    try {
      const imported = await resolveAndImportWebMedia(webLink, config?.r2);
      if (imported.photoUrls && imported.photoUrls.length > 0) {
        await publishPhotoPostFromBot({
          db,
          store,
          config,
          botToken,
          webAppUrl,
          chatId,
          captionText: imported.title || imported.description || '',
          photoUrls: imported.photoUrls,
          thumbnailUrl: imported.thumbnailUrl || '',
          authorName: imported.authorName || '',
          authorAvatarUrl: imported.authorAvatarUrl || '',
          sourceDomain: imported.sourceDomain || '',
          audioUrl: imported.audioUrl || '',
          showFloatingAd: enableFloatingAd,
        });
        return;
      }

      const cleanTitle = String(imported.title || '').trim().slice(0, 220);
      const cleanCaption = String(imported.description || imported.title || '')
        .trim()
        .slice(0, 220);
      const authorLabel = String(imported.authorName || '').trim().slice(0, 60);
      const authorAvatarUrl = String(imported.authorAvatarUrl || '').trim();
      const sourceDomain = String(imported.sourceDomain || '').trim().toLowerCase().slice(0, 80);
      const thumbUrl = imported.thumbnailUrl || '/posters/admin-avatar.jpg';
      const { drama, nextEpisodeNumber } = getOrCreateBotDrama(db, thumbUrl);
      let insertedEpisodeId = 0;
      db.exec('BEGIN');
      try {
        const info = db.prepare(`
          INSERT INTO episodes (
            drama_id, episode_number, title_en, title_km,
            caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_on_discover, show_ep_label, show_floating_ad, author_name, author_photo_url, source_domain,
            thumbnail_url, duration_sec
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'mp4', '[]', 1, 1, 0, ?, ?, ?, ?, ?, ?)
        `).run(
          drama.id,
          nextEpisodeNumber,
          cleanTitle || cleanCaption || authorLabel || 'វីដេអូថ្មី',
          cleanTitle || cleanCaption || authorLabel || 'វីដេអូថ្មី',
          cleanCaption,
          cleanCaption,
          imported.videoUrl,
          enableFloatingAd ? 1 : 0,
          authorLabel,
          authorAvatarUrl,
          sourceDomain,
          thumbUrl,
          imported.durationSec,
        );
        insertedEpisodeId = Number(info.lastInsertRowid);
        db.prepare(
          'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
        ).run(drama.id, drama.id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      syncAfterBotWrite(db, store, config);
      const launchUrl = webAppUrl?.startsWith('https://')
        ? `${webAppUrl.replace(/\/+$/, '')}/?drama=${drama.id}&ep=${nextEpisodeNumber}`
        : null;
      await callTelegramApi(botToken, 'sendMessage', {
        chat_id: chatId,
        text: `✅ បានទាញវីដេអូពី Link និងផុសរួចរាល់!\n👤 ${authorLabel || 'Web'}\n📌 ${cleanTitle || cleanCaption || 'វីដេអូថ្មី'} (${imported.durationSec}s)`,
        reply_markup: buildBotPostKeyboard(launchUrl, insertedEpisodeId, enableFloatingAd),
      });
    } catch (err) {
      await callTelegramApi(botToken, 'sendMessage', {
        chat_id: chatId,
        text: `⚠️ មិនអាចទាញ Link នេះបានទេ: ${err.message}`,
      }).catch(() => {});
    }
    return;
  }

  // Handle Admin video / photo forward or upload directly into the Bot
  const videoMedia =
    msg.video ||
    (msg.document && String(msg.document.mime_type || '').startsWith('video/')
      ? msg.document
      : null);
  const photoArray = Array.isArray(msg.photo) && msg.photo.length > 0 ? msg.photo : null;

  if (!videoMedia && !photoArray) return;
  if (!db || msg.chat?.type !== 'private') return;

  const senderId = String(from?.id || '');
  const adminIds = Array.isArray(config?.adminTelegramIds) ? config.adminTelegramIds : [];
  if (!adminIds.includes(senderId)) {
    if (adminIds.length === 0 && chatId) {
      await callTelegramApi(botToken, 'sendMessage', {
        chat_id: chatId,
        text: `ℹ️ សូមបន្ថែម Telegram ID របស់បង (${senderId}) ទៅក្នុង ADMIN_TELEGRAM_IDS លើ Render ដើម្បីអាចផ្ញើវីដេអូផុសតាម Bot បាន!`,
      }).catch(() => {});
    }
    return;
  }

  if (!config?.r2?.enabled) {
    await callTelegramApi(botToken, 'sendMessage', {
      chat_id: chatId,
      text: '⚠️ Cloudflare R2 មិនទាន់បានកំណត់នៅលើ Server ទេ ដូច្នេះមិនអាចរក្សាទុក File តាម Bot បានទេ។',
    });
    return;
  }

function enqueueMediaGroupItem(
  groupId,
  mediaUrl,
  { captionText, thumbnailUrl = '', publishArgs },
) {
  let entry = mediaGroupBuffer.get(groupId);
  if (!entry) {
    entry = {
      urls: [],
      captionText: '',
      thumbnailUrl: '',
      timer: null,
    };
    mediaGroupBuffer.set(groupId, entry);
  }
  entry.urls.push(mediaUrl);
  if (captionText && !entry.captionText) {
    entry.captionText = captionText;
  }
  if (thumbnailUrl && !isVideoMediaUrl(thumbnailUrl) && !entry.thumbnailUrl) {
    entry.thumbnailUrl = thumbnailUrl;
  }
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    mediaGroupBuffer.delete(groupId);
    publishPhotoPostFromBot({
      ...publishArgs,
      captionText: entry.captionText,
      photoUrls: entry.urls,
      thumbnailUrl: entry.thumbnailUrl,
    }).catch((err) => {
      console.error('[bot] media album publish error:', err.message);
    });
  }, 900);
}

  if (videoMedia) {
    if (videoMedia.file_size && videoMedia.file_size > BOT_MAX_FILE_BYTES) {
      await callTelegramApi(botToken, 'sendMessage', {
        chat_id: chatId,
        text: '⚠️ វីដេអូនេះធំជាង 20MB (ដែនកំណត់ Telegram Bot API)។ សូម Upload តាម Admin Studio ក្នុង Mini App វិញបង!',
      });
      return;
    }

    const { buffer } = await downloadTelegramFile(botToken, videoMedia.file_id);
    const mime = videoMedia.mime_type || 'video/mp4';
    const ext = mime.includes('webm') ? '.webm' : '.mp4';
    const videoKey = `videos/bot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    const publicVideoUrl = await putR2BinaryObject(config.r2, videoKey, buffer, mime);

    let thumbUrl = '/posters/admin-avatar.jpg';
    const tgThumb = videoMedia.thumbnail || videoMedia.thumb;
    if (tgThumb?.file_id) {
      try {
        const thumbData = await downloadTelegramFile(botToken, tgThumb.file_id);
        const thumbKey = `posters/bot-thumb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
        thumbUrl = await putR2BinaryObject(config.r2, thumbKey, thumbData.buffer, 'image/jpeg');
      } catch {
        // Keep fallback thumbnail
      }
    }

    const groupId = msg.media_group_id ? String(msg.media_group_id) : null;
    if (groupId) {
      enqueueMediaGroupItem(groupId, publicVideoUrl, {
        captionText: msg.caption || '',
        thumbnailUrl: thumbUrl !== '/posters/admin-avatar.jpg' ? thumbUrl : '',
        publishArgs: { db, store, config, botToken, webAppUrl, chatId },
      });
      return;
    }

    const { showFloatingAd: enableFloatingAd, cleanedText } = parseBotFloatingAdFlag(
      msg.caption || '',
    );
    const { title, caption } = splitBotCaption(cleanedText, 'វីដេអូថ្មី');
    const { drama, nextEpisodeNumber } = getOrCreateBotDrama(db, thumbUrl);
    const durationSec = Math.max(5, Math.round(Number(videoMedia.duration) || 60));

    let insertedEpisodeId = 0;
    db.exec('BEGIN');
    try {
      const info = db.prepare(`
        INSERT INTO episodes (
          drama_id, episode_number, title_en, title_km,
          caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_floating_ad,
          thumbnail_url, duration_sec
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'mp4', '[]', 1, ?, ?, ?)
      `).run(
        drama.id,
        nextEpisodeNumber,
        title,
        title,
        caption,
        caption,
        publicVideoUrl,
        enableFloatingAd ? 1 : 0,
        thumbUrl,
        durationSec,
      );
      insertedEpisodeId = Number(info.lastInsertRowid);
      db.prepare(
        'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
      ).run(drama.id, drama.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    syncAfterBotWrite(db, store, config);

    const launchUrl = webAppUrl?.startsWith('https://')
      ? `${webAppUrl.replace(/\/+$/, '')}/?drama=${drama.id}&ep=${nextEpisodeNumber}`
      : null;
    await callTelegramApi(botToken, 'sendMessage', {
      chat_id: chatId,
      text: `✅ បានផុសវីដេអូចូល LinFafa VIP8 រួចរាល់!\n📌 ${title} (${durationSec}s)`,
      reply_markup: buildBotPostKeyboard(launchUrl, insertedEpisodeId, enableFloatingAd),
    });
    return;
  }

  if (photoArray) {
    const largest = photoArray[photoArray.length - 1];
    const { buffer } = await downloadTelegramFile(botToken, largest.file_id);
    const photoKey = `posters/bot-photo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
    const publicPhotoUrl = await putR2BinaryObject(config.r2, photoKey, buffer, 'image/jpeg');

    const groupId = msg.media_group_id ? String(msg.media_group_id) : null;
    if (!groupId) {
      await publishPhotoPostFromBot({
        db,
        store,
        config,
        botToken,
        webAppUrl,
        chatId,
        captionText: msg.caption || '',
        photoUrls: [publicPhotoUrl],
      });
      return;
    }

    enqueueMediaGroupItem(groupId, publicPhotoUrl, {
      captionText: msg.caption || '',
      thumbnailUrl: publicPhotoUrl,
      publishArgs: { db, store, config, botToken, webAppUrl, chatId },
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
    allowed_updates: ['message', 'callback_query'],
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
  config = null,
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
          allowed_updates: ['message', 'callback_query'],
        });
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = update.update_id + 1;
            await handleTelegramUpdate(update, {
              botToken,
              webAppUrl,
              db,
              store,
              config,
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
