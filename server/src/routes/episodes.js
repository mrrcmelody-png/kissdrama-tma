import express from 'express';
import { parsePhotoUrls } from '../db.js';
import { syncCatalogToR2 } from '../storage/catalogSync.js';
import {
  createR2PresignedPutUrl,
  sanitizeUploadParams,
} from '../storage/r2.js';

export function createEpisodesRouter(
  db,
  requireAuth,
  store = null,
  config = null,
) {
  const router = express.Router();

  function triggerR2Sync() {
    if (!config?.r2?.enabled || config?.r2?.skipNetworkSync) return;
    syncCatalogToR2(db, config.r2, config.authSecret).catch((err) => {
      console.error('[r2-sync] comment backup failed:', err.message);
    });
  }

  function isAdminUser(user) {
    if (!user) return false;
    return (
      Array.isArray(config?.adminTelegramIds) &&
      config.adminTelegramIds.includes(String(user.telegram_id))
    );
  }

  /**
   * GET /api/episodes/feed?dramaId=&episodeNumber=
   * Returns ordered vertical shots feed (cached base query + per-user flags).
   */
  router.get('/feed', (req, res) => {
    const dramaId = req.query.dramaId ? Number(req.query.dramaId) : null;
    const validDramaId = dramaId && Number.isInteger(dramaId) ? dramaId : null;
    const cacheKey = `feed:${validDramaId || 'all'}`;

    const loadFeedRows = () => {
      const baseQuery = `
        SELECT
          e.*,
          d.slug AS drama_slug,
          d.title_en AS drama_title_en,
          d.title_km AS drama_title_km,
          d.genre AS drama_genre,
          d.poster_url AS drama_poster_url,
          d.total_episodes AS drama_total_episodes
        FROM episodes e
        INNER JOIN dramas d ON d.id = e.drama_id
      `;

      if (validDramaId) {
        const targetRows = db
          .prepare(`${baseQuery} WHERE e.drama_id = ? ORDER BY e.episode_number ASC`)
          .all(validDramaId);
        const otherRows = db
          .prepare(
            `${baseQuery} WHERE e.drama_id != ? AND e.episode_number = 1 ORDER BY d.is_hot DESC, e.views_count DESC`,
          )
          .all(validDramaId);
        return [...targetRows, ...otherRows];
      }

      return db
        .prepare(
          `${baseQuery} ORDER BY CASE WHEN e.episode_number = 1 THEN 0 ELSE 1 END, d.is_featured DESC, d.is_hot DESC, e.drama_id ASC, e.episode_number ASC`,
        )
        .all();
    };

    const rows = store
      ? store.getCached(cacheKey, loadFeedRows)
      : loadFeedRows();

    const likedSet = new Set();
    const favoriteSet = new Set();
    const watchedSet = new Set();
    if (req.user) {
      for (const row of db
        .prepare('SELECT episode_id FROM episode_likes WHERE user_id = ?')
        .all(req.user.id)) {
        likedSet.add(row.episode_id);
      }
      for (const row of db
        .prepare('SELECT drama_id FROM user_favorites WHERE user_id = ?')
        .all(req.user.id)) {
        favoriteSet.add(row.drama_id);
      }
      for (const row of db
        .prepare('SELECT episode_id FROM user_watched_episodes WHERE user_id = ?')
        .all(req.user.id)) {
        watchedSet.add(row.episode_id);
      }
      for (const row of db
        .prepare('SELECT episode_id FROM watch_history WHERE user_id = ?')
        .all(req.user.id)) {
        watchedSet.add(row.episode_id);
      }
    }

    const mappedFeed = rows.map((row) => {
      const photoUrls = parsePhotoUrls(row.photo_urls);
      const pending = store ? store.getPendingEpisodeViews(row.id) : 0;
      return {
        ...row,
        photo_urls: photoUrls,
        stream_type: photoUrls.length > 0 ? 'photo' : row.stream_type,
        show_on_profile:
          row.show_on_profile === undefined ? true : Boolean(row.show_on_profile),
        show_on_discover:
          row.show_on_discover === undefined ? true : Boolean(row.show_on_discover),
        show_ep_label:
          row.show_ep_label === undefined ? true : Boolean(row.show_ep_label),
        show_floating_ad: Boolean(row.show_floating_ad),
        is_pinned: Boolean(row.is_pinned),
        discover_tab: row.discover_tab || '',
        search_tag: row.search_tag || '',
        author_name: row.author_name || '',
        author_photo_url: row.author_photo_url || '',
        source_domain: row.source_domain || '',
        audio_url: row.audio_url || '',
        real_views_count: (row.real_views_count ?? 0) + pending,
        is_liked: likedSet.has(row.id),
        is_favorite_drama: favoriteSet.has(row.drama_id),
        is_watched: watchedSet.has(row.id),
      };
    });

    // Prioritize unwatched videos first for each user while preserving deep-linked drama order
    const feed = validDramaId
      ? [
          ...mappedFeed.filter((item) => item.drama_id === validDramaId),
          ...mappedFeed.filter(
            (item) => item.drama_id !== validDramaId && !item.is_watched,
          ),
          ...mappedFeed.filter(
            (item) => item.drama_id !== validDramaId && item.is_watched,
          ),
        ]
      : [
          ...mappedFeed.filter((item) => !item.is_watched),
          ...mappedFeed.filter((item) => item.is_watched),
        ];

    res.json({ feed });
  });

  /**
   * POST /api/episodes/:id/like
   * Toggles like on an episode and updates likes_count atomically.
   */
  router.post('/:id/like', requireAuth, (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }

    const ep = db
      .prepare('SELECT id, drama_id, likes_count FROM episodes WHERE id = ?')
      .get(episodeId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found' });
    }

    const existing = db
      .prepare('SELECT 1 FROM episode_likes WHERE user_id = ? AND episode_id = ?')
      .get(req.user.id, episodeId);

    let isLiked;
    db.exec('BEGIN');
    try {
      if (existing) {
        db.prepare('DELETE FROM episode_likes WHERE user_id = ? AND episode_id = ?').run(
          req.user.id,
          episodeId,
        );
        db.prepare(
          'UPDATE episodes SET likes_count = MAX(0, likes_count - 1) WHERE id = ?',
        ).run(episodeId);
        db.prepare(
          'UPDATE dramas SET likes_count = MAX(0, likes_count - 1) WHERE id = ?',
        ).run(ep.drama_id);
        isLiked = false;
      } else {
        db.prepare('INSERT INTO episode_likes (user_id, episode_id) VALUES (?, ?)').run(
          req.user.id,
          episodeId,
        );
        db.prepare('UPDATE episodes SET likes_count = likes_count + 1 WHERE id = ?').run(
          episodeId,
        );
        db.prepare('UPDATE dramas SET likes_count = likes_count + 1 WHERE id = ?').run(
          ep.drama_id,
        );
        isLiked = true;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db
      .prepare('SELECT likes_count FROM episodes WHERE id = ?')
      .get(episodeId);

    store?.markStateDirty();
    res.json({
      episode_id: episodeId,
      is_liked: isLiked,
      likes_count: updated.likes_count,
    });
  });

  /**
   * POST /api/episodes/:id/view
   * Buffers view increments in RAM and flushes in batches when store is present.
   */
  router.post('/:id/view', (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }

    const ep = db
      .prepare('SELECT id, drama_id, views_count FROM episodes WHERE id = ?')
      .get(episodeId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found' });
    }

    if (req.user) {
      db.prepare(`
        INSERT INTO user_watched_episodes (user_id, episode_id, watched_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(user_id, episode_id) DO UPDATE SET
          watched_at = datetime('now')
      `).run(req.user.id, episodeId);
      store?.markStateDirty();
    }

    if (store) {
      const pending = store.queueEpisodeView(episodeId, ep.drama_id);
      return res.json({
        episode_id: episodeId,
        views_count: ep.views_count + pending,
      });
    }

    db.prepare(
      'UPDATE episodes SET views_count = views_count + 1, real_views_count = real_views_count + 1 WHERE id = ?',
    ).run(episodeId);
    db.prepare('UPDATE dramas SET views_count = views_count + 1 WHERE id = ?').run(
      ep.drama_id,
    );

    const updated = db
      .prepare('SELECT views_count FROM episodes WHERE id = ?')
      .get(episodeId);

    res.json({ episode_id: episodeId, views_count: updated.views_count });
  });

  /**
   * GET /api/episodes/history/list
   */
  router.get('/history/list', requireAuth, (req, res) => {
    const rows = db
      .prepare(`
        SELECT
          wh.drama_id,
          wh.episode_id,
          wh.progress_sec,
          wh.updated_at,
          d.title_en AS drama_title_en,
          d.title_km AS drama_title_km,
          d.poster_url AS drama_poster_url,
          d.genre AS drama_genre,
          d.total_episodes AS drama_total_episodes,
          e.episode_number,
          e.title_en AS episode_title_en,
          e.title_km AS episode_title_km,
          e.duration_sec
        FROM watch_history wh
        INNER JOIN dramas d ON d.id = wh.drama_id
        INNER JOIN episodes e ON e.id = wh.episode_id
        WHERE wh.user_id = ?
        ORDER BY wh.updated_at DESC
        LIMIT 30
      `)
      .all(req.user.id);

    res.json({ history: rows });
  });

  /**
   * POST /api/episodes/history
   * Body: { drama_id, episode_id, progress_sec }
   */
  router.post('/history', requireAuth, (req, res) => {
    const dramaId = Number(req.body?.drama_id);
    const episodeId = Number(req.body?.episode_id);
    const progressSec = Math.max(0, Number(req.body?.progress_sec) || 0);

    if (!Number.isInteger(dramaId) || !Number.isInteger(episodeId)) {
      return res.status(400).json({ error: 'Valid drama_id and episode_id required' });
    }

    const ep = db
      .prepare('SELECT id, drama_id FROM episodes WHERE id = ? AND drama_id = ?')
      .get(episodeId, dramaId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found for drama' });
    }

    db.prepare(`
      INSERT INTO watch_history (user_id, drama_id, episode_id, progress_sec, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, drama_id) DO UPDATE SET
        episode_id = excluded.episode_id,
        progress_sec = excluded.progress_sec,
        updated_at = datetime('now')
    `).run(req.user.id, dramaId, episodeId, progressSec);

    db.prepare(`
      INSERT INTO user_watched_episodes (user_id, episode_id, watched_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id, episode_id) DO UPDATE SET
        watched_at = datetime('now')
    `).run(req.user.id, episodeId);

    store?.markStateDirty();
    res.json({ ok: true, drama_id: dramaId, episode_id: episodeId, progress_sec: progressSec });
  });

  /**
   * POST /api/episodes/:id/comment-upload-url
   * Returns a presigned R2 PUT URL for user comment image/voice attachments.
   */
  router.post('/:id/comment-upload-url', requireAuth, (req, res) => {
    if (!config?.r2?.enabled) {
      return res.status(503).json({
        error: 'Cloudflare R2 storage is required for comment media uploads.',
      });
    }
    const sanitized = sanitizeUploadParams({
      filename: req.body?.filename,
      contentType: req.body?.contentType,
      folder: 'comments',
    });
    if (!sanitized.ok) {
      return res.status(400).json({ error: sanitized.error });
    }
    const signed = createR2PresignedPutUrl({
      accountId: config.r2.accountId,
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
      bucket: config.r2.bucket,
      publicUrl: config.r2.publicUrl,
      key: sanitized.key,
    });
    return res.json({ ...signed, contentType: sanitized.contentType });
  });

  /**
   * GET /api/episodes/:id/comments?sort=top|newest
   * Returns top-level comments with nested replies for an episode.
   */
  router.get('/:id/comments', (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }

    const orderBy =
      req.query.sort === 'newest' ? 'id DESC' : 'likes_count DESC, id DESC';

    const rows = db
      .prepare(`
        SELECT id, episode_id, user_id, author_name, author_username, author_photo_url,
               parent_id, body, media_url, media_type, audio_duration_sec, likes_count, created_at
        FROM episode_comments
        WHERE episode_id = ?
        ORDER BY ${orderBy}
        LIMIT 200
      `)
      .all(episodeId);

    const likedSet = new Set();
    if (req.user) {
      for (const l of db
        .prepare(`
          SELECT cl.comment_id FROM comment_likes cl
          INNER JOIN episode_comments c ON c.id = cl.comment_id
          WHERE cl.user_id = ? AND c.episode_id = ?
        `)
        .all(req.user.id, episodeId)) {
        likedSet.add(l.comment_id);
      }
    }

    const adminUser = isAdminUser(req.user);
    const byId = new Map();
    const topLevel = [];

    for (const row of rows) {
      const formatted = {
        id: row.id,
        episode_id: row.episode_id,
        author_name: row.author_name,
        author_username: row.author_username,
        author_photo_url: row.author_photo_url,
        parent_id: row.parent_id,
        body: row.body,
        media_url: row.media_url,
        media_type: row.media_type,
        audio_duration_sec: row.audio_duration_sec,
        likes_count: row.likes_count,
        created_at: row.created_at,
        is_liked: likedSet.has(row.id),
        can_delete: Boolean(
          req.user && (row.user_id === req.user.id || adminUser),
        ),
        replies: [],
      };
      byId.set(row.id, formatted);
    }

    for (const item of byId.values()) {
      if (item.parent_id && byId.has(item.parent_id)) {
        byId.get(item.parent_id).replies.push(item);
      } else if (!item.parent_id) {
        topLevel.push(item);
      }
    }

    // Order replies chronologically inside each parent
    for (const c of topLevel) {
      c.replies.sort((a, b) => a.id - b.id);
    }

    res.json({
      comments: topLevel,
      totalCount: rows.length,
      r2Enabled: Boolean(config?.r2?.enabled),
    });
  });

  /**
   * POST /api/episodes/:id/comments
   * Body: { body?, parent_id?, media_url?, media_type?, audio_duration_sec? }
   */
  router.post('/:id/comments', requireAuth, (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }

    const ep = db.prepare('SELECT id FROM episodes WHERE id = ?').get(episodeId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found' });
    }

    const body = String(req.body?.body || '').trim();
    const mediaUrl = req.body?.media_url ? String(req.body.media_url).trim() : null;
    const rawMediaType = req.body?.media_type ? String(req.body.media_type) : null;
    if (rawMediaType === 'image') {
      return res.status(400).json({ error: 'Image comments are disabled' });
    }
    const mediaType = rawMediaType === 'voice' ? 'voice' : null;
    const audioDurationSec = req.body?.audio_duration_sec
      ? Math.max(1, Math.min(120, Math.round(Number(req.body.audio_duration_sec))))
      : null;

    if (mediaUrl && !mediaUrl.startsWith('https://') && !mediaUrl.startsWith('http://')) {
      return res.status(400).json({ error: 'Invalid media_url' });
    }
    if (mediaUrl && !mediaType) {
      return res.status(400).json({ error: 'Only voice comments are supported for media' });
    }
    if ((!body && !mediaUrl) || body.length > 500) {
      return res
        .status(400)
        .json({ error: 'Comment text (1-500 chars) or media attachment required' });
    }

    let parentId = req.body?.parent_id ? Number(req.body.parent_id) : null;
    if (parentId !== null) {
      if (!Number.isInteger(parentId) || parentId <= 0) {
        return res.status(400).json({ error: 'Invalid parent_id' });
      }
      const parent = db
        .prepare('SELECT id, parent_id FROM episode_comments WHERE id = ? AND episode_id = ?')
        .get(parentId, episodeId);
      if (!parent) {
        return res.status(404).json({ error: 'Parent comment not found' });
      }
      // Keep replies one level deep like TikTok
      if (parent.parent_id) {
        parentId = parent.parent_id;
      }
    }

    const authorName = [req.user.first_name, req.user.last_name]
      .filter(Boolean)
      .join(' ')
      .trim() || req.user.username || 'Viewer';

    db.exec('BEGIN');
    let insertedId;
    try {
      const info = db
        .prepare(`
          INSERT INTO episode_comments (
            episode_id, user_id, author_name, author_username, author_photo_url,
            parent_id, body, media_url, media_type, audio_duration_sec
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          episodeId,
          req.user.id,
          authorName,
          req.user.username || null,
          req.user.photo_url || null,
          parentId,
          body,
          mediaUrl,
          mediaType,
          audioDurationSec,
        );
      insertedId = Number(info.lastInsertRowid);

      db.prepare(
        'UPDATE episodes SET comments_count = (SELECT COUNT(*) FROM episode_comments WHERE episode_id = ?) WHERE id = ?',
      ).run(episodeId, episodeId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    store?.invalidateCatalog();
    triggerR2Sync();

    const row = db
      .prepare('SELECT * FROM episode_comments WHERE id = ?')
      .get(insertedId);
    const totalCount = db
      .prepare('SELECT comments_count FROM episodes WHERE id = ?')
      .get(episodeId).comments_count;

    res.status(201).json({
      comment: {
        id: row.id,
        episode_id: row.episode_id,
        author_name: row.author_name,
        author_username: row.author_username,
        author_photo_url: row.author_photo_url,
        parent_id: row.parent_id,
        body: row.body,
        media_url: row.media_url,
        media_type: row.media_type,
        audio_duration_sec: row.audio_duration_sec,
        likes_count: row.likes_count,
        created_at: row.created_at,
        is_liked: false,
        can_delete: true,
        replies: [],
      },
      totalCount,
    });
  });

  /**
   * POST /api/episodes/comments/:commentId/like
   */
  router.post('/comments/:commentId/like', requireAuth, (req, res) => {
    const commentId = Number(req.params.commentId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return res.status(400).json({ error: 'Invalid comment id' });
    }

    const comment = db
      .prepare('SELECT id FROM episode_comments WHERE id = ?')
      .get(commentId);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    const existing = db
      .prepare('SELECT 1 FROM comment_likes WHERE user_id = ? AND comment_id = ?')
      .get(req.user.id, commentId);

    let isLiked;
    db.exec('BEGIN');
    try {
      if (existing) {
        db.prepare('DELETE FROM comment_likes WHERE user_id = ? AND comment_id = ?').run(
          req.user.id,
          commentId,
        );
        db.prepare(
          'UPDATE episode_comments SET likes_count = MAX(0, likes_count - 1) WHERE id = ?',
        ).run(commentId);
        isLiked = false;
      } else {
        db.prepare('INSERT INTO comment_likes (user_id, comment_id) VALUES (?, ?)').run(
          req.user.id,
          commentId,
        );
        db.prepare(
          'UPDATE episode_comments SET likes_count = likes_count + 1 WHERE id = ?',
        ).run(commentId);
        isLiked = true;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db
      .prepare('SELECT likes_count FROM episode_comments WHERE id = ?')
      .get(commentId);

    store?.markStateDirty();
    res.json({
      comment_id: commentId,
      is_liked: isLiked,
      likes_count: updated.likes_count,
    });
  });

  /**
   * DELETE /api/episodes/comments/:commentId
   */
  router.delete('/comments/:commentId', requireAuth, (req, res) => {
    const commentId = Number(req.params.commentId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return res.status(400).json({ error: 'Invalid comment id' });
    }

    const comment = db
      .prepare('SELECT id, episode_id, user_id FROM episode_comments WHERE id = ?')
      .get(commentId);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    if (comment.user_id !== req.user.id && !isAdminUser(req.user)) {
      return res.status(403).json({ error: 'Cannot delete another user comment' });
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM episode_comments WHERE id = ?').run(commentId);
      db.prepare(
        'UPDATE episodes SET comments_count = (SELECT COUNT(*) FROM episode_comments WHERE episode_id = ?) WHERE id = ?',
      ).run(comment.episode_id, comment.episode_id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const totalCount = db
      .prepare('SELECT comments_count FROM episodes WHERE id = ?')
      .get(comment.episode_id).comments_count;

    store?.invalidateCatalog();
    triggerR2Sync();

    res.json({
      ok: true,
      deleted_id: commentId,
      episode_id: comment.episode_id,
      totalCount,
    });
  });

  return router;
}
