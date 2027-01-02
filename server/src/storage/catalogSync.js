import crypto from 'node:crypto';
import { getR2JsonObject, putR2JsonObject } from './r2.js';

export const CATALOG_SNAPSHOT_KEY = '_system/catalog-snapshot.json';

function deriveStateCrypto(authSecret) {
  const aesKey = crypto
    .createHash('sha256')
    .update(`kissdrama-r2-state:${authSecret}`)
    .digest();
  const keyTag = crypto
    .createHmac('sha256', authSecret)
    .update('r2-state-object-key')
    .digest('hex')
    .slice(0, 24);
  return {
    aesKey,
    objectKey: `_system/state-${keyTag}.enc`,
  };
}

export function encryptStatePayload(payload, authSecret) {
  const { aesKey } = deriveStateCrypto(authSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: ciphertext.toString('base64'),
  };
}

export function decryptStatePayload(envelope, authSecret) {
  if (!envelope || envelope.alg !== 'aes-256-gcm') return null;
  const { aesKey } = deriveStateCrypto(authSecret);
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.data, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return JSON.parse(plaintext.toString('utf8'));
}

/**
 * Export dramas, episodes, comments, and (optionally) users & user activity.
 */
export function exportCatalogSnapshot(db, { includeUsers = true } = {}) {
  const dramas = db.prepare('SELECT * FROM dramas ORDER BY id ASC').all();
  const episodes = db.prepare('SELECT * FROM episodes ORDER BY id ASC').all();
  const comments = db
    .prepare(
      `SELECT id, episode_id, user_id, author_name, author_username, author_photo_url,
              parent_id, body, media_url, media_type, audio_duration_sec, likes_count, created_at
       FROM episode_comments ORDER BY id ASC`,
    )
    .all();

  if (!includeUsers) {
    return {
      version: 2,
      updatedAt: new Date().toISOString(),
      dramas,
      episodes,
      comments: comments.map(({ user_id: _omit, ...rest }) => rest),
    };
  }

  const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  const userFavorites = db
    .prepare('SELECT * FROM user_favorites ORDER BY created_at ASC')
    .all();
  const episodeLikes = db
    .prepare('SELECT * FROM episode_likes ORDER BY created_at ASC')
    .all();
  const commentLikes = db
    .prepare('SELECT * FROM comment_likes ORDER BY created_at ASC')
    .all();
  const watchHistory = db
    .prepare('SELECT * FROM watch_history ORDER BY updated_at ASC')
    .all();
  const userWatchedEpisodes = db
    .prepare('SELECT * FROM user_watched_episodes ORDER BY watched_at ASC')
    .all();
  const appSettings = db
    .prepare('SELECT key, value FROM app_settings ORDER BY key ASC')
    .all();

  return {
    version: 3,
    catalogInitialized: true,
    updatedAt: new Date().toISOString(),
    dramas,
    episodes,
    comments,
    users,
    userFavorites,
    episodeLikes,
    commentLikes,
    watchHistory,
    userWatchedEpisodes,
    appSettings,
  };
}

/**
 * Restore dramas, episodes, comments, and user state into SQLite inside one transaction.
 */
export function importCatalogSnapshot(db, snapshot) {
  const isValidSnapshot =
    snapshot &&
    Array.isArray(snapshot.dramas) &&
    (snapshot.dramas.length > 0 ||
      Boolean(snapshot.catalogInitialized) ||
      Number(snapshot.version) >= 2 ||
      (Array.isArray(snapshot.users) && snapshot.users.length > 0) ||
      (Array.isArray(snapshot.appSettings) && snapshot.appSettings.length > 0));

  if (!isValidSnapshot) {
    return {
      restored: false,
      dramaCount: 0,
      episodeCount: 0,
      commentCount: 0,
      userCount: 0,
    };
  }

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (
      id, telegram_id, username, first_name, last_name,
      photo_url, language_code, is_dev, can_notify, created_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDrama = db.prepare(`
    INSERT OR IGNORE INTO dramas (
      id, slug, title_en, title_km, synopsis_en, synopsis_km,
      genre, tags, poster_url, backdrop_url, total_episodes,
      views_count, likes_count, is_featured, is_hot, show_episodes, release_year, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEpisode = db.prepare(`
    INSERT OR IGNORE INTO episodes (
      id, drama_id, episode_number, title_en, title_km,
      caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_on_discover, show_ep_label, show_floating_ad, is_pinned, discover_tab, search_tag, author_name, author_photo_url, source_domain, audio_url,
      thumbnail_url, duration_sec, likes_count, views_count, real_views_count, comments_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertComment = db.prepare(`
    INSERT OR IGNORE INTO episode_comments (
      id, episode_id, user_id, author_name, author_username, author_photo_url,
      parent_id, body, media_url, media_type, audio_duration_sec, likes_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFav = db.prepare(
    'INSERT OR IGNORE INTO user_favorites (user_id, drama_id, created_at) VALUES (?, ?, ?)',
  );
  const insertEpLike = db.prepare(
    'INSERT OR IGNORE INTO episode_likes (user_id, episode_id, created_at) VALUES (?, ?, ?)',
  );
  const insertCommentLike = db.prepare(
    'INSERT OR IGNORE INTO comment_likes (user_id, comment_id, created_at) VALUES (?, ?, ?)',
  );
  const insertHistory = db.prepare(`
    INSERT OR IGNORE INTO watch_history (user_id, drama_id, episode_id, progress_sec, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertWatchedEpisode = db.prepare(`
    INSERT OR IGNORE INTO user_watched_episodes (user_id, episode_id, watched_at)
    VALUES (?, ?, ?)
  `);
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)
  `);

  const users = Array.isArray(snapshot.users) ? snapshot.users : [];
  const episodes = Array.isArray(snapshot.episodes) ? snapshot.episodes : [];
  const comments = Array.isArray(snapshot.comments) ? snapshot.comments : [];
  const userFavorites = Array.isArray(snapshot.userFavorites)
    ? snapshot.userFavorites
    : [];
  const episodeLikes = Array.isArray(snapshot.episodeLikes)
    ? snapshot.episodeLikes
    : [];
  const commentLikes = Array.isArray(snapshot.commentLikes)
    ? snapshot.commentLikes
    : [];
  const watchHistory = Array.isArray(snapshot.watchHistory)
    ? snapshot.watchHistory
    : [];
  const userWatchedEpisodes = Array.isArray(snapshot.userWatchedEpisodes)
    ? snapshot.userWatchedEpisodes
    : [];
  const appSettings = Array.isArray(snapshot.appSettings)
    ? snapshot.appSettings
    : [];

  db.exec('BEGIN');
  try {
    for (const u of users) {
      insertUser.run(
        u.id,
        String(u.telegram_id),
        u.username ?? null,
        u.first_name || 'Viewer',
        u.last_name ?? null,
        u.photo_url ?? null,
        u.language_code || 'km',
        u.is_dev ? 1 : 0,
        u.can_notify ? 1 : 0,
        u.created_at || new Date().toISOString(),
        u.last_seen_at || new Date().toISOString(),
      );
    }

    for (const d of snapshot.dramas) {
      insertDrama.run(
        d.id,
        d.slug,
        d.title_en,
        d.title_km,
        d.synopsis_en,
        d.synopsis_km,
        d.genre,
        typeof d.tags === 'string' ? d.tags : JSON.stringify(d.tags || []),
        d.poster_url,
        d.backdrop_url || d.poster_url,
        d.total_episodes ?? 0,
        d.views_count ?? 0,
        d.likes_count ?? 0,
        d.is_featured ? 1 : 0,
        d.is_hot ? 1 : 0,
        d.show_episodes === 0 || d.show_episodes === false ? 0 : 1,
        d.release_year || 2026,
        d.created_at || new Date().toISOString(),
      );
    }

    for (const ep of episodes) {
      insertEpisode.run(
        ep.id,
        ep.drama_id,
        ep.episode_number,
        ep.title_en,
        ep.title_km,
        ep.caption_en || '',
        ep.caption_km || '',
        ep.video_url,
        ep.stream_type === 'hls' ? 'hls' : 'mp4',
        typeof ep.photo_urls === 'string'
          ? ep.photo_urls
          : JSON.stringify(ep.photo_urls || []),
        ep.show_on_profile === 0 || ep.show_on_profile === false ? 0 : 1,
        ep.show_on_discover === 0 || ep.show_on_discover === false ? 0 : 1,
        ep.show_ep_label === 0 || ep.show_ep_label === false ? 0 : 1,
        ep.show_floating_ad ? 1 : 0,
        ep.is_pinned ? 1 : 0,
        ep.discover_tab || '',
        ep.search_tag || '',
        ep.author_name || '',
        ep.author_photo_url || '',
        ep.source_domain || '',
        ep.audio_url || '',
        ep.thumbnail_url || '',
        ep.duration_sec || 60,
        ep.likes_count ?? 0,
        ep.views_count ?? 0,
        ep.real_views_count ?? 0,
        ep.comments_count ?? 0,
        ep.created_at || new Date().toISOString(),
      );
    }

    for (const c of comments) {
      insertComment.run(
        c.id,
        c.episode_id,
        c.user_id ?? null,
        c.author_name || 'Viewer',
        c.author_username ?? null,
        c.author_photo_url ?? null,
        c.parent_id ?? null,
        c.body || '',
        c.media_url ?? null,
        c.media_type ?? null,
        c.audio_duration_sec ?? null,
        c.likes_count ?? 0,
        c.created_at || new Date().toISOString(),
      );
    }

    for (const f of userFavorites) {
      insertFav.run(f.user_id, f.drama_id, f.created_at || new Date().toISOString());
    }
    for (const l of episodeLikes) {
      insertEpLike.run(
        l.user_id,
        l.episode_id,
        l.created_at || new Date().toISOString(),
      );
    }
    for (const cl of commentLikes) {
      insertCommentLike.run(
        cl.user_id,
        cl.comment_id,
        cl.created_at || new Date().toISOString(),
      );
    }
    for (const h of watchHistory) {
      insertHistory.run(
        h.user_id,
        h.drama_id,
        h.episode_id,
        h.progress_sec ?? 0,
        h.updated_at || new Date().toISOString(),
      );
      insertWatchedEpisode.run(
        h.user_id,
        h.episode_id,
        h.updated_at || new Date().toISOString(),
      );
    }
    for (const w of userWatchedEpisodes) {
      insertWatchedEpisode.run(
        w.user_id,
        w.episode_id,
        w.watched_at || new Date().toISOString(),
      );
    }

    for (const s of appSettings) {
      if (s?.key && typeof s.value === 'string') {
        insertSetting.run(s.key, s.value);
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_initialized', '1')",
    ).run();

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    restored: true,
    dramaCount: snapshot.dramas.length,
    episodeCount: episodes.length,
    commentCount: comments.length,
    userCount: users.length,
  };
}

export async function syncCatalogToR2(db, r2Config, authSecret = '') {
  if (!r2Config?.enabled) return false;

  if (authSecret) {
    const { objectKey } = deriveStateCrypto(authSecret);
    const fullSnapshot = exportCatalogSnapshot(db, { includeUsers: true });
    const encrypted = encryptStatePayload(fullSnapshot, authSecret);
    await putR2JsonObject(r2Config, objectKey, encrypted);
  } else {
    const publicSnapshot = exportCatalogSnapshot(db, { includeUsers: false });
    await putR2JsonObject(r2Config, CATALOG_SNAPSHOT_KEY, publicSnapshot);
  }
  return true;
}

export async function restoreCatalogFromR2(db, r2Config, authSecret = '') {
  if (!r2Config?.enabled) {
    return { restored: false, dramaCount: 0, episodeCount: 0, userCount: 0 };
  }

  if (authSecret) {
    const { objectKey } = deriveStateCrypto(authSecret);
    const encrypted = await getR2JsonObject(r2Config, objectKey);
    if (encrypted) {
      const decrypted = decryptStatePayload(encrypted, authSecret);
      return importCatalogSnapshot(db, decrypted);
    }
  }

  const legacySnapshot = await getR2JsonObject(r2Config, CATALOG_SNAPSHOT_KEY);
  return importCatalogSnapshot(db, legacySnapshot);
}
