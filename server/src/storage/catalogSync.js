import { getR2JsonObject, putR2JsonObject } from './r2.js';

export const CATALOG_SNAPSHOT_KEY = '_system/catalog-snapshot.json';

/**
 * Export all dramas, episodes, and public comments from SQLite into a portable JSON snapshot.
 */
export function exportCatalogSnapshot(db) {
  const dramas = db.prepare('SELECT * FROM dramas ORDER BY id ASC').all();
  const episodes = db.prepare('SELECT * FROM episodes ORDER BY id ASC').all();
  const comments = db
    .prepare(
      `SELECT id, episode_id, author_name, author_username, author_photo_url,
              parent_id, body, likes_count, created_at
       FROM episode_comments ORDER BY id ASC`,
    )
    .all();

  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    dramas,
    episodes,
    comments,
  };
}

/**
 * Restore dramas, episodes, and comments from a snapshot into an empty (or target) SQLite DB.
 */
export function importCatalogSnapshot(db, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.dramas) || snapshot.dramas.length === 0) {
    return { restored: false, dramaCount: 0, episodeCount: 0, commentCount: 0 };
  }

  const insertDrama = db.prepare(`
    INSERT OR IGNORE INTO dramas (
      id, slug, title_en, title_km, synopsis_en, synopsis_km,
      genre, tags, poster_url, backdrop_url, total_episodes,
      views_count, likes_count, is_featured, is_hot, release_year, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEpisode = db.prepare(`
    INSERT OR IGNORE INTO episodes (
      id, drama_id, episode_number, title_en, title_km,
      caption_en, caption_km, video_url, stream_type,
      thumbnail_url, duration_sec, likes_count, views_count, comments_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertComment = db.prepare(`
    INSERT OR IGNORE INTO episode_comments (
      id, episode_id, user_id, author_name, author_username, author_photo_url,
      parent_id, body, likes_count, created_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
  `);

  const episodes = Array.isArray(snapshot.episodes) ? snapshot.episodes : [];
  const comments = Array.isArray(snapshot.comments) ? snapshot.comments : [];

  db.exec('BEGIN');
  try {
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
        ep.thumbnail_url || '',
        ep.duration_sec || 60,
        ep.likes_count ?? 0,
        ep.views_count ?? 0,
        ep.comments_count ?? 0,
        ep.created_at || new Date().toISOString(),
      );
    }
    for (const c of comments) {
      insertComment.run(
        c.id,
        c.episode_id,
        c.author_name || 'Viewer',
        c.author_username ?? null,
        c.author_photo_url ?? null,
        c.parent_id ?? null,
        c.body,
        c.likes_count ?? 0,
        c.created_at || new Date().toISOString(),
      );
    }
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
  };
}

export async function syncCatalogToR2(db, r2Config) {
  if (!r2Config?.enabled) return false;
  const snapshot = exportCatalogSnapshot(db);
  await putR2JsonObject(r2Config, CATALOG_SNAPSHOT_KEY, snapshot);
  return true;
}

export async function restoreCatalogFromR2(db, r2Config) {
  if (!r2Config?.enabled) return { restored: false, dramaCount: 0 };
  const snapshot = await getR2JsonObject(r2Config, CATALOG_SNAPSHOT_KEY);
  return importCatalogSnapshot(db, snapshot);
}
