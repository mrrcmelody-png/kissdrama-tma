const WATCHED_KEY = 'kissdrama_watched_ids_v1';
const MAX_STORED = 400;

export function getWatchedOrderMap(): Map<number, number> {
  const order = new Map<number, number>();
  try {
    const raw = localStorage.getItem(WATCHED_KEY);
    if (!raw) return order;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return order;
    parsed.forEach((n, idx) => {
      if (typeof n === 'number' && Number.isInteger(n)) {
        order.set(n, idx);
      }
    });
  } catch {
    // Ignore storage read errors
  }
  return order;
}

export function getWatchedEpisodeIds(): Set<number> {
  return new Set(getWatchedOrderMap().keys());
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

type SessionFeedCandidate = {
  id: number;
  drama_id?: number;
  episode_number?: number;
  title_en?: string | null;
  title_km?: string | null;
  stream_type?: string | null;
  is_watched?: boolean;
  source_domain?: string | null;
  author_name?: string | null;
  video_url?: string | null;
  thumbnail_url?: string | null;
  caption_en?: string | null;
  caption_km?: string | null;
  photo_urls?: string[];
};

function deduplicateFeedItems<T extends SessionFeedCandidate>(items: T[]): T[] {
  const seenUrls = new Set<string>();
  const seenAuthorTitles = new Set<string>();
  const out: T[] = [];

  for (const item of items) {
    const vUrl = String(item.video_url || '').trim();
    if (vUrl) {
      if (seenUrls.has(vUrl)) continue;
      seenUrls.add(vUrl);
    }
    const author = String(item.author_name || '').trim().toLowerCase();
    const title = String(item.title_km || item.title_en || '')
      .trim()
      .toLowerCase();
    if (author && title && title.length >= 4) {
      const key = `${author}::${title}`;
      if (seenAuthorTitles.has(key)) continue;
      seenAuthorTitles.add(key);
    }
    out.push(item);
  }
  return out;
}

/**
 * Greedy anti-clump reorder: avoid playing consecutive items from the same author,
 * source domain, or identical media type streak when other candidates exist.
 */
function interleaveVariety<T extends SessionFeedCandidate>(items: T[]): T[] {
  if (items.length <= 2) return items;
  const pool = [...items];
  const result: T[] = [pool.shift()!];

  while (pool.length > 0) {
    const prev = result[result.length - 1];
    const prevAuthor = String(prev.author_name || '').trim().toLowerCase();
    const prevDomain = String(prev.source_domain || '').trim().toLowerCase();
    const prevKind = prev.photo_urls && prev.photo_urls.length > 0 ? 'photo' : 'video';

    let pickIdx = 0;
    let bestScore = -1;
    const scanLimit = Math.min(pool.length, 16);
    for (let i = 0; i < scanLimit; i += 1) {
      const cand = pool[i];
      const cAuthor = String(cand.author_name || '').trim().toLowerCase();
      const cDomain = String(cand.source_domain || '').trim().toLowerCase();
      const cKind = cand.photo_urls && cand.photo_urls.length > 0 ? 'photo' : 'video';

      let score = 0;
      if (!prevAuthor || cAuthor !== prevAuthor) score += 4;
      if (cKind !== prevKind) score += 3;
      if (!prevDomain || cDomain !== prevDomain) score += 2;
      if (cand.drama_id !== prev.drama_id) score += 1;

      if (score > bestScore) {
        bestScore = score;
        pickIdx = i;
        if (score >= 9) break;
      }
    }
    result.push(pool.splice(pickIdx, 1)[0]);
  }
  return result;
}

/**
 * Randomly shuffle feed per Mini App launch or Refresh (prioritizing unwatched
 * items first, placing any unwatched EroMe post at 2nd/3rd position rather than 1st,
 * deduplicating repeated URLs/titles, alternating authors/media types, and guaranteeing
 * a different first video on Refresh).
 */
export function buildSessionFeed<T extends SessionFeedCandidate>(
  items: T[],
  localWatched: Set<number> | undefined,
  sessionWeights: Map<number, number>,
  excludeFirstId?: number,
): { feed: T[]; initialIndex: number } {
  const uniqueItems = deduplicateFeedItems(items);
  if (uniqueItems.length === 0) return { feed: [], initialIndex: 0 };

  const watched = localWatched ?? getWatchedEpisodeIds();
  const watchedOrder = getWatchedOrderMap();
  const sortUnwatched = (list: T[]) =>
    interleaveVariety(
      list.sort(
        (a, b) =>
          getSessionWeight(sessionWeights, a.id) -
          getSessionWeight(sessionWeights, b.id),
      ),
    );
  const sortSeenLeastRecent = (list: T[]) =>
    interleaveVariety(
      list.sort((a, b) => {
        const oa = watchedOrder.get(a.id) ?? -1;
        const ob = watchedOrder.get(b.id) ?? -1;
        if (oa !== ob) return oa - ob;
        return (
          getSessionWeight(sessionWeights, a.id) -
          getSessionWeight(sessionWeights, b.id)
        );
      }),
    );

  const nonEromeUnwatched: T[] = [];
  const nonEromeSeen: T[] = [];
  const eromeUnwatched: T[] = [];
  const eromeSeen: T[] = [];

  for (const item of uniqueItems) {
    const isSeen = Boolean(item.is_watched || watched.has(item.id));
    if (isEromeItem(item)) {
      (isSeen ? eromeSeen : eromeUnwatched).push(item);
    } else {
      (isSeen ? nonEromeSeen : nonEromeUnwatched).push(item);
    }
  }

  const orderedNonEromeUnwatched = sortUnwatched(nonEromeUnwatched);
  const orderedNonEromeSeen = sortSeenLeastRecent(nonEromeSeen);
  const orderedEromeUnwatched = sortUnwatched(eromeUnwatched);
  const orderedEromeSeen = sortSeenLeastRecent(eromeSeen);

  // Strict unwatched-first order across non-EroMe and EroMe
  const unwatchedCombined = [...orderedNonEromeUnwatched];
  const seenCombined = sortSeenLeastRecent([
    ...orderedNonEromeSeen,
    ...orderedEromeSeen,
  ]);

  if (uniqueItems.length < 2) {
    return { feed: uniqueItems, initialIndex: 0 };
  }

  if (excludeFirstId !== undefined) {
    if (unwatchedCombined.length > 1 && unwatchedCombined[0]?.id === excludeFirstId) {
      const altIdx = unwatchedCombined.findIndex((i) => i.id !== excludeFirstId);
      if (altIdx > 0) {
        const [picked] = unwatchedCombined.splice(altIdx, 1);
        unwatchedCombined.unshift(picked);
      }
    } else if (
      unwatchedCombined.length === 0 &&
      seenCombined.length > 1 &&
      seenCombined[0]?.id === excludeFirstId
    ) {
      const altIdx = seenCombined.findIndex((i) => i.id !== excludeFirstId);
      if (altIdx > 0) {
        const [picked] = seenCombined.splice(altIdx, 1);
        seenCombined.unshift(picked);
      }
    }
  }

  // Only place an UNWATCHED EroMe post at 2nd/3rd position (never inject seen EroMe ahead of unwatched videos)
  let finalList: T[];
  if (orderedEromeUnwatched.length > 0 && unwatchedCombined.length > 0) {
    const primary = unwatchedCombined[0];
    const restNonErome = unwatchedCombined.slice(1);
    const featuredErome = orderedEromeUnwatched[0];
    const restEromeUnwatched = orderedEromeUnwatched.slice(1);
    const preferThirdSlot =
      restNonErome.length >= 1 &&
      getSessionWeight(sessionWeights, featuredErome.id) >= 0.5;
    const insertIdx = preferThirdSlot ? 1 : 0;

    finalList = [
      primary,
      ...restNonErome.slice(0, insertIdx),
      featuredErome,
      ...interleaveVariety([...restNonErome.slice(insertIdx), ...restEromeUnwatched]),
      ...seenCombined,
    ];
  } else {
    finalList = [
      ...unwatchedCombined,
      ...orderedEromeUnwatched,
      ...seenCombined,
    ];
  }

  if (excludeFirstId !== undefined && finalList.length > 1 && finalList[0]?.id === excludeFirstId) {
    const altIdx = finalList.findIndex((i) => i.id !== excludeFirstId);
    if (altIdx > 0) {
      const [picked] = finalList.splice(altIdx, 1);
      finalList.unshift(picked);
    }
  }

  return {
    feed: finalList,
    initialIndex: 0,
  };
}

/**
 * Sync fresh feed items/flags while keeping the user's active slide stable and placing
 * newly discovered or unwatched items right after the active slide (alternated nicely).
 */
export function mergeFreshFeedPreservingCurrent<T extends SessionFeedCandidate>(
  prev: T[],
  fresh: T[],
  activeIdx: number,
  sessionWeights: Map<number, number>,
): { feed: T[]; activeIndex: number } {
  const uniqueFresh = deduplicateFeedItems(fresh);
  if (uniqueFresh.length === 0) return { feed: [], activeIndex: 0 };
  if (prev.length === 0) return { feed: uniqueFresh, activeIndex: 0 };

  const watched = getWatchedEpisodeIds();
  const freshById = new Map(uniqueFresh.map((item) => [item.id, item]));
  const currentId = prev[activeIdx]?.id;
  const pruned = deduplicateFeedItems(
    prev
      .filter((item) => freshById.has(item.id))
      .map((item) => freshById.get(item.id)!),
  );

  if (pruned.length === 0) {
    return { feed: uniqueFresh, activeIndex: 0 };
  }

  const nextActiveIdx =
    currentId !== undefined
      ? Math.max(
          0,
          pruned.findIndex((item) => item.id === currentId),
        )
      : Math.min(activeIdx, pruned.length - 1);

  const activeItem = pruned[nextActiveIdx];
  const alreadyPassedIds = new Set(pruned.slice(0, nextActiveIdx + 1).map((i) => i.id));
  const upcomingPool = uniqueFresh.filter((item) => !alreadyPassedIds.has(item.id));

  const upcomingUnwatched: T[] = [];
  const upcomingSeen: T[] = [];
  for (const item of upcomingPool) {
    if (item.is_watched || watched.has(item.id)) {
      upcomingSeen.push(item);
    } else {
      upcomingUnwatched.push(item);
    }
  }

  upcomingUnwatched.sort(
    (a, b) =>
      getSessionWeight(sessionWeights, a.id) -
      getSessionWeight(sessionWeights, b.id),
  );
  upcomingSeen.sort(
    (a, b) =>
      getSessionWeight(sessionWeights, a.id) -
      getSessionWeight(sessionWeights, b.id),
  );

  const orderedUpcoming = [
    ...interleaveVariety(upcomingUnwatched),
    ...interleaveVariety(upcomingSeen),
  ];

  const merged = [
    ...pruned.slice(0, nextActiveIdx),
    activeItem,
    ...orderedUpcoming,
  ];
  return { feed: merged, activeIndex: nextActiveIdx };
}
