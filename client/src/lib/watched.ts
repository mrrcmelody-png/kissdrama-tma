const WATCHED_KEY = 'kissdrama_watched_ids_v1';
const MAX_STORED = 400;

export function getWatchedEpisodeIds(): Set<number> {
  try {
    const raw = localStorage.getItem(WATCHED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((n) => typeof n === 'number' && Number.isInteger(n)),
    );
  } catch {
    return new Set();
  }
}

export function markEpisodeWatched(episodeId: number) {
  if (!Number.isInteger(episodeId) || episodeId <= 0) return;
  try {
    const existing = Array.from(getWatchedEpisodeIds());
    const filtered = existing.filter((id) => id !== episodeId);
    filtered.push(episodeId);
    const trimmed =
      filtered.length > MAX_STORED
        ? filtered.slice(filtered.length - MAX_STORED)
        : filtered;
    localStorage.setItem(WATCHED_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncWatchedEpisodeIds(ids: number[]) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  try {
    const existing = getWatchedEpisodeIds();
    let changed = false;
    for (const id of ids) {
      if (Number.isInteger(id) && id > 0 && !existing.has(id)) {
        existing.add(id);
        changed = true;
      }
    }
    if (!changed) return;
    const list = Array.from(existing);
    const trimmed =
      list.length > MAX_STORED ? list.slice(list.length - MAX_STORED) : list;
    localStorage.setItem(WATCHED_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function prioritizeUnwatchedItems<
  T extends { id: number; is_watched?: boolean },
>(items: T[], localWatched?: Set<number>): T[] {
  const watched = localWatched ?? getWatchedEpisodeIds();
  const unwatched: T[] = [];
  const seen: T[] = [];
  for (const item of items) {
    if (item.is_watched || watched.has(item.id)) {
      seen.push(item);
    } else {
      unwatched.push(item);
    }
  }
  return [...unwatched, ...seen];
}

function getSessionWeight(weights: Map<number, number>, id: number): number {
  let w = weights.get(id);
  if (w === undefined) {
    w = Math.random();
    weights.set(id, w);
  }
  return w;
}

/**
 * Randomly shuffle feed per Mini App launch (prioritizing unwatched items) and place
 * the starting random item at `initialIndex >= 1` when >= 2 items exist so users can
 * immediately swipe both DOWN and UP on Android/iOS without hitting scrollTop = 0.
 */
export function buildSessionFeed<
  T extends { id: number; is_watched?: boolean },
>(
  items: T[],
  localWatched: Set<number> | undefined,
  sessionWeights: Map<number, number>,
): { feed: T[]; initialIndex: number } {
  if (items.length === 0) return { feed: [], initialIndex: 0 };

  const watched = localWatched ?? getWatchedEpisodeIds();
  const unwatched: T[] = [];
  const seen: T[] = [];
  for (const item of items) {
    if (item.is_watched || watched.has(item.id)) {
      seen.push(item);
    } else {
      unwatched.push(item);
    }
  }

  unwatched.sort(
    (a, b) =>
      getSessionWeight(sessionWeights, a.id) -
      getSessionWeight(sessionWeights, b.id),
  );
  seen.sort(
    (a, b) =>
      getSessionWeight(sessionWeights, a.id) -
      getSessionWeight(sessionWeights, b.id),
  );

  if (items.length < 2) {
    return { feed: [...unwatched, ...seen], initialIndex: 0 };
  }

  const primary = unwatched[0] ?? seen[0];
  const restUnwatched = unwatched.length > 0 ? unwatched.slice(1) : [];
  const restSeen = unwatched.length > 0 ? seen : seen.slice(1);

  if (restSeen.length > 0) {
    const beforeCount = Math.ceil(restSeen.length / 2);
    const beforePrimary = restSeen.slice(0, beforeCount);
    const afterPrimary = [...restUnwatched, ...restSeen.slice(beforeCount)];
    return {
      feed: [...beforePrimary, primary, ...afterPrimary],
      initialIndex: beforePrimary.length,
    };
  }

  // All items are unwatched: split so primary is in the middle with random unwatched items above and below
  const half = Math.ceil(restUnwatched.length / 2);
  const beforePrimary = restUnwatched.slice(0, half);
  const afterPrimary = restUnwatched.slice(half);
  return {
    feed: [...beforePrimary, primary, ...afterPrimary],
    initialIndex: beforePrimary.length,
  };
}

/**
 * Sync fresh feed items/flags while keeping the user's active slide stable and inserting
 * any newly discovered server items right after the active slide.
 */
export function mergeFreshFeedPreservingCurrent<T extends { id: number }>(
  prev: T[],
  fresh: T[],
  activeIdx: number,
  sessionWeights: Map<number, number>,
): { feed: T[]; activeIndex: number } {
  if (fresh.length === 0) return { feed: [], activeIndex: 0 };
  if (prev.length === 0) return { feed: fresh, activeIndex: 0 };

  const freshById = new Map(fresh.map((item) => [item.id, item]));
  const currentId = prev[activeIdx]?.id;
  const pruned = prev
    .filter((item) => freshById.has(item.id))
    .map((item) => freshById.get(item.id)!);

  if (pruned.length === 0) {
    return { feed: fresh, activeIndex: 0 };
  }

  const existingIds = new Set(pruned.map((item) => item.id));
  const brandNew = fresh
    .filter((item) => !existingIds.has(item.id))
    .sort(
      (a, b) =>
        getSessionWeight(sessionWeights, a.id) -
        getSessionWeight(sessionWeights, b.id),
    );

  const nextActiveIdx =
    currentId !== undefined
      ? Math.max(
          0,
          pruned.findIndex((item) => item.id === currentId),
        )
      : Math.min(activeIdx, pruned.length - 1);

  if (brandNew.length === 0) {
    return { feed: pruned, activeIndex: nextActiveIdx };
  }

  const merged = [
    ...pruned.slice(0, nextActiveIdx + 1),
    ...brandNew,
    ...pruned.slice(nextActiveIdx + 1),
  ];
  return { feed: merged, activeIndex: nextActiveIdx };
}
