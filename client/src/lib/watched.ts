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
