/**
 * In-memory catalog/feed TTL cache + buffered view counter batcher + dirty-state sync trigger.
 * Prevents SQLite write-lock contention during concurrent viewer spikes and triggers
 * periodic R2 state backups without blocking API responses.
 */
export function createRuntimeStore(
  db,
  {
    catalogTtlMs = 30_000,
    flushIntervalMs = 10_000,
    maxCacheKeys = 100,
    onSyncNeeded = null,
  } = {},
) {
  const cache = new Map();
  const pendingEpisodes = new Map(); // episodeId -> count
  const pendingDramas = new Map(); // dramaId -> count
  let stateDirty = false;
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

  function markStateDirty() {
    stateDirty = true;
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
      'UPDATE episodes SET views_count = views_count + ?, real_views_count = real_views_count + ? WHERE id = ?',
    );
    const updateDrama = db.prepare(
      'UPDATE dramas SET views_count = views_count + ? WHERE id = ?',
    );

    db.exec('BEGIN');
    try {
      for (const [epId, count] of epEntries) {
        updateEp.run(count, count, epId);
      }
      for (const [dramaId, count] of dramaEntries) {
        updateDrama.run(count, dramaId);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      for (const [epId, count] of epEntries) {
        pendingEpisodes.set(epId, (pendingEpisodes.get(epId) || 0) + count);
      }
      for (const [dramaId, count] of dramaEntries) {
        pendingDramas.set(dramaId, (pendingDramas.get(dramaId) || 0) + count);
      }
      throw err;
    }

    invalidateCatalog();
    stateDirty = true;
    return {
      episodesFlushed: epEntries.length,
      dramasFlushed: dramaEntries.length,
    };
  }

  function flushAll() {
    const viewResult = flushViews();
    if (stateDirty && typeof onSyncNeeded === 'function') {
      stateDirty = false;
      Promise.resolve(onSyncNeeded()).catch((err) => {
        stateDirty = true;
        console.error('[store] background state sync error:', err.message);
      });
    }
    return viewResult;
  }

  function startFlushTimer() {
    if (flushTimer) return;
    flushTimer = setInterval(() => {
      try {
        flushAll();
      } catch (err) {
        console.error('[store] flushAll error:', err.message);
      }
    }, flushIntervalMs);
    if (typeof flushTimer.unref === 'function') {
      flushTimer.unref();
    }
  }

  async function stop() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    try {
      flushViews();
      if (stateDirty && typeof onSyncNeeded === 'function') {
        stateDirty = false;
        await onSyncNeeded();
      }
    } catch (err) {
      console.error('[store] final sync error:', err.message);
    }
  }

  function stats() {
    let pendingViewEvents = 0;
    for (const c of pendingEpisodes.values()) pendingViewEvents += c;
    return {
      cacheEntries: cache.size,
      pendingViewEvents,
      stateDirty,
    };
  }

  return {
    getCached,
    invalidateCatalog,
    markStateDirty,
    queueEpisodeView,
    getPendingEpisodeViews,
    flushViews,
    flushAll,
    startFlushTimer,
    stop,
    stats,
  };
}
