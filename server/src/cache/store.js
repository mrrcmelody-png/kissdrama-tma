/**
 * In-memory catalog/feed TTL cache + buffered view counter batcher.
 * Prevents SQLite write-lock contention during concurrent viewer spikes.
 */
export function createRuntimeStore(
  db,
  { catalogTtlMs = 30_000, flushIntervalMs = 10_000, maxCacheKeys = 100 } = {},
) {
  const cache = new Map();
  const pendingEpisodes = new Map(); // episodeId -> count
  const pendingDramas = new Map(); // dramaId -> count
  let flushTimer = null;

  function getCached(key, loader) {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.value;
    }

    const value = loader();
    if (cache.size >= maxCacheKeys) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, { value, expiresAt: now + catalogTtlMs });
    return value;
  }

  function invalidateCatalog() {
    cache.clear();
  }

  function queueEpisodeView(episodeId, dramaId) {
    pendingEpisodes.set(episodeId, (pendingEpisodes.get(episodeId) || 0) + 1);
    pendingDramas.set(dramaId, (pendingDramas.get(dramaId) || 0) + 1);
    return pendingEpisodes.get(episodeId);
  }

  function getPendingEpisodeViews(episodeId) {
    return pendingEpisodes.get(episodeId) || 0;
  }

  function flushViews() {
    if (pendingEpisodes.size === 0 && pendingDramas.size === 0) {
      return { episodesFlushed: 0, dramasFlushed: 0 };
    }

    const epEntries = Array.from(pendingEpisodes.entries());
    const dramaEntries = Array.from(pendingDramas.entries());
    pendingEpisodes.clear();
    pendingDramas.clear();

    const updateEp = db.prepare(
      'UPDATE episodes SET views_count = views_count + ? WHERE id = ?',
    );
    const updateDrama = db.prepare(
      'UPDATE dramas SET views_count = views_count + ? WHERE id = ?',
    );

    db.exec('BEGIN');
    try {
      for (const [epId, count] of epEntries) {
        updateEp.run(count, epId);
      }
      for (const [dramaId, count] of dramaEntries) {
        updateDrama.run(count, dramaId);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      // Restore buffered counts on transient write error so views aren't lost
      for (const [epId, count] of epEntries) {
        pendingEpisodes.set(epId, (pendingEpisodes.get(epId) || 0) + count);
      }
      for (const [dramaId, count] of dramaEntries) {
        pendingDramas.set(dramaId, (pendingDramas.get(dramaId) || 0) + count);
      }
      throw err;
    }

    invalidateCatalog();
    return {
      episodesFlushed: epEntries.length,
      dramasFlushed: dramaEntries.length,
    };
  }

  function startFlushTimer() {
    if (flushTimer) return;
    flushTimer = setInterval(() => {
      try {
        flushViews();
      } catch (err) {
        console.error('[store] flushViews error:', err.message);
      }
    }, flushIntervalMs);
    if (typeof flushTimer.unref === 'function') {
      flushTimer.unref();
    }
  }

  function stop() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    try {
      flushViews();
    } catch (err) {
      console.error('[store] final flushViews error:', err.message);
    }
  }

  function stats() {
    let pendingViewEvents = 0;
    for (const c of pendingEpisodes.values()) pendingViewEvents += c;
    return {
      cacheEntries: cache.size,
      pendingViewEvents,
    };
  }

  return {
    getCached,
    invalidateCatalog,
    queueEpisodeView,
    getPendingEpisodeViews,
    flushViews,
    startFlushTimer,
    stop,
    stats,
  };
}
