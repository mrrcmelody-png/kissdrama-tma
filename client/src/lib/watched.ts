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

export function isEromeItem(item: {
  source_domain?: string | null;
  author_name?: string | null;
  video_url?: string | null;
  thumbnail_url?: string | null;
  caption_en?: string | null;
  caption_km?: string | null;
  photo_urls?: string[];
}): boolean {
  if ((item.source_domain || '').toLowerCase().includes('erome')) return true;
  if ((item.author_name || '').toLowerCase().includes('erome')) return true;
  if ((item.video_url || '').toLowerCase().includes('erome.com')) return true;
  if ((item.thumbnail_url || '').toLowerCase().includes('erome.com')) return true;
  if (
    Array.isArray(item.photo_urls) &&
    item.photo_urls.some((u) => String(u).toLowerCase().includes('erome.com'))
  ) {
    return true;
  }
  const cap = `${item.caption_en || ''} ${item.caption_km || ''}`.toLowerCase();
  return cap.includes('erome') || cap.includes('visit the page to see this album');
}

/**
 * Randomly shuffle feed per Mini App launch (prioritizing unwatched non-EroMe first,
 * placing any EroMe post randomly at the 2nd or 3rd position rather than 1st),
 * and start at `initialIndex >= 1` when >= 2 items exist for bidirectional Android swipe.
 */
export function buildSessionFeed<
  T extends {
    id: number;
    is_watched?: boolean;
    source_domain?: string | null;
    author_name?: string | null;
    video_url?: string | null;
    thumbnail_url?: string | null;
    caption_en?: string | null;
    caption_km?: string | null;
    photo_urls?: string[];
  },
>(
  items: T[],
  localWatched: Set<number> | undefined,
  sessionWeights: Map<number, number>,
): { feed: T[]; initialIndex: number } {
  if (items.length === 0) return { feed: [], initialIndex: 0 };

  const watched = localWatched ?? getWatchedEpisodeIds();
  const sortBySession = (list: T[]) =>
    list.sort(
      (a, b) =>
        getSessionWeight(sessionWeights, a.id) -
        getSessionWeight(sessionWeights, b.id),
    );

  const nonEromeUnwatched: T[] = [];
  const nonEromeSeen: T[] = [];
  const eromeUnwatched: T[] = [];
  const eromeSeen: T[] = [];

  for (const item of items) {
    const isSeen = Boolean(item.is_watched || watched.has(item.id));
    if (isEromeItem(item)) {
      (isSeen ? eromeSeen : eromeUnwatched).push(item);
    } else {
      (isSeen ? nonEromeSeen : nonEromeUnwatched).push(item);
    }
  }

  sortBySession(nonEromeUnwatched);
  sortBySession(nonEromeSeen);
  sortBySession(eromeUnwatched);
  sortBySession(eromeSeen);

  const nonEromePool = [...nonEromeUnwatched, ...nonEromeSeen];
  const eromePool = [...eromeUnwatched, ...eromeSeen];

  if (items.length < 2) {
    return { feed: [...nonEromePool, ...eromePool], initialIndex: 0 };
  }

  // Fallback when all items are EroMe
  if (nonEromePool.length === 0) {
    const primary = eromePool[0];
    const rest = eromePool.slice(1);
    const half = Math.ceil(rest.length / 2);
    const beforePrimary = rest.slice(0, half);
    const afterPrimary = rest.slice(half);
    return {
      feed: [...beforePrimary, primary, ...afterPrimary],
      initialIndex: beforePrimary.length,
    };
  }

  const primary = nonEromePool[0];
  const remainingNonErome = nonEromePool.slice(1);

  if (eromePool.length === 0) {
    const seenSplitPool =
      nonEromeUnwatched.length > 0 ? nonEromeSeen : nonEromePool.slice(1);
    if (seenSplitPool.length > 0 && nonEromeUnwatched.length > 0) {
      const beforeCount = Math.ceil(seenSplitPool.length / 2);
      const beforePrimary = seenSplitPool.slice(0, beforeCount);
      const afterPrimary = [
        ...nonEromeUnwatched.slice(1),
        ...seenSplitPool.slice(beforeCount),
      ];
      return {
        feed: [...beforePrimary, primary, ...afterPrimary],
        initialIndex: beforePrimary.length,
      };
    }
    const half = Math.ceil(remainingNonErome.length / 2);
    const beforePrimary = remainingNonErome.slice(0, half);
    const afterPrimary = remainingNonErome.slice(half);
    return {
      feed: [...beforePrimary, primary, ...afterPrimary],
      initialIndex: beforePrimary.length,
    };
  }

  // Reserve trailing non-EroMe items before primary for swipe-down, keeping at least 1 for 3rd-slot option if possible
  let beforePrimary: T[] = [];
  let forwardNonErome: T[] = [];
  if (remainingNonErome.length >= 2) {
    const beforeCount = Math.max(1, Math.floor(remainingNonErome.length / 2));
    forwardNonErome = remainingNonErome.slice(0, remainingNonErome.length - beforeCount);
    beforePrimary = remainingNonErome.slice(remainingNonErome.length - beforeCount);
  } else {
    forwardNonErome = remainingNonErome;
  }

  // Place featured EroMe item randomly at 2nd slot (index 0 of afterPrimary) or 3rd slot (index 1)
  const featuredErome = eromePool[0];
  const restErome = eromePool.slice(1);
  const preferThirdSlot =
    forwardNonErome.length >= 1 &&
    getSessionWeight(sessionWeights, featuredErome.id) >= 0.5;
  const eromeInsertIdx = preferThirdSlot ? 1 : 0;

  const afterPrimary = [
    ...forwardNonErome.slice(0, eromeInsertIdx),
    featuredErome,
    ...forwardNonErome.slice(eromeInsertIdx),
  ];

  // Spread any extra EroMe items evenly behind non-EroMe items
  for (let i = 0; i < restErome.length; i += 1) {
    if (beforePrimary.length === 0) {
      beforePrimary.push(restErome[i]);
    } else {
      afterPrimary.push(restErome[i]);
    }
  }
  if (beforePrimary.length === 0 && afterPrimary.length > 1) {
    beforePrimary.push(afterPrimary.pop()!);
  }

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
