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

export function isTikTokItem(item: {
  source_domain?: string | null;
  author_name?: string | null;
  author_photo_url?: string | null;
  video_url?: string | null;
  thumbnail_url?: string | null;
  caption_en?: string | null;
  caption_km?: string | null;
  photo_urls?: string[];
}): boolean {
  if (isEromeItem(item)) return false;
  const domain = (item.source_domain || '').toLowerCase();
  if (domain.includes('tiktok')) return true;
  const vUrl = (item.video_url || '').toLowerCase();
  if (
    vUrl.includes('tiktok') ||
    vUrl.includes('tikwm') ||
    vUrl.includes('/tt-')
  ) {
    return true;
  }
  const tUrl = (item.thumbnail_url || '').toLowerCase();
  if (tUrl.includes('/tt-') || tUrl.includes('tiktok')) return true;
  const aUrl = (item.author_photo_url || '').toLowerCase();
  if (aUrl.includes('/tt-') || aUrl.includes('tiktok')) return true;
  return false;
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
  author_photo_url?: string | null;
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

function isPhotoCarouselCandidate(item: SessionFeedCandidate): boolean {
  return (
    item.stream_type === 'photo' ||
    Boolean(item.photo_urls && item.photo_urls.length > 0)
  );
}

/**
 * Randomly shuffle feed per Mini App launch or Refresh:
 * - Slot #1 (index 0): ALWAYS a TikTok video first (unwatched preferred, never EroMe).
 * - Slot #2 or #3 (index 1 or 2): An EroMe post (unwatched preferred).
 * - Remaining slots: Unwatched items interleaved across authors/types, then seen items.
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

  const tiktokUnwatchedVideos: T[] = [];
  const tiktokUnwatchedPhotos: T[] = [];
  const tiktokSeenVideos: T[] = [];
  const tiktokSeenPhotos: T[] = [];
  const otherUnwatched: T[] = [];
  const otherSeen: T[] = [];
  const eromeUnwatched: T[] = [];
  const eromeSeen: T[] = [];

  for (const item of uniqueItems) {
    const isSeen = Boolean(item.is_watched || watched.has(item.id));
    if (isEromeItem(item)) {
      (isSeen ? eromeSeen : eromeUnwatched).push(item);
    } else if (isTikTokItem(item)) {
      const isPhoto = isPhotoCarouselCandidate(item);
      if (isSeen) {
        (isPhoto ? tiktokSeenPhotos : tiktokSeenVideos).push(item);
      } else {
        (isPhoto ? tiktokUnwatchedPhotos : tiktokUnwatchedVideos).push(item);
      }
    } else {
      (isSeen ? otherSeen : otherUnwatched).push(item);
    }
  }

  const orderedTiktokUnwatchedVideos = sortUnwatched(tiktokUnwatchedVideos);
  const orderedTiktokUnwatchedPhotos = sortUnwatched(tiktokUnwatchedPhotos);
  const orderedTiktokSeenVideos = sortSeenLeastRecent(tiktokSeenVideos);
  const orderedTiktokSeenPhotos = sortSeenLeastRecent(tiktokSeenPhotos);
  const orderedOtherUnwatched = sortUnwatched(otherUnwatched);
  const orderedOtherSeen = sortSeenLeastRecent(otherSeen);
  const orderedEromeUnwatched = sortUnwatched(eromeUnwatched);
  const orderedEromeSeen = sortSeenLeastRecent(eromeSeen);

  // Ordered candidate pools for Slot #1 (TikTok Video > Other > TikTok Photo > seen TikTok > EroMe)
  const nonEromeUnwatched = interleaveVariety([
    ...orderedTiktokUnwatchedVideos,
    ...orderedOtherUnwatched,
    ...orderedTiktokUnwatchedPhotos,
  ]);
  const nonEromeSeen = sortSeenLeastRecent([
    ...orderedTiktokSeenVideos,
    ...orderedOtherSeen,
    ...orderedTiktokSeenPhotos,
  ]);
  const eromePool = [...orderedEromeUnwatched, ...orderedEromeSeen];

  if (uniqueItems.length < 2) {
    return { feed: uniqueItems, initialIndex: 0 };
  }

  const firstPool = [
    ...orderedTiktokUnwatchedVideos,
    ...orderedTiktokUnwatchedPhotos,
    ...orderedOtherUnwatched,
    ...orderedTiktokSeenVideos,
    ...orderedTiktokSeenPhotos,
    ...orderedOtherSeen,
  ];

  // Fallback when every single post is EroMe
  if (firstPool.length === 0) {
    if (excludeFirstId !== undefined && eromePool[0]?.id === excludeFirstId) {
      const altIdx = eromePool.findIndex((i) => i.id !== excludeFirstId);
      if (altIdx > 0) {
        const [picked] = eromePool.splice(altIdx, 1);
        eromePool.unshift(picked);
      }
    }
    return { feed: eromePool, initialIndex: 0 };
  }

  // Pick a TikTok video first whenever one exists (excluding previous active on Refresh)
  let primaryIdx = firstPool.findIndex(
    (item) =>
      isTikTokItem(item) &&
      !isPhotoCarouselCandidate(item) &&
      item.id !== excludeFirstId,
  );
  if (primaryIdx < 0) {
    primaryIdx = firstPool.findIndex((item) => item.id !== excludeFirstId);
  }
  if (primaryIdx < 0) primaryIdx = 0;

  const primary = firstPool[primaryIdx];
  const usedIds = new Set<number>([primary.id]);

  // Build remaining non-EroMe pools strictly preserving unwatched-first order
  const remainingUnwatchedNonErome = nonEromeUnwatched.filter(
    (item) => !usedIds.has(item.id),
  );
  const remainingSeenNonErome = nonEromeSeen.filter(
    (item) => !usedIds.has(item.id),
  );

  if (eromePool.length === 0) {
    return {
      feed: [primary, ...remainingUnwatchedNonErome, ...remainingSeenNonErome],
      initialIndex: 0,
    };
  }

  // Always place an EroMe video/post at the 2nd (index 1) or 3rd (index 2) slot!
  const featuredErome = eromePool[0];
  const restEromeUnwatched = orderedEromeUnwatched.filter(
    (item) => item.id !== featuredErome.id,
  );
  const restEromeSeen = orderedEromeSeen.filter(
    (item) => item.id !== featuredErome.id,
  );

  const slotsBeforeEromePool =
    remainingUnwatchedNonErome.length > 0
      ? remainingUnwatchedNonErome
      : remainingSeenNonErome;
  const preferThirdSlot =
    slotsBeforeEromePool.length >= 1 &&
    getSessionWeight(sessionWeights, featuredErome.id) >= 0.5;

  const secondSlotPool = preferThirdSlot
    ? remainingUnwatchedNonErome.length > 0
      ? remainingUnwatchedNonErome.shift()!
      : remainingSeenNonErome.shift()!
    : null;

  const tailUnwatched = interleaveVariety([
    ...remainingUnwatchedNonErome,
    ...restEromeUnwatched,
  ]);
  const tailSeen = sortSeenLeastRecent([
    ...remainingSeenNonErome,
    ...restEromeSeen,
  ]);

  const finalList = [
    primary,
    ...(secondSlotPool ? [secondSlotPool] : []),
    featuredErome,
    ...tailUnwatched,
    ...tailSeen,
  ];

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
