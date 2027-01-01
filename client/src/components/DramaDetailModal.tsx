import { Bookmark, Play, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getDramaDetail } from '../lib/api';
import { formatCount, t } from '../lib/i18n';
import { shareShot, triggerHaptic } from '../lib/telegram';
import type { Drama, Episode, Lang } from '../types';

interface DramaDetailModalProps {
  dramaId: number | null;
  lang: Lang;
  onClose: () => void;
  onPlayEpisode: (dramaId: number, episodeNumber: number, resumeSec?: number) => void;
  onToggleFavorite: (dramaId: number) => void;
}

export function DramaDetailModal({
  dramaId,
  lang,
  onClose,
  onPlayEpisode,
  onToggleFavorite,
}: DramaDetailModalProps) {
  const strings = t(lang);
  const [loading, setLoading] = useState(false);
  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [expandedPlot, setExpandedPlot] = useState(false);
  const [sharedToast, setSharedToast] = useState(false);
  const [lastWatched, setLastWatched] = useState<{
    episode_id: number;
    progress_sec: number;
  } | null>(null);

  useEffect(() => {
    if (!dramaId) {
      setDrama(null);
      setExpandedPlot(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getDramaDetail(dramaId)
      .then((res) => {
        if (cancelled) return;
        setDrama(res.drama);
        setEpisodes(res.episodes);
        setLastWatched(res.lastWatched);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dramaId]);

  if (!dramaId) return null;

  const title = drama ? (lang === 'km' ? drama.title_km : drama.title_en) : '';
  const synopsis = drama
    ? lang === 'km'
      ? drama.synopsis_km
      : drama.synopsis_en
    : '';
  const resumeEp = lastWatched
    ? episodes.find((e) => e.id === lastWatched.episode_id)
    : null;
  const activeEpNumber = resumeEp ? resumeEp.episode_number : 1;

  async function handleShare() {
    if (!drama) return;
    const ok = await shareShot(title, drama.id, activeEpNumber);
    if (ok) {
      triggerHaptic('success');
      setSharedToast(true);
      window.setTimeout(() => setSharedToast(false), 1800);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-t border-white/10 bg-black pb-7 shadow-2xl no-scrollbar sm:rounded-3xl sm:border"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
          aria-label={strings.close}
        >
          <X className="h-4 w-4" />
        </button>

        {loading || !drama ? (
          <div className="flex h-72 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-[#E52E2E]" />
          </div>
        ) : (
          <>
            {/* Ambient blurred poster backdrop fading to #000000 */}
            <div className="relative overflow-hidden px-4 pt-6 pb-4">
              <img
                src={drama.poster_url}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-2xl"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-black/60 to-black" />

              <div className="relative z-10 flex items-end gap-4">
                <img
                  src={drama.poster_url}
                  alt={title}
                  className="aspect-[3/4] w-28 shrink-0 rounded-xl object-cover shadow-2xl ring-1 ring-white/15"
                />

                <div className="min-w-0 flex-1 space-y-2 pb-1">
                  <h2 className="line-clamp-2 text-lg font-black leading-snug text-white">
                    {title}
                  </h2>

                  <div className="flex items-center gap-3 text-xs font-semibold text-white/80">
                    <span className="flex items-center gap-1">
                      <Play className="h-3 w-3 fill-white" />
                      {formatCount(drama.views_count)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Bookmark className="h-3 w-3 fill-white" />
                      {formatCount(drama.likes_count)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/90">
                      {drama.genre}
                    </span>
                    {drama.tags.slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-white/75"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 px-4">
              {/* Primary White Watch Now Pill (ReelShort signature) */}
              <button
                type="button"
                onClick={() =>
                  onPlayEpisode(
                    drama.id,
                    activeEpNumber,
                    resumeEp ? lastWatched?.progress_sec : 0,
                  )
                }
                className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-black text-black shadow-lg active:scale-[0.98]"
              >
                <Play className="h-4 w-4 fill-black" />
                {resumeEp
                  ? `${strings.resumeEp} ${resumeEp.episode_number}`
                  : strings.watchNow}
              </button>

              {/* Two Half-Width Dark Action Pills (Add to My List + Share) */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite(drama.id);
                    setDrama((prev) =>
                      prev ? { ...prev, is_favorite: !prev.is_favorite } : prev,
                    );
                  }}
                  className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold transition-colors ${
                    drama.is_favorite
                      ? 'bg-[#E52E2E]/20 text-[#ff6b6b] ring-1 ring-[#E52E2E]'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  <Bookmark
                    className={`h-4 w-4 ${drama.is_favorite ? 'fill-[#ff6b6b]' : ''}`}
                  />
                  {drama.is_favorite ? strings.inMyList : strings.addToMyList}
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="flex items-center justify-center gap-2 rounded-full bg-white/10 py-2.5 text-xs font-bold text-white hover:bg-white/15"
                >
                  <Share2 className="h-4 w-4" />
                  {sharedToast ? strings.copiedLink : strings.share}
                </button>
              </div>

              {/* Synopsis with More/Less toggle */}
              <div>
                <p
                  className={`text-xs leading-relaxed text-white/75 ${
                    expandedPlot ? '' : 'line-clamp-3'
                  }`}
                >
                  {synopsis}
                </p>
                {synopsis.length > 100 && (
                  <button
                    type="button"
                    onClick={() => setExpandedPlot((v) => !v)}
                    className="mt-1 text-xs font-bold text-white/90"
                  >
                    {expandedPlot ? strings.less : strings.more}
                  </button>
                )}
              </div>

              {/* 6-column ReelShort Episode Grid */}
              <div className="pt-1">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-white">
                    {strings.allEpisodes} ({episodes.length})
                  </h3>
                  <span className="text-xs font-semibold text-white/50">
                    1 - {episodes.length}
                  </span>
                </div>

                <div className="grid grid-cols-6 gap-2">
                  {episodes.map((ep) => {
                    const isActive = ep.episode_number === activeEpNumber;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => onPlayEpisode(drama.id, ep.episode_number, 0)}
                        className={`relative flex aspect-square items-center justify-center rounded-xl text-sm font-bold transition-all active:scale-95 ${
                          isActive
                            ? 'border border-[#E52E2E] bg-[#E52E2E]/20 text-white'
                            : 'bg-[#1f1f22] text-white/90 hover:bg-[#2c2c30]'
                        }`}
                      >
                        <span>{ep.episode_number}</span>
                        {isActive && (
                          <span className="absolute right-1.5 bottom-1.5 flex h-2.5 items-end gap-[2px]">
                            <span className="eq-bar-1 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                            <span className="eq-bar-2 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                            <span className="eq-bar-3 h-full w-[2px] origin-bottom rounded-full bg-[#E52E2E]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
