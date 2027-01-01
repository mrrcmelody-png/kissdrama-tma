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
