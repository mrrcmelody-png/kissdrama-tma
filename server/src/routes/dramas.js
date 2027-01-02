import express from 'express';
import { parsePhotoUrls } from '../db.js';

function parseTags(raw) {
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

function formatDramaRow(row, favoriteSet) {
  return {
    id: row.id,
    slug: row.slug,
    title_en: row.title_en,
    title_km: row.title_km,
    synopsis_en: row.synopsis_en,
    synopsis_km: row.synopsis_km,
    genre: row.genre,
    tags: parseTags(row.tags),
    poster_url: row.poster_url,
    backdrop_url: row.backdrop_url,
    total_episodes: row.total_episodes,
    views_count: row.views_count,
    likes_count: row.likes_count,
    is_featured: Boolean(row.is_featured),
    is_hot: Boolean(row.is_hot),
    show_episodes:
      row.show_episodes === undefined ? true : Boolean(row.show_episodes),
    release_year: row.release_year,
    is_favorite: favoriteSet ? favoriteSet.has(row.id) : false,
  };
}

export function createDramasRouter(db, requireAuth, store = null) {
  const router = express.Router();

  /**
   * GET /api/dramas?genre=&q=&featured=&hot=
   */
  router.get('/', (req, res) => {
    const genre = (req.query.genre || '').toString().trim();
    const query = (req.query.q || '').toString().trim().toLowerCase();
    const featured = req.query.featured === '1' || req.query.featured === 'true';
    const hot = req.query.hot === '1' || req.query.hot === 'true';

    const cacheKey = `dramas:${genre.toLowerCase()}:${query}:${featured ? 1 : 0}:${hot ? 1 : 0}`;
    const loadCatalog = () => {
      const where = [];
      const params = [];

      if (genre && genre.toLowerCase() !== 'all') {
        where.push('LOWER(genre) = LOWER(?)');
        params.push(genre);
      }
      if (featured) {
        where.push('is_featured = 1');
      }
      if (hot) {
        where.push('is_hot = 1');
      }
      if (query) {
        where.push(
          '(LOWER(title_en) LIKE ? OR LOWER(title_km) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(genre) LIKE ?)',
        );
        const pattern = `%${query}%`;
        params.push(pattern, pattern, pattern, pattern);
      }

      const sql = `
        SELECT * FROM dramas
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY is_featured DESC, is_hot DESC, views_count DESC, id ASC
      `;

      const rows = db.prepare(sql).all(...params);
      const genres = db
        .prepare('SELECT DISTINCT genre FROM dramas ORDER BY genre ASC')
        .all()
        .map((g) => g.genre);
      return { rows, genres };
    };

    const { rows, genres } = store
      ? store.getCached(cacheKey, loadCatalog)
      : loadCatalog();

    const favoriteSet = new Set();
    if (req.user) {
      const favRows = db
        .prepare('SELECT drama_id FROM user_favorites WHERE user_id = ?')
        .all(req.user.id);
      for (const f of favRows) favoriteSet.add(f.drama_id);
    }

    const dramas = rows.map((r) => formatDramaRow(r, favoriteSet));
    res.json({ dramas, genres });
  });

  /**
   * GET /api/dramas/favorites
   */
  router.get('/favorites/list', requireAuth, (req, res) => {
    const rows = db
      .prepare(`
        SELECT d.* FROM dramas d
        INNER JOIN user_favorites uf ON uf.drama_id = d.id
        WHERE uf.user_id = ?
        ORDER BY uf.created_at DESC
      `)
      .all(req.user.id);

    const favoriteSet = new Set(rows.map((r) => r.id));
    res.json({ dramas: rows.map((r) => formatDramaRow(r, favoriteSet)) });
  });

  /**
   * GET /api/dramas/:id
   * Returns drama details + ordered episodes list + user's liked/watched status.
   */
  router.get('/:id', (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }

    const drama = db.prepare('SELECT * FROM dramas WHERE id = ?').get(dramaId);
    if (!drama) {
      return res.status(404).json({ error: 'Drama not found' });
    }

    const episodes = db
      .prepare('SELECT * FROM episodes WHERE drama_id = ? ORDER BY episode_number ASC')
      .all(dramaId);

    const favoriteSet = new Set();
    const likedEpisodeIds = new Set();
    let lastWatched = null;

    if (req.user) {
      const fav = db
        .prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND drama_id = ?')
        .get(req.user.id, dramaId);
      if (fav) favoriteSet.add(dramaId);

      const likedRows = db
        .prepare(`
          SELECT el.episode_id FROM episode_likes el
          INNER JOIN episodes e ON e.id = el.episode_id
          WHERE el.user_id = ? AND e.drama_id = ?
        `)
        .all(req.user.id, dramaId);
      for (const l of likedRows) likedEpisodeIds.add(l.episode_id);

      lastWatched =
        db
          .prepare(
            'SELECT episode_id, progress_sec, updated_at FROM watch_history WHERE user_id = ? AND drama_id = ?',
          )
          .get(req.user.id, dramaId) || null;
    }

    res.json({
      drama: formatDramaRow(drama, favoriteSet),
      episodes: episodes.map((ep) => {
        const photoUrls = parsePhotoUrls(ep.photo_urls);
        return {
          ...ep,
          photo_urls: photoUrls,
          stream_type: photoUrls.length > 0 ? 'photo' : ep.stream_type,
          show_on_profile:
            ep.show_on_profile === undefined ? true : Boolean(ep.show_on_profile),
          show_on_discover:
            ep.show_on_discover === undefined ? true : Boolean(ep.show_on_discover),
          show_ep_label:
            ep.show_ep_label === undefined ? true : Boolean(ep.show_ep_label),
          show_floating_ad: Boolean(ep.show_floating_ad),
          is_pinned: Boolean(ep.is_pinned),
          discover_tab: ep.discover_tab || '',
          search_tag: ep.search_tag || '',
          author_name: ep.author_name || '',
          author_photo_url: ep.author_photo_url || '',
          source_domain: ep.source_domain || '',
          audio_url: ep.audio_url || '',
          real_views_count: ep.real_views_count ?? 0,
          is_liked: likedEpisodeIds.has(ep.id),
        };
      }),
      lastWatched,
    });
  });

  /**
   * POST /api/dramas/:id/favorite
   * Toggles favorite state for authenticated user.
   */
  router.post('/:id/favorite', requireAuth, (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }

    const drama = db.prepare('SELECT id FROM dramas WHERE id = ?').get(dramaId);
    if (!drama) {
      return res.status(404).json({ error: 'Drama not found' });
    }

    const exists = db
      .prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND drama_id = ?')
      .get(req.user.id, dramaId);

    if (exists) {
      db.prepare('DELETE FROM user_favorites WHERE user_id = ? AND drama_id = ?').run(
        req.user.id,
        dramaId,
      );
      store?.markStateDirty();
      return res.json({ drama_id: dramaId, is_favorite: false });
    }

    db.prepare('INSERT INTO user_favorites (user_id, drama_id) VALUES (?, ?)').run(
      req.user.id,
      dramaId,
    );
    store?.markStateDirty();
    return res.json({ drama_id: dramaId, is_favorite: true });
  });

  return router;
}
