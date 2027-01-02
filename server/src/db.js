import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Initialize SQLite database schema and ensure directory exists.
 * @param {string} dbPath - File path or ':memory:'
 * @returns {DatabaseSync}
 */
export function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec('PRAGMA cache_size = -16000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_id TEXT NOT NULL UNIQUE,
      username TEXT,
      first_name TEXT NOT NULL DEFAULT 'Guest',
      last_name TEXT,
      photo_url TEXT,
      language_code TEXT DEFAULT 'km',
      is_dev INTEGER NOT NULL DEFAULT 0,
      can_notify INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS dramas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_km TEXT NOT NULL,
      synopsis_en TEXT NOT NULL,
      synopsis_km TEXT NOT NULL,
      genre TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      poster_url TEXT NOT NULL,
      backdrop_url TEXT NOT NULL,
      total_episodes INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      likes_count INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_hot INTEGER NOT NULL DEFAULT 0,
      show_episodes INTEGER NOT NULL DEFAULT 1,
      release_year INTEGER NOT NULL DEFAULT 2026,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS episodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drama_id INTEGER NOT NULL,
      episode_number INTEGER NOT NULL,
      title_en TEXT NOT NULL,
      title_km TEXT NOT NULL,
      caption_en TEXT NOT NULL DEFAULT '',
      caption_km TEXT NOT NULL DEFAULT '',
      video_url TEXT NOT NULL,
      stream_type TEXT NOT NULL DEFAULT 'mp4' CHECK (stream_type IN ('mp4', 'hls')),
      photo_urls TEXT NOT NULL DEFAULT '[]',
      show_on_profile INTEGER NOT NULL DEFAULT 1,
      show_on_discover INTEGER NOT NULL DEFAULT 1,
      show_ep_label INTEGER NOT NULL DEFAULT 1,
      show_floating_ad INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      discover_tab TEXT NOT NULL DEFAULT '',
      search_tag TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT '',
      author_photo_url TEXT NOT NULL DEFAULT '',
      source_domain TEXT NOT NULL DEFAULT '',
      audio_url TEXT NOT NULL DEFAULT '',
      thumbnail_url TEXT NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 60,
      likes_count INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      real_views_count INTEGER NOT NULL DEFAULT 0,
      comments_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (drama_id) REFERENCES dramas(id) ON DELETE CASCADE,
      UNIQUE (drama_id, episode_number)
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id INTEGER NOT NULL,
      drama_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, drama_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (drama_id) REFERENCES dramas(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS episode_likes (
      user_id INTEGER NOT NULL,
      episode_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, episode_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS watch_history (
      user_id INTEGER NOT NULL,
      drama_id INTEGER NOT NULL,
      episode_id INTEGER NOT NULL,
      progress_sec REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, drama_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (drama_id) REFERENCES dramas(id) ON DELETE CASCADE,
      FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_watched_episodes (
      user_id INTEGER NOT NULL,
      episode_id INTEGER NOT NULL,
      watched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, episode_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS episode_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      episode_id INTEGER NOT NULL,
      user_id INTEGER,
      author_name TEXT NOT NULL,
      author_username TEXT,
      author_photo_url TEXT,
      parent_id INTEGER,
      body TEXT NOT NULL DEFAULT '',
      media_url TEXT,
      media_type TEXT CHECK (media_type IN ('image', 'voice')),
      audio_duration_sec INTEGER,
      likes_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (parent_id) REFERENCES episode_comments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS comment_likes (
      user_id INTEGER NOT NULL,
      comment_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, comment_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (comment_id) REFERENCES episode_comments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_episodes_drama ON episodes(drama_id, episode_number);
    CREATE INDEX IF NOT EXISTS idx_dramas_genre ON dramas(genre);
    CREATE INDEX IF NOT EXISTS idx_history_user ON watch_history(user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_watched_user ON user_watched_episodes(user_id, watched_at DESC);
    CREATE INDEX IF NOT EXISTS idx_comments_episode ON episode_comments(episode_id, created_at DESC);
  `);

  // Safe migration for existing SQLite files missing columns
  const dramaCols = db.prepare('PRAGMA table_info(dramas)').all();
  if (!dramaCols.some((c) => c.name === 'show_episodes')) {
    db.exec('ALTER TABLE dramas ADD COLUMN show_episodes INTEGER NOT NULL DEFAULT 1;');
  }
  const epCols = db.prepare('PRAGMA table_info(episodes)').all();
  if (!epCols.some((c) => c.name === 'comments_count')) {
    db.exec('ALTER TABLE episodes ADD COLUMN comments_count INTEGER NOT NULL DEFAULT 0;');
  }
  if (!epCols.some((c) => c.name === 'photo_urls')) {
    db.exec("ALTER TABLE episodes ADD COLUMN photo_urls TEXT NOT NULL DEFAULT '[]';");
  }
  if (!epCols.some((c) => c.name === 'show_on_profile')) {
    db.exec('ALTER TABLE episodes ADD COLUMN show_on_profile INTEGER NOT NULL DEFAULT 1;');
  }
  if (!epCols.some((c) => c.name === 'show_on_discover')) {
    db.exec('ALTER TABLE episodes ADD COLUMN show_on_discover INTEGER NOT NULL DEFAULT 1;');
  }
  if (!epCols.some((c) => c.name === 'show_ep_label')) {
    db.exec('ALTER TABLE episodes ADD COLUMN show_ep_label INTEGER NOT NULL DEFAULT 1;');
  }
  if (!epCols.some((c) => c.name === 'show_floating_ad')) {
    db.exec('ALTER TABLE episodes ADD COLUMN show_floating_ad INTEGER NOT NULL DEFAULT 0;');
  }
  if (!epCols.some((c) => c.name === 'is_pinned')) {
    db.exec('ALTER TABLE episodes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;');
  }
  if (!epCols.some((c) => c.name === 'discover_tab')) {
    db.exec("ALTER TABLE episodes ADD COLUMN discover_tab TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'search_tag')) {
    db.exec("ALTER TABLE episodes ADD COLUMN search_tag TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'author_name')) {
    db.exec("ALTER TABLE episodes ADD COLUMN author_name TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'author_photo_url')) {
    db.exec("ALTER TABLE episodes ADD COLUMN author_photo_url TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'source_domain')) {
    db.exec("ALTER TABLE episodes ADD COLUMN source_domain TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'audio_url')) {
    db.exec("ALTER TABLE episodes ADD COLUMN audio_url TEXT NOT NULL DEFAULT '';");
  }
  if (!epCols.some((c) => c.name === 'real_views_count')) {
    db.exec('ALTER TABLE episodes ADD COLUMN real_views_count INTEGER NOT NULL DEFAULT 0;');
    db.exec(
      'UPDATE episodes SET real_views_count = CASE WHEN views_count < 10000 THEN views_count ELSE 0 END;',
    );
  }
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (!userCols.some((c) => c.name === 'can_notify')) {
    db.exec('ALTER TABLE users ADD COLUMN can_notify INTEGER NOT NULL DEFAULT 0;');
  }
  const commentCols = db.prepare('PRAGMA table_info(episode_comments)').all();
  if (!commentCols.some((c) => c.name === 'media_url')) {
    db.exec('ALTER TABLE episode_comments ADD COLUMN media_url TEXT;');
    db.exec('ALTER TABLE episode_comments ADD COLUMN media_type TEXT;');
    db.exec('ALTER TABLE episode_comments ADD COLUMN audio_duration_sec INTEGER;');
  }

  return db;
}

/**
 * Upsert a Telegram or Dev user and return the user row.
 */
export function parsePhotoUrls(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.filter((u) => typeof u === 'string' && u.trim().length > 0);
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((u) => typeof u === 'string' && u.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function upsertUser(db, profile) {
  const telegramId = String(profile.telegram_id);
  const canNotify = profile.can_notify ? 1 : 0;
  const stmt = db.prepare(`
    INSERT INTO users (telegram_id, username, first_name, last_name, photo_url, language_code, is_dev, can_notify, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(telegram_id) DO UPDATE SET
      username = COALESCE(excluded.username, users.username),
      first_name = COALESCE(excluded.first_name, users.first_name),
      last_name = excluded.last_name,
      photo_url = COALESCE(excluded.photo_url, users.photo_url),
      language_code = COALESCE(excluded.language_code, users.language_code),
      can_notify = MAX(users.can_notify, excluded.can_notify),
      last_seen_at = datetime('now')
    RETURNING id, telegram_id, username, first_name, last_name, photo_url, language_code, is_dev, can_notify, created_at, last_seen_at
  `);
  return stmt.get(
    telegramId,
    profile.username ?? null,
    profile.first_name || 'Viewer',
    profile.last_name ?? null,
    profile.photo_url ?? null,
    profile.language_code || 'km',
    profile.is_dev ? 1 : 0,
    canNotify,
  );
}

function parseAdminChatTarget(rawUrl, rawUsername) {
  const DEFAULT_HANDLE = 'EE_LinFaa';
  const inputUrl = String(rawUrl || '').trim();
  const inputUser = String(rawUsername || '').trim();

  let chatUrl = '';
  let handle = '';

  if (inputUrl) {
    if (inputUrl.startsWith('https://') || inputUrl.startsWith('http://')) {
      chatUrl = inputUrl;
    } else if (/^(?:www\.)?(?:t\.me|telegram\.me)\//i.test(inputUrl)) {
      chatUrl = `https://${inputUrl.replace(/^www\./i, '')}`;
    } else {
      handle = inputUrl.replace(/^@/, '').trim();
      if (handle) chatUrl = `https://t.me/${handle}`;
    }
  }

  if (chatUrl && !handle) {
    const m = chatUrl.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([^/?#]+)/i);
    if (m && m[1] && !m[1].startsWith('+')) {
      handle = m[1].replace(/^@/, '');
    }
  }

  if (!handle && inputUser) {
    if (inputUser.startsWith('https://') || inputUser.startsWith('http://')) {
      chatUrl = chatUrl || inputUser;
      const m = inputUser.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([^/?#]+)/i);
      if (m && m[1]) handle = m[1].replace(/^@/, '');
    } else {
      handle = inputUser.replace(/^@/, '').trim();
    }
  }

  const finalHandle = handle || DEFAULT_HANDLE;
  const finalChatUrl = chatUrl || `https://t.me/${finalHandle}`;
  return { handle: finalHandle, chatUrl: finalChatUrl };
}

/**
 * Resolve public Admin profile for the intimate Profile header & direct chat CTA.
 */
export function getAdminPublicProfile(db, config) {
  let saved = {};
  try {
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('admin_profile');
    if (row?.value) {
      saved = JSON.parse(row.value) || {};
    }
  } catch {
    saved = {};
  }

  let tgAdminUser = null;
  if (Array.isArray(config?.adminTelegramIds) && config.adminTelegramIds.length > 0) {
    tgAdminUser = db
      .prepare(
        'SELECT first_name, last_name, username, photo_url FROM users WHERE telegram_id = ? LIMIT 1',
      )
      .get(String(config.adminTelegramIds[0]));
  }

  const notifyRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM users WHERE can_notify = 1 AND is_dev = 0')
    .get();
  const likesRow = db
    .prepare('SELECT COALESCE(SUM(likes_count), 0) AS total FROM episodes')
    .get();

  const { handle, chatUrl } = parseAdminChatTarget(
    saved.chat_url,
    saved.username || tgAdminUser?.username || '',
  );

  const baseFollowers = Math.max(
    100_000,
    Number(saved.followers_count) || 128_400,
  );
  const followingCount = Math.max(0, Number(saved.following_count) || 84);
  const likesBase = Math.max(0, Number(saved.likes_base) || 158_000);
  const discoverTabs = Array.isArray(saved.discover_tabs)
    ? saved.discover_tabs
        .map((t) => String(t || '').trim().slice(0, 30))
        .filter(Boolean)
        .slice(0, 15)
    : [];

  return {
    name: String(saved.name || 'ផួង ស្រីលីន').trim(),
    username: handle,
    photo_url: saved.photo_url || tgAdminUser?.photo_url || '/posters/admin-avatar.jpg',
    cover_url: saved.cover_url || '/posters/crimson-moon.svg',
    bio: String(saved.bio || 'ឆាតមកបងៗ 🌹🦋🍒').trim(),
    note: String(saved.note || 'ឆាតមកអូន 😘').trim(),
    badge_text: String(saved.badge_text || 'ស្គាល់គ្នា').trim(),
    chat_cta: String(saved.chat_cta || 'សួរស្ដីបងសម្លាញ់').trim(),
    following_count: followingCount,
    followers_count: baseFollowers + (notifyRow?.cnt || 0),
    likes_base: likesBase,
    likes_count: likesBase + (likesRow?.total || 0),
    chat_url: chatUrl,
    discover_tabs: discoverTabs,
    share_title: String(saved.share_title || '').trim(),
    share_description: String(saved.share_description || '').trim(),
    share_image_url: String(saved.share_image_url || '').trim(),
  };
}

export function saveAdminPublicProfile(db, input) {
  const existing = (() => {
    try {
      const row = db
        .prepare('SELECT value FROM app_settings WHERE key = ?')
        .get('admin_profile');
      return row?.value ? JSON.parse(row.value) : {};
    } catch {
      return {};
    }
  })();

  const hasChatUrlInput = typeof input.chat_url === 'string';
  const hasUsernameInput = typeof input.username === 'string';
  const rawChatUrl = hasChatUrlInput
    ? input.chat_url.trim().slice(0, 300)
    : existing.chat_url || '';
  const rawUsername = hasUsernameInput
    ? input.username.trim().slice(0, 100)
    : existing.username || '';

  const parsed =
    rawChatUrl || rawUsername
      ? parseAdminChatTarget(rawChatUrl, rawUsername)
      : { handle: '', chatUrl: '' };

  const next = {
    name:
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 60)
        : existing.name || '',
    username: parsed.handle,
    chat_url: rawChatUrl ? parsed.chatUrl : hasChatUrlInput ? '' : existing.chat_url || '',
    photo_url:
      typeof input.photo_url === 'string'
        ? input.photo_url.trim().slice(0, 200_000)
        : existing.photo_url || '',
    cover_url:
      typeof input.cover_url === 'string'
        ? input.cover_url.trim().slice(0, 200_000)
        : existing.cover_url || '',
    bio:
      typeof input.bio === 'string'
        ? input.bio.trim().slice(0, 140)
        : existing.bio || '',
    note:
      typeof input.note === 'string'
        ? input.note.trim().slice(0, 40)
        : existing.note || '',
    badge_text:
      typeof input.badge_text === 'string'
        ? input.badge_text.trim().slice(0, 40)
        : existing.badge_text || '',
    chat_cta:
      typeof input.chat_cta === 'string'
        ? input.chat_cta.trim().slice(0, 40)
        : existing.chat_cta || '',
    following_count: Number.isFinite(Number(input.following_count))
      ? Math.max(0, Math.floor(Number(input.following_count)))
      : existing.following_count ?? 84,
    followers_count: Number.isFinite(Number(input.followers_count))
      ? Math.max(100_000, Math.floor(Number(input.followers_count)))
      : existing.followers_count || 128_400,
    likes_base: Number.isFinite(Number(input.likes_base))
      ? Math.max(0, Math.floor(Number(input.likes_base)))
      : existing.likes_base || 158_000,
    share_title:
      typeof input.share_title === 'string'
        ? input.share_title.trim().slice(0, 180)
        : existing.share_title || '',
    share_description:
      typeof input.share_description === 'string'
        ? input.share_description.trim().slice(0, 300)
        : existing.share_description || '',
    share_image_url:
      typeof input.share_image_url === 'string'
        ? input.share_image_url.trim().slice(0, 200_000)
        : existing.share_image_url || '',
    discover_tabs: Array.isArray(input.discover_tabs)
      ? Array.from(
          new Set(
            input.discover_tabs
              .map((t) => String(t || '').trim().slice(0, 30))
              .filter(Boolean),
          ),
        ).slice(0, 15)
      : Array.isArray(existing.discover_tabs)
        ? existing.discover_tabs
        : [],
  };

  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES ('admin_profile', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(JSON.stringify(next));
}
