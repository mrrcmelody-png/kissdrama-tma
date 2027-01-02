import { Search } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDramaDetail, recordEpisodeView, saveWatchHistory } from '../lib/api';
import { t } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';
import { markEpisodeWatched } from '../lib/watched';
import type { Drama, Episode, FeedItem, Lang, User } from '../types';
import { CommentsDrawer, prefetchEpisodeComments } from './CommentsDrawer';
import { EpisodeDrawer } from './EpisodeDrawer';
import { VideoSlide } from './VideoSlide';

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2];

interface VerticalPlayerProps {
  feed: FeedItem[];
  activeIndex: number;
  lang: Lang;
  autoPlayNext: boolean;
  loading: boolean;
  isAdmin?: boolean;
  currentUser: User | null;
  resumeTimeSec?: number;
  onChangeIndex: (nextIndex: number) => void;
  onToggleLike: (item: FeedItem, forceLike?: boolean) => void;
  onToggleFavorite: (dramaId: number) => void;
  onOpenDramaDetail: (dramaId: number) => void;
  onOpenCreatorProfile: () => void;
  onJumpToDramaEpisode: (dramaId: number, episodeNumber: number) => void;
  onCommentCountChange: (episodeId: number, totalCount: number) => void;
  onShareItem: (item: FeedItem) => void;
  onOpenSearch: (initialQuery?: string) => void;
  onOpenDiscover: () => void;
}

export function VerticalPlayer({
  feed,
  activeIndex,
  lang,
  autoPlayNext,
  loading,
  isAdmin = false,
  currentUser,
  resumeTimeSec = 0,
  onChangeIndex,
  onToggleLike,
  onToggleFavorite,
  onOpenDramaDetail,
  onOpenCreatorProfile,
  onJumpToDramaEpisode,
  onCommentCountChange,
  onShareItem,
  onOpenSearch,
  onOpenDiscover,
}: VerticalPlayerProps) {
  const strings = t(lang);
  const [feedMode, setFeedMode] = useState<'foryou' | 'following'>('foryou');
  const [speedIdx, setSpeedIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDrama, setDrawerDrama] = useState<Drama | null>(null);
  const [drawerEpisodes, setDrawerEpisodes] = useState<Episode[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [commentsEpisodeId, setCommentsEpisodeId] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewedIdsRef = useRef<Set<number>>(new Set());
  const historySyncedIdsRef = useRef<Set<number>>(new Set());
  const prewarmedUrlsRef = useRef<Set<string>>(new Set());
  const touchStartXRef = useRef<number>(0);
  const touchStartYRef = useRef<number | null>(null);
  const gestureAxisRef = useRef<'x' | 'y' | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const wheelLockRef = useRef<number>(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const heightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );
  const rafIdRef = useRef<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const pendingOffsetRef = useRef<number>(0);
  const dragBaseYRef = useRef<number>(0);
  const visualIndexRef = useRef<number>(0);
  const swipeTargetIndexRef = useRef<number | null>(null);
  const hasMountedTrackRef = useRef<boolean>(false);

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
    markEpisodeWatched(currentItem.id);
    if (!viewedIdsRef.current.has(currentItem.id)) {
      viewedIdsRef.current.add(currentItem.id);
      recordEpisodeView(currentItem.id).catch(() => {});
    }
    if (currentUser && !historySyncedIdsRef.current.has(currentItem.id)) {
      historySyncedIdsRef.current.add(currentItem.id);
      saveWatchHistory(currentItem.drama_id, currentItem.id, 0).catch(() => {
        historySyncedIdsRef.current.delete(currentItem.id);
      });
    }
  }, [currentItem?.id, currentUser?.id]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (drawerOpen || commentsEpisodeId !== null) return;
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
  }, [goNext, goPrev, drawerOpen, commentsEpisodeId]);

  const applyPixelTransform = useCallback(
    (targetIndex: number, offsetPx: number, animate: boolean) => {
      const el = trackRef.current;
      if (!el) return;
      const h =
        containerRef.current?.clientHeight ||
        heightRef.current ||
        window.innerHeight;
      heightRef.current = h;
      el.style.transition = animate
        ? 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      const y = Math.round(-targetIndex * h + offsetPx);
      el.style.transform = `translate3d(0, ${y}px, 0)`;
    },
    [],
  );

  const applyRawY = useCallback((yPx: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = `translate3d(0, ${Math.round(yPx)}px, 0)`;
  }, []);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Keep slide position pixel-locked when WebView resizes (e.g. Telegram expand)
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    heightRef.current = container.clientHeight || window.innerHeight;
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const nextH = entries[0]?.contentRect?.height;
      if (nextH && Math.abs(nextH - heightRef.current) > 1) {
        heightRef.current = nextH;
        applyPixelTransform(safeIndex, 0, false);
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [safeIndex, applyPixelTransform]);

  useLayoutEffect(() => {
    visualIndexRef.current = safeIndex;
    if (swipeTargetIndexRef.current === safeIndex) {
      swipeTargetIndexRef.current = null;
      hasMountedTrackRef.current = true;
      return;
    }
    const shouldAnimate = hasMountedTrackRef.current;
    hasMountedTrackRef.current = true;
    applyPixelTransform(safeIndex, 0, shouldAnimate);
  }, [safeIndex, applyPixelTransform]);

  // Pre-warm upcoming thumbnails, posters, and the next MP4 header chunk after transition settles
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (currentItem?.id) {
        prefetchEpisodeComments(currentItem.id, 'top');
      }
      for (const offset of [1, 2]) {
        const next = visibleFeed[safeIndex + offset];
        if (!next) continue;
        for (const src of [next.thumbnail_url, next.drama_poster_url]) {
          if (src) {
            const img = new Image();
            img.decoding = 'async';
            img.src = src;
          }
        }
      }

      const nextVideo = visibleFeed[safeIndex + 1];
      if (
        nextVideo &&
        nextVideo.stream_type !== 'hls' &&
        nextVideo.video_url.startsWith('https://') &&
        !nextVideo.video_url.toLowerCase().includes('.m3u8') &&
        !prewarmedUrlsRef.current.has(nextVideo.video_url)
      ) {
        prewarmedUrlsRef.current.add(nextVideo.video_url);
        fetch(nextVideo.video_url, {
          headers: { Range: 'bytes=0-262143' },
          mode: 'cors',
          signal: controller.signal,
        }).catch(() => {});
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [safeIndex, visibleFeed]);

  function cancelPendingDragFrame() {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (drawerOpen || commentsEpisodeId !== null) return;
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT') return;
    cancelPendingDragFrame();
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    const h = containerRef.current?.clientHeight || heightRef.current || window.innerHeight;
    heightRef.current = h;
    const el = trackRef.current;
    let liveY = -visualIndexRef.current * h;
    if (el) {
      const transformVal = window.getComputedStyle(el).transform;
      if (transformVal && transformVal !== 'none') {
        try {
          liveY = new DOMMatrix(transformVal).m42;
        } catch {
          // Fallback to resting Y
        }
      }
      el.style.transition = 'none';
      el.style.transform = `translate3d(0, ${Math.round(liveY)}px, 0)`;
    }
    dragBaseYRef.current = liveY;
    visualIndexRef.current = Math.max(
      0,
      Math.min(visibleFeed.length - 1, Math.round(-liveY / h)),
    );
    swipeTargetIndexRef.current = null;
    pendingOffsetRef.current = 0;
    gestureAxisRef.current = null;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartTimeRef.current = performance.now();
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (touchStartYRef.current === null) return;
    const rawDx = e.touches[0].clientX - touchStartXRef.current;
    const rawDelta = e.touches[0].clientY - touchStartYRef.current;

    if (gestureAxisRef.current === null) {
      if (Math.abs(rawDx) < 5 && Math.abs(rawDelta) < 5) return;
      gestureAxisRef.current =
        Math.abs(rawDx) > Math.abs(rawDelta) * 1.15 ? 'x' : 'y';
    }
    if (gestureAxisRef.current === 'x') return;

    const minY = -Math.max(0, visibleFeed.length - 1) * (heightRef.current || 640);
    const desiredY = dragBaseYRef.current + rawDelta;
    let clampedY = desiredY;
    if (desiredY > 0) clampedY = desiredY * 0.25;
    else if (desiredY < minY) clampedY = minY + (desiredY - minY) * 0.25;
    pendingOffsetRef.current = clampedY - dragBaseYRef.current;

    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (touchStartYRef.current !== null) {
          applyRawY(dragBaseYRef.current + pendingOffsetRef.current);
        }
      });
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartYRef.current === null) return;
    cancelPendingDragFrame();
    const axis = gestureAxisRef.current;
    gestureAxisRef.current = null;
    if (axis === 'x') {
      touchStartYRef.current = null;
      return;
    }
    const deltaY = touchStartYRef.current - e.changedTouches[0].clientY;
    const elapsed = Math.max(16, performance.now() - touchStartTimeRef.current);
    touchStartYRef.current = null;

    const h = heightRef.current || 640;
    const threshold = Math.min(54, h * 0.12);
    const velocity = Math.abs(deltaY) / elapsed;
    const isSwipe =
      Math.abs(deltaY) >= threshold || (Math.abs(deltaY) >= 14 && velocity > 0.26);

    const anchorIdx = visualIndexRef.current;
    let targetIdx = anchorIdx;
    if (isSwipe) {
      if (deltaY > 0 && anchorIdx < visibleFeed.length - 1) {
        targetIdx = anchorIdx + 1;
      } else if (deltaY < 0 && anchorIdx > 0) {
        targetIdx = anchorIdx - 1;
      }
    }

    visualIndexRef.current = targetIdx;
    // Run the 210ms GPU glide completely free of React re-renders or video decoder work
    applyPixelTransform(targetIdx, 0, true);

    if (targetIdx !== safeIndex) {
      commitTimerRef.current = window.setTimeout(() => {
        commitTimerRef.current = null;
        swipeTargetIndexRef.current = targetIdx;
        triggerHaptic('light');
        onChangeIndex(targetIdx);
      }, 215);
    }
  }

  function handleTouchCancel() {
    cancelPendingDragFrame();
    gestureAxisRef.current = null;
    touchStartYRef.current = null;
    applyPixelTransform(safeIndex, 0, true);
  }

  function handleWheel(e: React.WheelEvent) {
    const now = Date.now();
    if (now - wheelLockRef.current < 450) return;
    if (Math.abs(e.deltaY) < 28) return;
    wheelLockRef.current = now;
    if (e.deltaY > 0) goNext();
    else goPrev();
  }

  const handleOpenEpisodes = useCallback(async (dramaId: number) => {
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
  }, []);

  const handleCycleSpeed = useCallback(() => {
    setSpeedIdx((prev) => (prev + 1) % PLAYBACK_SPEEDS.length);
  }, []);

  const handleOpenComments = useCallback((ep: FeedItem) => {
    setCommentsEpisodeId(ep.id);
  }, []);

  const handleProgress = useCallback((ep: FeedItem, sec: number) => {
    saveWatchHistory(ep.drama_id, ep.id, sec).catch(() => {});
  }, []);

  const handleShare = useCallback(
    (item: FeedItem) => {
      triggerHaptic('light');
      onShareItem(item);
    },
    [onShareItem],
  );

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
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onWheel={handleWheel}
      className="relative h-full w-full touch-none overflow-hidden bg-black"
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
          onClick={() => onOpenSearch()}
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
          ref={trackRef}
          className="h-full w-full will-change-transform"
          style={{
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          {visibleFeed.map((item, idx) => {
            const isActive = idx === safeIndex;
            const isNext = idx === safeIndex + 1;
            const shouldLoad = isActive || isNext || idx === safeIndex - 1;
            if (!shouldLoad) {
              const showPreview = Math.abs(idx - safeIndex) <= 3;
              const previewSrc =
                showPreview && (item.thumbnail_url || item.drama_poster_url);
              return (
                <div
                  key={item.id}
                  className="flex h-full w-full shrink-0 items-center justify-center bg-black"
                  style={{ contain: 'strict' }}
                >
                  {previewSrc && (
                    <img
                      src={previewSrc}
                      alt=""
                      decoding="async"
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>
              );
            }
            return (
              <div
                key={item.id}
                className="h-full w-full shrink-0"
                style={{ contain: 'strict' }}
              >
                <VideoSlide
                  item={item}
                  lang={lang}
                  isActive={isActive}
                  isNext={isNext}
                  shouldLoad={shouldLoad}
                  isAdmin={isAdmin}
                  playbackRate={PLAYBACK_SPEEDS[speedIdx]}
                  autoPlayNext={autoPlayNext}
                  initialTimeSec={isActive ? resumeTimeSec : 0}
                  onCycleSpeed={handleCycleSpeed}
                  onLike={onToggleLike}
                  onToggleFavorite={onToggleFavorite}
                  onOpenEpisodes={handleOpenEpisodes}
                  onOpenComments={handleOpenComments}
                  onOpenDramaDetail={onOpenDramaDetail}
                  onOpenCreatorProfile={onOpenCreatorProfile}
                  onShare={handleShare}
                  onEnded={goNext}
                  onProgress={handleProgress}
                />
              </div>
            );
          })}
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

      <CommentsDrawer
        open={commentsEpisodeId !== null}
        episodeId={commentsEpisodeId}
        initialCount={currentItem?.comments_count ?? 0}
        searchLabel={(currentItem?.search_tag || '').trim()}
        lang={lang}
        currentUser={currentUser}
        onClose={() => setCommentsEpisodeId(null)}
        onSearchTopic={(q) => {
          setCommentsEpisodeId(null);
          onOpenSearch(q);
        }}
        onCountChange={onCommentCountChange}
      />
    </div>
  );
}
