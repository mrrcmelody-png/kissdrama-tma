import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDramaDetail, recordEpisodeView, saveWatchHistory } from '../lib/api';
import { t } from '../lib/i18n';
import { shareShot, triggerHaptic } from '../lib/telegram';
import type { Drama, Episode, FeedItem, Lang } from '../types';
import { EpisodeDrawer } from './EpisodeDrawer';
import { VideoSlide } from './VideoSlide';

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2];

interface VerticalPlayerProps {
  feed: FeedItem[];
  activeIndex: number;
  lang: Lang;
  muted: boolean;
  autoPlayNext: boolean;
  loading: boolean;
  resumeTimeSec?: number;
  onChangeIndex: (nextIndex: number) => void;
  onToggleMute: () => void;
  onAutoMuteFallback?: () => void;
  onToggleLike: (item: FeedItem, forceLike?: boolean) => void;
  onToggleFavorite: (dramaId: number) => void;
  onOpenDramaDetail: (dramaId: number) => void;
  onJumpToDramaEpisode: (dramaId: number, episodeNumber: number) => void;
  onOpenSearch: () => void;
  onOpenDiscover: () => void;
}

export function VerticalPlayer({
  feed,
  activeIndex,
  lang,
  muted,
  autoPlayNext,
  loading,
  resumeTimeSec = 0,
  onChangeIndex,
  onToggleMute,
  onAutoMuteFallback,
  onToggleLike,
  onToggleFavorite,
  onOpenDramaDetail,
  onJumpToDramaEpisode,
  onOpenSearch,
  onOpenDiscover,
}: VerticalPlayerProps) {
  const strings = t(lang);
  const [feedMode, setFeedMode] = useState<'foryou' | 'following'>('foryou');
  const [speedIdx, setSpeedIdx] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDrama, setDrawerDrama] = useState<Drama | null>(null);
  const [drawerEpisodes, setDrawerEpisodes] = useState<Episode[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  const viewedIdsRef = useRef<Set<number>>(new Set());
  const touchStartYRef = useRef<number | null>(null);
  const wheelLockRef = useRef<number>(0);

  const visibleFeed =
    feedMode === 'following'
      ? feed.filter((item) => item.is_favorite_drama)
      : feed;
  const safeIndex = Math.min(activeIndex, Math.max(0, visibleFeed.length - 1));
  const currentItem = visibleFeed[safeIndex] ?? null;

  const goNext = useCallback(() => {
    if (safeIndex < visibleFeed.length - 1) {
      triggerHaptic('light');
      onChangeIndex(safeIndex + 1);
    }
  }, [safeIndex, visibleFeed.length, onChangeIndex]);

  const goPrev = useCallback(() => {
    if (safeIndex > 0) {
      triggerHaptic('light');
      onChangeIndex(safeIndex - 1);
    }
  }, [safeIndex, onChangeIndex]);

  useEffect(() => {
    if (!currentItem) return;
    if (!viewedIdsRef.current.has(currentItem.id)) {
      viewedIdsRef.current.add(currentItem.id);
      recordEpisodeView(currentItem.id).catch(() => {});
      saveWatchHistory(currentItem.drama_id, currentItem.id, 0).catch(() => {});
    }
  }, [currentItem?.id]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (drawerOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, drawerOpen]);

  function handleTouchStart(e: React.TouchEvent) {
    touchStartYRef.current = e.touches[0].clientY;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartYRef.current === null) return;
    const deltaY = touchStartYRef.current - e.changedTouches[0].clientY;
    touchStartYRef.current = null;
    if (Math.abs(deltaY) < 48) return;
    if (deltaY > 0) goNext();
    else goPrev();
  }

  function handleWheel(e: React.WheelEvent) {
    const now = Date.now();
    if (now - wheelLockRef.current < 450) return;
    if (Math.abs(e.deltaY) < 28) return;
    wheelLockRef.current = now;
    if (e.deltaY > 0) goNext();
    else goPrev();
  }

  async function handleOpenEpisodes(dramaId: number) {
    setDrawerOpen(true);
    setDrawerLoading(true);
    try {
      const data = await getDramaDetail(dramaId);
      setDrawerDrama(data.drama);
      setDrawerEpisodes(data.episodes);
    } catch {
      // Keep prior drawer state
    } finally {
      setDrawerLoading(false);
    }
  }

  async function handleShare(item: FeedItem) {
    const title = lang === 'km' ? item.drama_title_km : item.drama_title_en;
    const ok = await shareShot(title, item.drama_id, item.episode_number);
    if (ok) {
      triggerHaptic('success');
      setToast(strings.copiedLink);
      window.setTimeout(() => setToast(null), 1800);
    }
  }

  if (loading && feed.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black">
        <div className="h-9 w-9 animate-spin rounded-full border-3 border-white/15 border-t-[#FE2C55]" />
        <p className="text-xs font-medium text-white/60">{strings.loading}</p>
      </div>
    );
  }

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
      className="relative h-full w-full overflow-hidden bg-black"
    >
      {/* TikTok-style Top Tab Bar: Discover | Following | For You + Search */}
      <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3 pb-2 safe-top">
        <div className="w-8" />

        <div className="flex items-center gap-5 text-[15px] font-bold">
          <button
            type="button"
            onClick={onOpenDiscover}
            className="text-white/65 transition-colors hover:text-white"
          >
            {strings.tabDiscover}
          </button>

          <button
            type="button"
            onClick={() => {
              setFeedMode('following');
              onChangeIndex(0);
            }}
            className={`relative pb-1 transition-colors ${
              feedMode === 'following' ? 'text-white' : 'text-white/65 hover:text-white'
            }`}
          >
            {strings.topFollowing}
            {feedMode === 'following' && (
              <span className="absolute bottom-0 left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-white" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setFeedMode('foryou');
              onChangeIndex(0);
            }}
            className={`relative pb-1 transition-colors ${
              feedMode === 'foryou' ? 'text-white' : 'text-white/65 hover:text-white'
            }`}
          >
            {strings.topForYou}
            {feedMode === 'foryou' && (
              <span className="absolute bottom-0 left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-white" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-8 w-8 items-center justify-center text-white drop-shadow active:scale-90"
          aria-label="Search"
        >
          <Search className="h-5 w-5" />
        </button>
      </div>

      {!currentItem ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-black px-8 text-center">
          <p className="text-sm font-medium text-white/70">
            {feedMode === 'following'
              ? strings.emptyFollowing
              : 'No drama shots available.'}
          </p>
          {feedMode === 'following' && (
            <button
              type="button"
              onClick={() => setFeedMode('foryou')}
              className="rounded-full bg-white px-5 py-2 text-xs font-extrabold text-black"
            >
              {strings.topForYou}
            </button>
          )}
        </div>
      ) : (
        <div
          className="h-full w-full transition-transform duration-300 ease-out"
          style={{ transform: `translateY(-${safeIndex * 100}%)` }}
        >
          {visibleFeed.map((item, idx) => {
            const isActive = idx === safeIndex;
            const shouldLoad = Math.abs(idx - safeIndex) <= 1;
            return (
              <div key={item.id} className="h-full w-full shrink-0">
                <VideoSlide
                  item={item}
                  lang={lang}
                  isActive={isActive}
                  shouldLoad={shouldLoad}
                  muted={muted}
                  playbackRate={PLAYBACK_SPEEDS[speedIdx]}
                  autoPlayNext={autoPlayNext}
                  initialTimeSec={isActive ? resumeTimeSec : 0}
                  onToggleMute={onToggleMute}
                  onAutoMuteFallback={onAutoMuteFallback}
                  onCycleSpeed={() =>
                    setSpeedIdx((prev) => (prev + 1) % PLAYBACK_SPEEDS.length)
                  }
                  onLike={onToggleLike}
                  onToggleFavorite={onToggleFavorite}
                  onOpenEpisodes={(dramaId) => handleOpenEpisodes(dramaId)}
                  onOpenDramaDetail={onOpenDramaDetail}
                  onShare={handleShare}
                  onEnded={goNext}
                  onProgress={(ep, sec) => {
                    saveWatchHistory(ep.drama_id, ep.id, sec).catch(() => {});
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="pointer-events-auto absolute top-1/2 right-3 z-30 hidden -translate-y-1/2 flex-col gap-2 sm:flex">
        <button
          type="button"
          disabled={safeIndex === 0}
          onClick={goPrev}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/15 backdrop-blur-md disabled:opacity-30 hover:bg-black/80"
          aria-label="Previous shot"
        >
          <ChevronUp className="h-5 w-5" />
        </button>
        <button
          type="button"
          disabled={safeIndex >= visibleFeed.length - 1}
          onClick={goNext}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/15 backdrop-blur-md disabled:opacity-30 hover:bg-black/80"
          aria-label="Next shot"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      </div>

      {toast && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#1a1a1d] px-4 py-1.5 text-xs font-bold text-white ring-1 ring-white/15 shadow-xl">
          {toast}
        </div>
      )}

      {currentItem && (
        <EpisodeDrawer
          open={drawerOpen}
          lang={lang}
          drama={drawerDrama}
          episodes={drawerEpisodes}
          currentEpisodeNumber={currentItem.episode_number}
          loading={drawerLoading}
          onSelectEpisode={(ep) => {
            setDrawerOpen(false);
            onJumpToDramaEpisode(ep.drama_id, ep.episode_number);
          }}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </div>
  );
}
