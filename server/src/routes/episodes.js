import express from 'express';

export function createEpisodesRouter(db, requireAuth, store = null) {
  const router = express.Router();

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
    }

    const feed = rows.map((row) => ({
      ...row,
      is_liked: likedSet.has(row.id),
      is_favorite_drama: favoriteSet.has(row.drama_id),
    }));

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

    if (store) {
      const pending = store.queueEpisodeView(episodeId, ep.drama_id);
      return res.json({
        episode_id: episodeId,
        views_count: ep.views_count + pending,
      });
    }

    db.prepare('UPDATE episodes SET views_count = views_count + 1 WHERE id = ?').run(
      episodeId,
    );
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

    res.json({ ok: true, drama_id: dramaId, episode_id: episodeId, progress_sec: progressSec });
  });

  return router;
}
