import { RefreshCw, Search } from 'lucide-react';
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
  onRefreshFeed?: () => void;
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
  onRefreshFeed,
}: VerticalPlayerProps) {
  const strings = t(lang);
  const [feedMode, setFeedMode] = useState<'foryou' | 'following'>('foryou');
  const [speedIdx, setSpeedIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDrama, setDrawerDrama] = useState<Drama | null>(null);
  const [drawerEpisodes, setDrawerEpisodes] = useState<Episode[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [commentsEpisodeId, setCommentsEpisodeId] = useState<number | null>(null);
  const [refreshingTop, setRefreshingTop] = useState(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const pullPillRef = useRef<HTMLDivElement | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const viewedIdsRef = useRef<Set<number>>(new Set());
  const historySyncedIdsRef = useRef<Set<number>>(new Set());
  const prewarmedUrlsRef = useRef<Set<string>>(new Set());
  const scrollSettleTimerRef = useRef<number | null>(null);
  const scrollSourceRef = useRef<boolean>(false);
  const hasMountedRef = useRef<boolean>(false);
  const safeIndexRef = useRef<number>(0);
  const isTouchingRef = useRef<boolean>(false);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartScreenYRef = useRef<number>(0);
  const touchStartXRef = useRef<number>(0);
  const touchStartScrollTopRef = useRef<number>(0);
  const maxPullPxRef = useRef<number>(0);
  const pullHideTimerRef = useRef<number | null>(null);

  const visibleFeed =
    feedMode === 'following'
      ? feed.filter((item) => item.is_favorite_drama)
      : feed;
  const safeIndex = Math.min(activeIndex, Math.max(0, visibleFeed.length - 1));
  safeIndexRef.current = safeIndex;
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

  const commitSettledScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const h = el.clientHeight;
    if (!h || visibleFeed.length === 0) return;
    const nextIdx = Math.max(
      0,
      Math.min(visibleFeed.length - 1, Math.round(el.scrollTop / h)),
    );
    if (nextIdx !== safeIndexRef.current) {
      scrollSourceRef.current = true;
      triggerHaptic('light');
      onChangeIndex(nextIdx);
    }
  }, [visibleFeed.length, onChangeIndex]);

  // Native scrollend event (iOS 17.4+, Android Chrome) + debounced fallback
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScrollEnd = () => {
      if (scrollSettleTimerRef.current !== null) {
        window.clearTimeout(scrollSettleTimerRef.current);
        scrollSettleTimerRef.current = null;
      }
      commitSettledScroll();
    };
    el.addEventListener('scrollend', onScrollEnd);
    return () => {
      el.removeEventListener('scrollend', onScrollEnd);
      if (scrollSettleTimerRef.current !== null) {
        window.clearTimeout(scrollSettleTimerRef.current);
        scrollSettleTimerRef.current = null;
      }
    };
  }, [commitSettledScroll]);

  function handleScroll() {
    if (scrollSettleTimerRef.current !== null) {
      window.clearTimeout(scrollSettleTimerRef.current);
      scrollSettleTimerRef.current = null;
    }
    const el = scrollerRef.current;
    if (el) {
      const h = el.clientHeight;
      if (h > 0) {
        const nearest = Math.max(
          0,
          Math.min(visibleFeed.length - 1, Math.round(el.scrollTop / h)),
        );
        const dist = Math.abs(el.scrollTop - nearest * h);
        // Switch active slide immediately once momentum snap brings it >=68% into view for 0ms start
        const threshold = isTouchingRef.current ? 6 : h * 0.32;
        if (dist <= threshold && nearest !== safeIndexRef.current) {
          commitSettledScroll();
          return;
        }
      }
    }
    scrollSettleTimerRef.current = window.setTimeout(() => {
      scrollSettleTimerRef.current = null;
      commitSettledScroll();
    }, 32);
  }

  function triggerTopRefresh() {
    triggerHaptic('medium');
    setRefreshingTop(true);
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    onRefreshFeed?.();
    refreshTimerRef.current = window.setTimeout(() => {
      setRefreshingTop(false);
      refreshTimerRef.current = null;
    }, 550);
  }

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      if (pullHideTimerRef.current !== null) {
        window.clearTimeout(pullHideTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const pill = pullPillRef.current;
    if (!pill) return;
    if (refreshingTop) {
      pill.style.visibility = 'visible';
      pill.style.opacity = '1';
      pill.style.transform = 'translate3d(-50%, 8px, 0) scale(1)';
    } else if (!isTouchingRef.current) {
      pill.style.opacity = '0';
      pill.style.visibility = 'hidden';
      pill.style.transform = 'translate3d(-50%, -8px, 0) scale(0.85)';
    }
  }, [refreshingTop]);

  function updatePullIndicator(offsetPx: number) {
    const pill = pullPillRef.current;
    if (!pill) return;
    if (pullHideTimerRef.current !== null) {
      window.clearTimeout(pullHideTimerRef.current);
      pullHideTimerRef.current = null;
    }
    if (offsetPx <= 4) {
      if (!refreshingTop) {
        pill.style.opacity = '0';
        pill.style.visibility = 'hidden';
        pill.style.transform = 'translate3d(-50%, -8px, 0) scale(0.85)';
      }
      return;
    }
    const clamped = Math.min(72, offsetPx);
    pill.style.visibility = 'visible';
    pill.style.opacity = String(Math.min(1, clamped / 26));
    pill.style.transform = `translate3d(-50%, ${Math.round(clamped * 0.3)}px, 0) scale(${clamped >= 26 ? 1 : 0.92})`;
    // Auto-clear safety timer if iOS swallows touchend
    pullHideTimerRef.current = window.setTimeout(() => {
      pullHideTimerRef.current = null;
      if (!isTouchingRef.current && pullPillRef.current) {
        pullPillRef.current.style.opacity = '0';
        pullPillRef.current.style.visibility = 'hidden';
        pullPillRef.current.style.transform = 'translate3d(-50%, -8px, 0) scale(0.85)';
      }
    }, 1200);
  }

  function handleScrollerTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    isTouchingRef.current = true;
    maxPullPxRef.current = 0;
    if (drawerOpen || commentsEpisodeId !== null) return;
    const el = scrollerRef.current;
    if (!el || e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartScreenYRef.current = e.touches[0].screenY;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartScrollTopRef.current = el.scrollTop;
  }

  function handleScrollerTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (
      touchStartYRef.current === null ||
      drawerOpen ||
      commentsEpisodeId !== null ||
      safeIndexRef.current !== 0 ||
      e.touches.length !== 1
    ) {
      return;
    }
    const el = scrollerRef.current;
    if (!el || el.scrollTop > 6) {
      updatePullIndicator(0);
      return;
    }
    const clientDy = e.touches[0].clientY - touchStartYRef.current;
    const screenDy = e.touches[0].screenY - touchStartScreenYRef.current;
    const dy = Math.max(clientDy, screenDy);
    const dx = e.touches[0].clientX - touchStartXRef.current;
    if (dy > 6 && Math.abs(dy) > Math.abs(dx) * 1.1) {
      maxPullPxRef.current = Math.max(maxPullPxRef.current, dy);
      updatePullIndicator(dy * 0.75);
    } else {
      updatePullIndicator(0);
    }
  }

  function finishScrollerTouch(
    changedTouch: React.Touch | undefined,
    isCancel = false,
  ) {
    isTouchingRef.current = false;
    updatePullIndicator(0);
    const startY = touchStartYRef.current;
    const startScreenY = touchStartScreenYRef.current;
    const maxPull = maxPullPxRef.current;
    touchStartYRef.current = null;
    maxPullPxRef.current = 0;

    if (startY === null || drawerOpen || commentsEpisodeId !== null) return;
    const el = scrollerRef.current;
    if (!el || visibleFeed.length <= 1) return;

    const clientDy = changedTouch ? changedTouch.clientY - startY : maxPull;
    const screenDy = changedTouch ? changedTouch.screenY - startScreenY : maxPull;
    const dy = changedTouch ? Math.max(clientDy, screenDy) : maxPull;
    const dx = changedTouch ? changedTouch.clientX - touchStartXRef.current : 0;

    // Pull DOWN on the very first video (including iOS negative overscroll or Telegram sheet drag)
    const atTopBoundary = touchStartScrollTopRef.current <= 6 && el.scrollTop <= 6;
    if (
      atTopBoundary &&
      safeIndexRef.current === 0 &&
      (maxPull >= 26 || (dy >= 26 && Math.abs(dy) > Math.abs(dx) * 1.1))
    ) {
      triggerTopRefresh();
      return;
    }

    if (isCancel || !changedTouch) return;

    // Pull UP past the last video -> Refresh to fresh random feed
    const atBottomBoundary = Math.abs(el.scrollTop - touchStartScrollTopRef.current) <= 6;
    if (
      atBottomBoundary &&
      clientDy <= -44 &&
      Math.abs(clientDy) > Math.abs(dx) * 1.15 &&
      safeIndexRef.current >= visibleFeed.length - 1
    ) {
      triggerTopRefresh();
      return;
    }

    // Also kick off playback immediately if flick momentum already crossed 65% of the next slide
    const h = el.clientHeight;
    if (h > 0) {
      const nearest = Math.max(
        0,
        Math.min(visibleFeed.length - 1, Math.round(el.scrollTop / h)),
      );
      if (
        nearest !== safeIndexRef.current &&
        Math.abs(el.scrollTop - nearest * h) <= h * 0.35
      ) {
        commitSettledScroll();
      }
    }
  }

  // Sync scrollTop only when index changed programmatically (never fight native momentum)
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (scrollSourceRef.current) {
      scrollSourceRef.current = false;
      hasMountedRef.current = true;
      return;
    }
    const h = el.clientHeight || window.innerHeight;
    const targetTop = safeIndex * h;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      const isAdjacentHop = Math.abs(el.scrollTop - targetTop) <= h * 1.5;
      el.scrollTo({
        top: targetTop,
        behavior: hasMountedRef.current && isAdjacentHop ? 'smooth' : 'auto',
      });
    }
    hasMountedRef.current = true;
  }, [safeIndex, visibleFeed.length]);

  // Re-lock active slide position if WebView height changes (e.g. Telegram expand/fullscreen)
  const hasCurrentItem = Boolean(currentItem);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let prevH = el.clientHeight || window.innerHeight;
    const ro = new ResizeObserver((entries) => {
      const nextH = entries[0]?.contentRect?.height;
      if (nextH && Math.abs(nextH - prevH) > 1) {
        prevH = nextH;
        el.scrollTop = safeIndexRef.current * nextH;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasCurrentItem]);

  // Pre-warm upcoming thumbnails, posters, comments, and next MP4 header chunk when settled
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (currentItem?.id) {
        prefetchEpisodeComments(currentItem.id, 'top');
      }
      for (const offset of [1, 2, 3]) {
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

      // Pre-warm slide +2 header chunk cleanly (slides -1 and +1 already pre-buffer via <video preload="auto">)
      const lookaheadVideo = visibleFeed[safeIndex + 2];
      if (
        lookaheadVideo &&
        lookaheadVideo.stream_type !== 'hls' &&
        lookaheadVideo.video_url.startsWith('https://') &&
        !lookaheadVideo.video_url.toLowerCase().includes('.m3u8') &&
        !prewarmedUrlsRef.current.has(lookaheadVideo.video_url)
      ) {
        prewarmedUrlsRef.current.add(lookaheadVideo.video_url);
        fetch(lookaheadVideo.video_url, {
          headers: { Range: 'bytes=0-262143' },
          mode: 'cors',
          signal: controller.signal,
        }).catch(() => {});
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [safeIndex, visibleFeed, currentItem?.id]);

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
    <div className="relative h-full w-full overflow-hidden bg-black">
      {/* TikTok-style Top Tab Bar: Discover | Following | For You + Search */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3 pb-2 safe-top">
        <div className="w-8" />

        <div className="pointer-events-auto flex items-center gap-5 text-[15px] font-bold">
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
              if (feedMode === 'foryou') {
                triggerTopRefresh();
              } else {
                setFeedMode('foryou');
                onChangeIndex(0);
              }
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
          className="pointer-events-auto flex h-8 w-8 items-center justify-center text-white drop-shadow active:scale-90"
          aria-label="Search"
        >
          <Search className="h-5 w-5" />
        </button>
      </div>

      {/* Pull-to-Refresh indicator positioned cleanly below Telegram Fullscreen/safe-top bar */}
      <div
        ref={pullPillRef}
        style={{
          top: 'calc(3rem + var(--app-safe-top, env(safe-area-inset-top, 0px)))',
          opacity: refreshingTop ? 1 : 0,
          visibility: refreshingTop ? 'visible' : 'hidden',
          transform: refreshingTop
            ? 'translate3d(-50%, 8px, 0) scale(1)'
            : 'translate3d(-50%, -8px, 0) scale(0.85)',
        }}
        className="pointer-events-none absolute left-1/2 z-40 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-black/80 px-3.5 py-1.5 text-[11px] font-bold text-white shadow-lg ring-1 ring-white/20 backdrop-blur-md transition-[opacity,transform] duration-200"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${refreshingTop ? 'animate-spin text-[#25F4EE]' : ''}`} />
        <span>
          {refreshingTop
            ? lang === 'km'
              ? 'កំពុងប្ដូរ Video ថ្មី...'
              : 'Refreshing...'
            : lang === 'km'
              ? 'ទាញដើម្បីប្ដូរ Video ថ្មី'
              : 'Pull to refresh'}
        </span>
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
          ref={scrollerRef}
          onScroll={handleScroll}
          onTouchStart={handleScrollerTouchStart}
          onTouchMove={handleScrollerTouchMove}
          onTouchEnd={(e) => finishScrollerTouch(e.changedTouches[0], false)}
          onTouchCancel={(e) => finishScrollerTouch(e.changedTouches[0], true)}
          className="h-full w-full snap-y snap-mandatory overflow-y-auto bg-black no-scrollbar"
          style={{
            overscrollBehaviorY: 'contain',
            touchAction: drawerOpen || commentsEpisodeId !== null ? 'none' : 'pan-y',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {visibleFeed.map((item, idx) => {
            const isActive = idx === safeIndex;
            const isNext = idx === safeIndex + 1;
            const isPrev = idx === safeIndex - 1;
            const shouldRenderSlide = Math.abs(idx - safeIndex) <= 2;
            const showPreview = !shouldRenderSlide && Math.abs(idx - safeIndex) <= 4;
            const previewSrc =
              showPreview && (item.thumbnail_url || item.drama_poster_url);

            return (
              <div
                key={item.id}
                className="h-full w-full shrink-0 snap-start snap-always bg-black"
                style={{ contain: 'strict' }}
              >
                {shouldRenderSlide ? (
                  <VideoSlide
                    item={item}
                    lang={lang}
                    isActive={isActive}
                    isNext={isNext}
                    isPrev={isPrev}
                    shouldLoad={shouldRenderSlide}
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
                ) : previewSrc ? (
                  <img
                    src={previewSrc}
                    alt=""
                    decoding="async"
                    className="h-full w-full object-contain"
                  />
                ) : null}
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
