import type Hls from 'hls.js';
import { Check, Film, Heart, Images, Pause, Play, Plus } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  formatCount,
  getDisplayEpisodeComments,
  getDisplayEpisodeLikes,
  getDisplayEpisodeShares,
  t,
} from '../lib/i18n';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import type { AdminProfile, FeedItem, Lang, User } from '../types';
import { FloatingTelegramAd } from './FloatingTelegramAd';

function unlockGlobalAudioContext() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const win = window as unknown as { __kdAudioCtx?: AudioContext };
    if (!win.__kdAudioCtx) {
      win.__kdAudioCtx = new AudioCtx();
    }
    if (win.__kdAudioCtx.state === 'suspended') {
      win.__kdAudioCtx.resume().catch(() => {});
    }
  } catch {
    // Ignore AudioContext restrictions
  }
}

function bindAudioUnlockHandlers(tryUnlock: () => void): () => void {
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener('touchstart', tryUnlock, opts);
  window.addEventListener('pointerdown', tryUnlock, opts);
  window.addEventListener('touchend', tryUnlock, opts);
  window.addEventListener('pointerup', tryUnlock, opts);
  window.addEventListener('click', tryUnlock, opts);
  window.addEventListener('keydown', tryUnlock, true);
  return () => {
    window.removeEventListener('touchstart', tryUnlock, opts);
    window.removeEventListener('pointerdown', tryUnlock, opts);
    window.removeEventListener('touchend', tryUnlock, opts);
    window.removeEventListener('pointerup', tryUnlock, opts);
    window.removeEventListener('click', tryUnlock, opts);
    window.removeEventListener('keydown', tryUnlock, true);
  };
}

interface VideoSlideProps {
  item: FeedItem;
  lang: Lang;
  isActive: boolean;
  isNext?: boolean;
  isPrev?: boolean;
  shouldLoad: boolean;
  miniStage?: boolean;
  isAdmin?: boolean;
  currentUser?: User | null;
  adminProfile?: AdminProfile | null;
  playbackRate: number;
  autoPlayNext: boolean;
  initialTimeSec?: number;
  onCycleSpeed: () => void;
  onLike: (item: FeedItem, forceLike?: boolean) => void;
  onToggleFavorite: (dramaId: number) => void;
  onOpenEpisodes: (dramaId: number, currentEpNumber: number) => void;
  onOpenComments: (item: FeedItem) => void;
  onOpenDramaDetail: (dramaId: number) => void;
  onOpenCreatorProfile: () => void;
  onShare: (item: FeedItem) => void;
  onEnded: () => void;
  onProgress: (item: FeedItem, seconds: number) => void;
}

export const VideoSlide = memo(function VideoSlide({
  item,
  lang,
  isActive,
  isNext = false,
  isPrev = false,
  shouldLoad,
  miniStage = false,
  currentUser,
  adminProfile,
  playbackRate,
  autoPlayNext,
  initialTimeSec = 0,
  onCycleSpeed,
  onLike,
  onToggleFavorite,
  onOpenComments,
  onOpenDramaDetail,
  onOpenCreatorProfile,
  onShare,
  onEnded,
  onProgress,
}: VideoSlideProps) {
  const strings = t(lang);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const bufferingTimerRef = useRef<number | null>(null);
  const mainUnlockCleanupRef = useRef<(() => void) | null>(null);
  const lastTapRef = useRef<number>(0);
  const lastUnlockAtRef = useRef<number>(0);
  const lastSavedSecRef = useRef<number>(0);
  const appliedInitialSeekRef = useRef<boolean>(false);
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const primedRef = useRef<boolean>(false);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const durationRef = useRef<number>(item.duration_sec || 60);

  const [paused, setPaused] = useState(false);
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [duration, setDuration] = useState(item.duration_sec || 60);
  const [centerFlash, setCenterFlash] = useState<'play' | 'pause' | null>(null);
  const [hearts, setHearts] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const isNearActive = isActive || isNext || isPrev;
  const [neighborPreloadReady, setNeighborPreloadReady] = useState(isActive);
  const wasMountedRef = useRef<boolean>(isActive);

  // TikTok Photo & Mixed Video+Photo horizontal carousel state
  const photos = item.photo_urls && item.photo_urls.length > 0 ? item.photo_urls : [];
  const isPhotoPost = photos.length > 0 || item.stream_type === 'photo';
  const hasMixedVideo = isPhotoPost && photos.some((u) => isVideoUrl(u));
  const bgAudioUrl = isPhotoPost ? (item.audio_url || '').trim() : '';
  const shouldMountVideo =
    !isPhotoPost && (isActive || (isNearActive && neighborPreloadReady));
  if (shouldMountVideo) {
    wasMountedRef.current = true;
  } else if (!isNearActive) {
    wasMountedRef.current = false;
  }

  useEffect(() => {
    if (isPhotoPost) {
      setNeighborPreloadReady(false);
      return;
    }
    if (isActive || (isNearActive && wasMountedRef.current)) {
      setNeighborPreloadReady(true);
      return;
    }
    if (!isNearActive) {
      setNeighborPreloadReady(false);
      return;
    }
    const timer = window.setTimeout(() => setNeighborPreloadReady(true), 120);
    return () => window.clearTimeout(timer);
  }, [isNearActive, isActive, isPhotoPost]);
  const [photoIndex, setPhotoIndex] = useState(0);
  const currentSlideUrl = isPhotoPost ? photos[photoIndex] || '' : '';
  const currentSlideIsVideo = isPhotoPost && isVideoUrl(currentSlideUrl);
  const photoStageRef = useRef<HTMLDivElement | null>(null);
  const photoTrackRef = useRef<HTMLDivElement | null>(null);
  const photoStartXRef = useRef<number | null>(null);
  const photoStartYRef = useRef<number>(0);
  const photoStartTimeRef = useRef<number>(0);
  const photoAxisRef = useRef<'x' | 'y' | null>(null);
  const photoOffsetRef = useRef<number>(0);
  const photoRafRef = useRef<number | null>(null);

  useEffect(() => {
    setPhotoIndex(0);
  }, [item.id]);

  useEffect(() => {
    if (isPhotoPost && (currentSlideIsVideo || bgAudioUrl)) {
      setPaused(false);
    }
  }, [isPhotoPost, photoIndex, isActive, currentSlideIsVideo, bgAudioUrl]);

  const applyPhotoTransform = useCallback(
    (targetIdx: number, offsetPx: number, animate: boolean) => {
      const el = photoTrackRef.current;
      const stage = photoStageRef.current;
      if (!el || !stage) return;
      const w = stage.clientWidth || window.innerWidth;
      el.style.transition = animate
        ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)'
        : 'none';
      el.style.transform = `translate3d(${Math.round(-targetIdx * w + offsetPx)}px, 0, 0)`;
    },
    [],
  );

  useLayoutEffect(() => {
    if (!isPhotoPost) return;
    applyPhotoTransform(photoIndex, 0, true);
  }, [isPhotoPost, photoIndex, applyPhotoTransform]);

  // Preload adjacent images in the carousel
  useEffect(() => {
    if (!isPhotoPost || !shouldLoad) return;
    for (const offset of [-1, 1, 2]) {
      const src = photos[photoIndex + offset];
      if (src && !isVideoUrl(src)) {
        const img = new Image();
        img.src = src;
      }
    }
  }, [isPhotoPost, shouldLoad, photoIndex, photos]);

  useEffect(() => {
    const video = videoRef.current;
    if (!shouldMountVideo || !video) {
      setPaused(false);
      setBuffering(false);
      setHasFrame(false);
      setVideoError(false);
      return;
    }

    let cancelled = false;
    setVideoError(false);
    setHasFrame(false);
    appliedInitialSeekRef.current = false;
    primedRef.current = false;

    const isHls =
      item.stream_type === 'hls' || item.video_url.toLowerCase().includes('.m3u8');

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHls) {
      import('hls.js')
        .then(({ default: HlsModule }) => {
          if (cancelled || !videoRef.current) return;
          if (HlsModule.isSupported()) {
            const hls = new HlsModule({
              enableWorker: true,
              lowLatencyMode: false,
              startLevel: -1,
              capLevelToPlayerSize: true,
              maxBufferLength: 12,
              maxMaxBufferLength: 24,
              backBufferLength: 10,
            });
            hlsRef.current = hls;
            hls.loadSource(item.video_url);
            hls.attachMedia(videoRef.current);
            hls.on(HlsModule.Events.ERROR, (_evt, data) => {
              if (data.fatal) {
                setVideoError(true);
              }
            });
          } else {
            videoRef.current.src = item.video_url;
          }
        })
        .catch(() => {
          if (!cancelled) setVideoError(true);
        });
    } else {
      video.src = item.video_url;
    }

    return () => {
      cancelled = true;
      if (bufferingTimerRef.current) {
        window.clearTimeout(bufferingTimerRef.current);
        bufferingTimerRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [shouldMountVideo, item.video_url, item.stream_type]);

  useEffect(() => {
    const video = videoRef.current;
    if (!shouldMountVideo || !video) return;

    let cancelled = false;
    mainUnlockCleanupRef.current?.();
    mainUnlockCleanupRef.current = null;
    video.playbackRate = playbackRate;

    const armMainUnlock = () => {
      if (cancelled || mainUnlockCleanupRef.current) return;
      const tryUnlock = () => {
        const v = videoRef.current;
        if (cancelled || !v || !isActiveRef.current) return;
        unlockGlobalAudioContext();
        lastUnlockAtRef.current = Date.now();
        v.muted = false;
        v.volume = 1;
        const p = v.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            window.setTimeout(() => {
              if (cancelled || !videoRef.current) return;
              if (!videoRef.current.muted && !videoRef.current.paused) {
                lastUnlockAtRef.current = Date.now();
                setAutoplayMuted(false);
                setPaused(false);
                mainUnlockCleanupRef.current?.();
                mainUnlockCleanupRef.current = null;
              } else {
                videoRef.current.muted = true;
                setAutoplayMuted(true);
              }
            }, 60);
          }).catch(() => {
            if (!cancelled) {
              v.muted = true;
              setAutoplayMuted(true);
            }
          });
        }
      };
      mainUnlockCleanupRef.current = bindAudioUnlockHandlers(tryUnlock);
    };

    if (isActive) {
      video.muted = false;
      video.volume = 1;
      setPaused(false);
      setAutoplayMuted(false);
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise
          .then(() => {
            if (cancelled || !videoRef.current) return;
            if (videoRef.current.muted) {
              setAutoplayMuted(true);
              armMainUnlock();
            } else {
              setAutoplayMuted(false);
            }
          })
          .catch(() => {
            if (cancelled) return;
            video.muted = true;
            setAutoplayMuted(true);
            video.play().catch(() => setPaused(true));
            armMainUnlock();
          });
      }
    } else {
      video.muted = true;
      setAutoplayMuted(false);
      video.pause();
      setBuffering(false);
    }

    return () => {
      cancelled = true;
      mainUnlockCleanupRef.current?.();
      mainUnlockCleanupRef.current = null;
    };
  }, [isActive, shouldMountVideo]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!isActive || !bgAudioUrl || !audio || currentSlideIsVideo) {
      if (audio) {
        audio.pause();
      }
      return;
    }

    let cancelled = false;
    let removeUnlockListener: (() => void) | null = null;
    audio.muted = false;
    setPaused(false);
    setAutoplayMuted(false);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (cancelled) return;
        setAutoplayMuted(true);
        const tryUnlock = () => {
          const a = audioRef.current;
          if (cancelled || !a || currentSlideIsVideo || !isActiveRef.current) return;
          unlockGlobalAudioContext();
          lastUnlockAtRef.current = Date.now();
          a.muted = false;
          const p = a.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (!cancelled) {
                lastUnlockAtRef.current = Date.now();
                setAutoplayMuted(false);
                removeUnlockListener?.();
                removeUnlockListener = null;
              }
            }).catch(() => {});
          }
        };
        removeUnlockListener = bindAudioUnlockHandlers(tryUnlock);
      });
    }

    return () => {
      cancelled = true;
      removeUnlockListener?.();
      audio.pause();
      if (!isActive) {
        audio.currentTime = 0;
      }
    };
  }, [isActive, bgAudioUrl, currentSlideIsVideo]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  function flashState(nextPaused: boolean) {
    setCenterFlash(nextPaused ? 'pause' : 'play');
    window.setTimeout(() => setCenterFlash(null), 550);
  }

  function togglePlay() {
    const justUnlockedAudio = Date.now() - lastUnlockAtRef.current < 1000;

    if (isPhotoPost && currentSlideIsVideo) {
      if (autoplayMuted || justUnlockedAudio) {
        setAutoplayMuted(false);
        setPaused(false);
        return;
      }
      const nextPaused = !paused;
      setPaused(nextPaused);
      flashState(nextPaused);
      return;
    }

    if (bgAudioUrl) {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused || audio.muted || autoplayMuted || justUnlockedAudio) {
        const wasPaused = audio.paused;
        audio.muted = false;
        audio.play().catch(() => {});
        setAutoplayMuted(false);
        setPaused(false);
        if (wasPaused) flashState(false);
      } else {
        audio.pause();
        setPaused(true);
        flashState(true);
      }
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    if ((video.muted || autoplayMuted || justUnlockedAudio) && !video.paused) {
      video.muted = false;
      video.volume = 1;
      video.play().catch(() => {});
      setAutoplayMuted(false);
      return;
    }
    if (video.paused) {
      video.muted = false;
      video.volume = 1;
      video.play().catch(() => {});
      setAutoplayMuted(false);
      setPaused(false);
      flashState(false);
    } else {
      video.pause();
      setPaused(true);
      flashState(true);
    }
  }

  function handleSurfaceTap(e: React.MouseEvent<HTMLDivElement>) {
    const now = Date.now();
    const delta = now - lastTapRef.current;

    if (delta < 240) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const heartId = now + Math.random();
      setHearts((prev) => [
        ...prev,
        { id: heartId, x: e.clientX - rect.left, y: e.clientY - rect.top },
      ]);
      window.setTimeout(() => {
        setHearts((prev) => prev.filter((h) => h.id !== heartId));
      }, 780);
      if (!item.is_liked) {
        onLike(item, true);
      }
      lastTapRef.current = 0;
      return;
    }

    lastTapRef.current = now;
    if (isPhotoPost && !bgAudioUrl && !currentSlideIsVideo) return;
    tapTimerRef.current = window.setTimeout(() => {
      togglePlay();
      tapTimerRef.current = null;
    }, 240);
  }

  const [swipeEndHint, setSwipeEndHint] = useState(false);

  function handlePhotoTouchStart(e: React.TouchEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT') return;
    if (photoRafRef.current !== null) {
      cancelAnimationFrame(photoRafRef.current);
      photoRafRef.current = null;
    }
    photoStartXRef.current = e.touches[0].clientX;
    photoStartYRef.current = e.touches[0].clientY;
    photoStartTimeRef.current = Date.now();
    photoAxisRef.current = null;
    photoOffsetRef.current = 0;
    setSwipeEndHint(false);
  }

  function handlePhotoTouchMove(e: React.TouchEvent) {
    if (photoStartXRef.current === null) return;
    const dx = e.touches[0].clientX - photoStartXRef.current;
    const dy = e.touches[0].clientY - photoStartYRef.current;
    if (photoAxisRef.current === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      photoAxisRef.current = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'x' : 'y';
    }
    if (photoAxisRef.current !== 'x') return;

    if (!isPhotoPost) {
      setSwipeEndHint(Math.abs(dx) > 18);
      return;
    }

    const atLeft = photoIndex === 0 && dx > 0;
    const atRight = photoIndex >= photos.length - 1 && dx < 0;
    setSwipeEndHint(atRight && dx < -20);
    photoOffsetRef.current = atLeft || atRight ? dx * 0.35 : dx;
    if (photoRafRef.current === null) {
      photoRafRef.current = requestAnimationFrame(() => {
        photoRafRef.current = null;
        if (photoStartXRef.current !== null) {
          applyPhotoTransform(photoIndex, photoOffsetRef.current, false);
        }
      });
    }
  }

  function handlePhotoTouchEnd(e: React.TouchEvent) {
    if (photoStartXRef.current === null) return;
    if (photoRafRef.current !== null) {
      cancelAnimationFrame(photoRafRef.current);
      photoRafRef.current = null;
    }
    const axis = photoAxisRef.current;
    const dx = photoStartXRef.current - e.changedTouches[0].clientX;
    const elapsed = Date.now() - photoStartTimeRef.current;
    photoStartXRef.current = null;
    photoAxisRef.current = null;
    setSwipeEndHint(false);

    if (axis !== 'x') {
      if (isPhotoPost) applyPhotoTransform(photoIndex, 0, true);
      return;
    }

    const w = photoStageRef.current?.clientWidth || 320;
    const isSwipe = Math.abs(dx) >= Math.min(52, w * 0.14) || (Math.abs(dx) >= 20 && elapsed < 240);

    if (!isPhotoPost) {
      if (isSwipe) {
        onOpenCreatorProfile();
      }
      return;
    }

    if (isSwipe && dx > 0) {
      if (photoIndex < photos.length - 1) {
        const next = photoIndex + 1;
        applyPhotoTransform(next, 0, true);
        setPhotoIndex(next);
      } else {
        // Swiped past the last photo -> smoothly open Admin Profile!
        applyPhotoTransform(photoIndex, 0, true);
        onOpenCreatorProfile();
      }
    } else if (isSwipe && dx < 0 && photoIndex > 0) {
      const prev = photoIndex - 1;
      applyPhotoTransform(prev, 0, true);
      setPhotoIndex(prev);
    } else {
      applyPhotoTransform(photoIndex, 0, true);
    }
  }

  function handleScrub(e: React.ChangeEvent<HTMLInputElement>) {
    const nextTime = Number(e.target.value);
    if (videoRef.current && Number.isFinite(nextTime)) {
      videoRef.current.currentTime = nextTime;
      if (timeTextRef.current) {
        timeTextRef.current.textContent = `${formatTime(nextTime)} / ${formatTime(durationRef.current)}`;
      }
    }
  }

  const dramaTitle = lang === 'km' ? item.drama_title_km : item.drama_title_en;
  const epTitle = (lang === 'km' ? item.title_km : item.title_en).trim();
  const caption = (lang === 'km' ? item.caption_km : item.caption_en).trim();
  const safeImageThumb = getFirstImageUrl(item);
  const avatarSrc = safeImageThumb || '/posters/admin-avatar.jpg';
  const carouselBackdropSrc =
    isPhotoPost && currentSlideUrl && !isVideoUrl(currentSlideUrl)
      ? currentSlideUrl
      : safeImageThumb;
  const rawAuthor = (item.author_name || '').trim();
  const rawAuthorPhoto = (item.author_photo_url || '').trim();
  const firstAuthorGlyph = Array.from(rawAuthor)[0] || '';
  const showAuthorInitialBadge =
    !rawAuthorPhoto && /^[A-Za-z0-9]$/.test(firstAuthorGlyph);
  const isGenericContainer =
    item.drama_slug === 'linfafa-vip8-drops' ||
    dramaTitle.includes('LinFafa VIP8');
  const displayHeading =
    rawAuthor || (isGenericContainer ? epTitle || dramaTitle : dramaTitle);
  const showEp = item.show_ep_label !== false;
  const hasSecondaryCaption =
    rawAuthor
      ? Boolean(caption || epTitle)
      : isGenericContainer
        ? Boolean(caption && caption !== epTitle)
        : Boolean(showEp || epTitle || caption);

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  };

  const clearBuffering = () => {
    if (bufferingTimerRef.current) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setBuffering(false);
  };

  return (
    <div
      ref={photoStageRef}
      onTouchStart={handlePhotoTouchStart}
      onTouchMove={handlePhotoTouchMove}
      onTouchEnd={handlePhotoTouchEnd}
      className="relative h-full w-full overflow-hidden bg-black select-none"
      style={{ touchAction: 'pan-y' }}
    >
      <div
        className={`relative w-full transition-all duration-200 ease-out ${
          miniStage
            ? 'h-[32dvh] pt-[calc(0.35rem+var(--app-safe-top,env(safe-area-inset-top,0px)))] pb-2'
            : 'h-full'
        }`}
      >
      {isPhotoPost ? (
        <>
          {isActive && bgAudioUrl && (
            <audio
              ref={audioRef}
              src={bgAudioUrl}
              loop
              playsInline
              preload="auto"
              className="hidden"
            />
          )}

          {/* Subtle ambient backdrop behind slide (active only to avoid offscreen GPU blur cost) */}
          {isActive && !miniStage && carouselBackdropSrc && (
            <img
              src={carouselBackdropSrc}
              alt=""
              decoding="async"
              className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-110 object-cover opacity-30 blur-xl"
            />
          )}

          {/* Top-right 5 / 7 Counter Badge */}
          {!miniStage && photos.length > 1 && (
            <div className="pointer-events-none absolute top-16 right-3.5 z-30 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-bold tracking-tight text-white">
              {photoIndex + 1} / {photos.length}
            </div>
          )}

          {/* Horizontal Swipeable Photo & Mixed Video Track */}
          <div
            ref={photoTrackRef}
            className="relative z-10 flex h-full w-full will-change-transform"
          >
            {photos.map((url, idx) => {
              const slideIsVideo = isVideoUrl(url);
              const slideMounted = shouldLoad && Math.abs(idx - photoIndex) <= 1;
              const slideActive = isActive && idx === photoIndex;
              return (
                <div
                  key={`${url}-${idx}`}
                  className="flex h-full w-full shrink-0 items-center justify-center"
                >
                  {slideIsVideo ? (
                    <CarouselVideoItem
                      url={url}
                      posterUrl={safeImageThumb}
                      mounted={slideMounted}
                      active={slideActive}
                      paused={paused}
                      playbackRate={playbackRate}
                      onMutedChange={(isMuted) => {
                        if (slideActive) setAutoplayMuted(isMuted);
                      }}
                      onAudioUnlocked={() => {
                        lastUnlockAtRef.current = Date.now();
                      }}
                    />
                  ) : (
                    <img
                      src={url}
                      alt={`${dramaTitle} ${idx + 1}`}
                      decoding="async"
                      className="max-h-full w-full object-contain"
                      draggable={false}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {/* Instant crisp thumbnail backdrop until first video frame renders */}
          {(!hasFrame || !isActive) && (item.thumbnail_url || item.drama_poster_url) && (
            <img
              src={item.thumbnail_url || item.drama_poster_url}
              alt={displayHeading}
              decoding="async"
              className="pointer-events-none absolute inset-0 z-0 h-full w-full object-contain"
            />
          )}

          {/* Keep <video> pre-buffered for active + next slide only (max 2 lightweight decoders, 0ms start) */}
          {shouldMountVideo && (
            <video
              ref={videoRef}
              playsInline
              preload="auto"
              poster={item.thumbnail_url || item.drama_poster_url}
              loop={!autoPlayNext}
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (vid.duration && Number.isFinite(vid.duration)) {
                durationRef.current = vid.duration;
                setDuration(vid.duration);
              }
              if (
                isActive &&
                initialTimeSec > 2 &&
                !appliedInitialSeekRef.current &&
                initialTimeSec < (vid.duration || 999) - 2
              ) {
                vid.currentTime = initialTimeSec;
                appliedInitialSeekRef.current = true;
              }
            }}
            onLoadedData={() => {
              setHasFrame(true);
              clearBuffering();
            }}
            onWaiting={() => {
              if (!isActiveRef.current) return;
              if (!bufferingTimerRef.current) {
                bufferingTimerRef.current = window.setTimeout(() => {
                  if (isActiveRef.current) setBuffering(true);
                }, 350);
              }
            }}
            onCanPlay={(e) => {
              clearBuffering();
              const vid = e.currentTarget;
              if (isActiveRef.current && vid.paused && !paused) {
                vid.muted = false;
                vid.volume = 1;
                vid.play()
                  .then(() => {
                    if (isActiveRef.current) {
                      setAutoplayMuted(Boolean(vid.muted));
                    }
                  })
                  .catch(() => {
                    vid.muted = true;
                    setAutoplayMuted(true);
                    vid.play().catch(() => {});
                    if (!mainUnlockCleanupRef.current) {
                      const tryUnlock = () => {
                        const v = videoRef.current;
                        if (!v || !isActiveRef.current) return;
                        unlockGlobalAudioContext();
                        lastUnlockAtRef.current = Date.now();
                        v.muted = false;
                        v.volume = 1;
                        v.play()
                          .then(() => {
                            window.setTimeout(() => {
                              if (videoRef.current && !videoRef.current.muted && !videoRef.current.paused) {
                                lastUnlockAtRef.current = Date.now();
                                setAutoplayMuted(false);
                                mainUnlockCleanupRef.current?.();
                                mainUnlockCleanupRef.current = null;
                              }
                            }, 60);
                          })
                          .catch(() => {
                            v.muted = true;
                            setAutoplayMuted(true);
                          });
                      };
                      mainUnlockCleanupRef.current = bindAudioUnlockHandlers(tryUnlock);
                    }
                  });
              }
            }}
            onVolumeChange={(e) => {
              if (!isActiveRef.current) return;
              const isMuted = Boolean(e.currentTarget.muted);
              setAutoplayMuted(isMuted);
              if (isMuted && !mainUnlockCleanupRef.current) {
                const tryUnlock = () => {
                  const v = videoRef.current;
                  if (!v || !isActiveRef.current) return;
                  unlockGlobalAudioContext();
                  lastUnlockAtRef.current = Date.now();
                  v.muted = false;
                  v.volume = 1;
                  v.play().catch(() => {});
                };
                mainUnlockCleanupRef.current = bindAudioUnlockHandlers(tryUnlock);
              } else if (!isMuted) {
                mainUnlockCleanupRef.current?.();
                mainUnlockCleanupRef.current = null;
              }
            }}
            onPlaying={(e) => {
              const vid = e.currentTarget;
              if (!isActiveRef.current) {
                if (!primedRef.current) {
                  primedRef.current = true;
                  vid.pause();
                  if (vid.currentTime > 0.35) {
                    vid.currentTime = 0;
                  }
                }
                return;
              }
              setHasFrame(true);
              clearBuffering();
              setVideoError(false);
            }}
            onTimeUpdate={(e) => {
              if (!isActiveRef.current) return;
              const cur = e.currentTarget.currentTime;
              if (!hasFrame && cur > 0) setHasFrame(true);
              if (rangeRef.current) {
                rangeRef.current.value = String(cur);
              }
              if (timeTextRef.current) {
                timeTextRef.current.textContent = `${formatTime(cur)} / ${formatTime(durationRef.current)}`;
              }
              if (isActive && Math.abs(cur - lastSavedSecRef.current) >= 4) {
                lastSavedSecRef.current = cur;
                onProgress(item, cur);
              }
            }}
            onEnded={() => {
              if (isActive && autoPlayNext) {
                onEnded();
              }
            }}
            onError={() => setVideoError(true)}
            style={{ transform: 'translateZ(0)' }}
            className="relative z-10 h-full w-full object-contain"
          />
          )}
        </>
      )}

      {swipeEndHint && (
        <div className="pointer-events-none absolute top-1/2 right-3 z-40 -translate-y-1/2 rounded-full bg-white/90 px-3 py-1.5 text-xs font-extrabold text-black shadow-lg">
          Profile Admin →
        </div>
      )}

      <div
        onClick={handleSurfaceTap}
        className="absolute inset-0 z-20 cursor-pointer"
      />

      {isActive && autoplayMuted && !paused && !miniStage && !videoError && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (videoRef.current) {
              videoRef.current.muted = false;
              videoRef.current.volume = 1;
              videoRef.current.play().catch(() => {});
            }
            if (audioRef.current) {
              audioRef.current.muted = false;
              audioRef.current.play().catch(() => {});
            }
            setAutoplayMuted(false);
          }}
          className="animate-pulse absolute top-24 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/75 px-3.5 py-1.5 text-[11.5px] font-extrabold text-white ring-1 ring-white/25 backdrop-blur-md shadow-lg active:scale-95"
        >
          {lang === 'km' ? '🔇 ចុចដើម្បីបើកសំឡេង' : '🔇 Tap for sound'}
        </button>
      )}

      {!miniStage && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-56 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />
        </>
      )}

      {!miniStage && (paused || centerFlash) && !videoError && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/55 text-white/95">
            {centerFlash === 'play' ? (
              <Play className="ml-1 h-9 w-9 fill-white" />
            ) : (
              <Pause className="h-9 w-9 fill-white" />
            )}
          </div>
        </div>
      )}

      {buffering && isActive && !paused && !videoError && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="h-9 w-9 animate-spin rounded-full border-3 border-white/20 border-t-[#FE2C55]" />
        </div>
      )}

      {videoError && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center backdrop-blur-sm">
          <p className="text-sm font-medium text-white/90">{strings.videoError}</p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVideoError(false);
              videoRef.current?.load();
              videoRef.current?.play().catch(() => {});
            }}
            className="rounded-full bg-white px-5 py-2 text-xs font-extrabold text-black active:scale-95"
          >
            {strings.retry}
          </button>
        </div>
      )}

      {hearts.map((h) => (
        <div
          key={h.id}
          style={{ left: h.x, top: h.y }}
          className="animate-heart-pop pointer-events-none absolute z-40"
        >
          <Heart className="h-20 w-20 fill-[#FE2C55] text-[#FE2C55] drop-shadow-[0_0_20px_rgba(254,44,85,0.85)]" />
        </div>
      ))}

      </div>

      {/* TikTok-style Right Vertical Action Rail */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute right-2.5 bottom-4 z-30 flex flex-col items-center gap-4 transition-opacity duration-150 ${
          miniStage ? 'pointer-events-none opacity-0' : ''
        }`}
      >
        {/* Creator / Drama Avatar -> opens Creator Admin Profile */}
        <div className="relative mb-1.5">
          <button
            type="button"
            onClick={onOpenCreatorProfile}
            className="block rounded-full bg-gradient-to-tr from-[#0099ff] via-[#25F4EE] to-[#20e89e] p-[2.5px] shadow-lg active:scale-95"
            title={displayHeading}
          >
            <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-black ring-2 ring-white">
              {rawAuthorPhoto ? (
                <img
                  src={rawAuthorPhoto}
                  alt={displayHeading}
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : showAuthorInitialBadge ? (
                <span className="flex h-full w-full items-center justify-center bg-[#EA4C89] text-lg font-extrabold text-white">
                  {firstAuthorGlyph.toUpperCase()}
                </span>
              ) : (
                <img
                  src={avatarSrc}
                  alt={displayHeading}
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              )}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(item.drama_id)}
            className={`absolute -bottom-2 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full text-white shadow-md transition-colors ${
              item.is_favorite_drama ? 'bg-emerald-500' : 'bg-[#FE2C55]'
            }`}
            aria-label={strings.save}
          >
            {item.is_favorite_drama ? (
              <Check className="h-3 w-3 stroke-[3.2]" />
            ) : (
              <Plus className="h-3.5 w-3.5 stroke-[3.2]" />
            )}
          </button>
        </div>

        {/* Heart Like (Chunky Solid SVG) */}
        <button
          type="button"
          onClick={() => onLike(item)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <svg
            viewBox="0 0 36 36"
            className={`h-9 w-9 transition-colors ${
              item.is_liked ? 'text-[#FE2C55]' : 'text-white/95'
            }`}
            fill="currentColor"
          >
            <path d="M18 32.2c-.5 0-1-.2-1.4-.5C11 26.8 4 21 4 13.5 4 8.7 7.8 5 12.4 5c2.5 0 4.5 1.2 5.6 2.8C19.1 6.2 21.1 5 23.6 5 28.2 5 32 8.7 32 13.5c0 7.5-7 13.3-12.6 18.2-.4.3-.9.5-1.4.5Z" />
          </svg>
          <span className="text-[12px] font-bold tracking-tight text-white">
            {formatCount(getDisplayEpisodeLikes(item))}
          </span>
        </button>

        {/* Comments Bubble (TikTok 3-dot Speech Bubble) */}
        <button
          type="button"
          onClick={() => onOpenComments(item)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <svg
            viewBox="0 0 36 36"
            className="h-9 w-9 text-white/95"
          >
            <path
              fill="currentColor"
              d="M18 5C10.3 5 4 10.2 4 16.7c0 3.3 1.6 6.2 4.3 8.3-.4 2-1.3 4.2-2.2 5.4-.3.4 0 1 .5.9 2.3-.3 5.2-1.4 7-2.7 1.4.4 2.9.6 4.4.6 7.7 0 14-5.2 14-11.7S25.7 5 18 5Z"
            />
            <circle cx="12.2" cy="16.8" r="1.9" fill="#18181b" />
            <circle cx="18" cy="16.8" r="1.9" fill="#18181b" />
            <circle cx="23.8" cy="16.8" r="1.9" fill="#18181b" />
          </svg>
          <span className="text-[12px] font-bold tracking-tight text-white">
            {formatCount(getDisplayEpisodeComments(item))}
          </span>
        </button>

        {/* Bookmark / Save (Chunky Solid SVG) */}
        <button
          type="button"
          onClick={() => onToggleFavorite(item.drama_id)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <svg
            viewBox="0 0 36 36"
            className={`h-9 w-9 transition-colors ${
              item.is_favorite_drama ? 'text-[#FACE15]' : 'text-white/95'
            }`}
            fill="currentColor"
          >
            <path d="M9.5 5.5A2.5 2.5 0 0 1 12 3h12a2.5 2.5 0 0 1 2.5 2.5v25.6c0 1.1-1.2 1.7-2.1 1.1L18 27.6l-6.4 4.6c-.9.6-2.1 0-2.1-1.1V5.5Z" />
          </svg>
          <span className="text-[12px] font-bold tracking-tight text-white">
            {item.is_favorite_drama ? strings.saved : strings.save}
          </span>
        </button>

        {/* Share (Curved TikTok Arrow) */}
        <button
          type="button"
          onClick={() => onShare(item)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <svg
            viewBox="0 0 36 36"
            className="h-9 w-9 text-white/95"
            fill="currentColor"
          >
            <path d="M21.2 6.8c-.7-.6-1.7-.1-1.7.8v5.1C11.4 13.4 6.2 18.8 5 27.4c-.1.9 1 1.4 1.6.7 3.2-3.8 7.5-5.5 12.9-5.6v5c0 .9 1 1.4 1.7.8l10.6-9.6c.5-.4.5-1.2 0-1.6L21.2 6.8Z" />
          </svg>
          <span className="text-[12px] font-bold tracking-tight text-white">
            {formatCount(getDisplayEpisodeShares(item))}
          </span>
        </button>

        {/* Spinning Circular Disc */}
        <button
          type="button"
          onClick={() => onOpenDramaDetail(item.drama_id)}
          className={`mt-1 h-11 w-11 overflow-hidden rounded-full ring-2 ring-white/85 shadow-lg ${
            isActive && !paused ? 'animate-spin-slow' : ''
          }`}
          aria-label={displayHeading}
        >
          <img
            src={avatarSrc}
            alt=""
            decoding="async"
            className="h-full w-full object-cover"
          />
        </button>
      </div>

      {/* Bottom-left TikTok Caption, Carousel Dots & Thin Scrubber */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-30 px-3.5 pb-1.5 transition-opacity duration-150 ${
          miniStage ? 'pointer-events-none opacity-0' : ''
        }`}
      >
        {Boolean(item.show_floating_ad) && isActive && !miniStage && (
          <FloatingTelegramAd
            compact
            adminName={adminProfile?.name || 'ផួង ស្រីលីន'}
            adminPhotoUrl={adminProfile?.photo_url || '/posters/admin-avatar.jpg'}
            chatUrl={
              adminProfile?.chat_url ||
              `https://t.me/${(adminProfile?.username || 'EE_LinFaa').replace(/^@/, '')}`
            }
            chatCta={adminProfile?.chat_cta}
            viewerUser={currentUser}
            lang={lang}
          />
        )}
        {isPhotoPost && photos.length > 1 && (
          <div className="mb-2 flex justify-center">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1">
              {photos.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    applyPhotoTransform(idx, 0, true);
                    setPhotoIndex(idx);
                  }}
                  aria-label={`Photo ${idx + 1}`}
                  className={`h-1.5 w-1.5 rounded-full transition-all duration-200 ${
                    idx === photoIndex ? 'scale-115 bg-white' : 'bg-white/40'
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        <div className="mr-16 space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDramaDetail(item.drama_id)}
              className="line-clamp-1 text-left text-[15px] font-extrabold text-white"
            >
              {displayHeading}
            </button>
            {isPhotoPost && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {hasMixedVideo ? (
                  <>
                    <Film className="h-3 w-3" />
                    {photos.every((u) => isVideoUrl(u)) ? 'Videos' : 'Video • Photo'}
                  </>
                ) : (
                  <>
                    <Images className="h-3 w-3" />
                    Photo
                  </>
                )}
              </span>
            )}
          </div>

          {hasSecondaryCaption && (
            <p className="line-clamp-2 text-[13px] leading-snug text-white/90">
              {rawAuthor ? (
                <>
                  {showEp && (
                    <span className="font-semibold text-white">
                      {strings.epShort} {item.episode_number} |{' '}
                    </span>
                  )}
                  {caption || epTitle}
                </>
              ) : isGenericContainer ? (
                caption
              ) : (
                <>
                  {(showEp || epTitle) && (
                    <span className="font-semibold text-white">
                      {showEp
                        ? `${strings.epShort} ${item.episode_number}${epTitle ? ' | ' : ''}`
                        : ''}
                      {epTitle}
                    </span>
                  )}{' '}
                  {caption}{' '}
                  <span className="font-semibold text-white/80">
                    #{item.drama_genre}
                  </span>
                </>
              )}
            </p>
          )}

          {!isPhotoPost && (
            <div className="flex items-center gap-2 pt-0.5 text-[11px] font-semibold text-white/80">
              <button
                type="button"
                onClick={onCycleSpeed}
                className="rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-bold text-white"
              >
                {playbackRate}x
              </button>

              <span
                ref={timeTextRef}
                className="text-[10px] tabular-nums text-white/65"
              >
                00:00 / {formatTime(duration)}
              </span>
            </div>
          )}
        </div>

        {!isPhotoPost && (
          <input
            ref={rangeRef}
            type="range"
            min={0}
            max={duration || 60}
            step={0.2}
            defaultValue={0}
            onChange={handleScrub}
            aria-label="Seek video"
            className="mt-2 h-[3px] w-full cursor-pointer appearance-none rounded-full bg-white/25 accent-white"
          />
        )}
      </div>
    </div>
  );
});

function CarouselVideoItem({
  url,
  posterUrl,
  mounted,
  active,
  paused,
  playbackRate,
  onMutedChange,
  onAudioUnlocked,
}: {
  url: string;
  posterUrl: string;
  mounted: boolean;
  active: boolean;
  paused: boolean;
  playbackRate: number;
  onMutedChange?: (muted: boolean) => void;
  onAudioUnlocked?: () => void;
}) {
  const vidRef = useRef<HTMLVideoElement | null>(null);
  const hlsInstRef = useRef<Hls | null>(null);
  const unlockRef = useRef<(() => void) | null>(null);
  const [hasSlideFrame, setHasSlideFrame] = useState(false);

  useEffect(() => {
    const vid = vidRef.current;
    if (!mounted || !vid) {
      setHasSlideFrame(false);
      return;
    }

    let cancelled = false;
    setHasSlideFrame(false);
    const isHls = url.toLowerCase().includes('.m3u8');

    if (hlsInstRef.current) {
      hlsInstRef.current.destroy();
      hlsInstRef.current = null;
    }

    if (isHls) {
      import('hls.js')
        .then(({ default: HlsModule }) => {
          if (cancelled || !vidRef.current) return;
          if (HlsModule.isSupported()) {
            const hls = new HlsModule({
              enableWorker: true,
              lowLatencyMode: false,
              maxBufferLength: 10,
              maxMaxBufferLength: 20,
            });
            hlsInstRef.current = hls;
            hls.loadSource(url);
            hls.attachMedia(vidRef.current);
          } else {
            vidRef.current.src = url;
          }
        })
        .catch(() => {});
    } else {
      vid.src = url;
    }

    return () => {
      cancelled = true;
      if (hlsInstRef.current) {
        hlsInstRef.current.destroy();
        hlsInstRef.current = null;
      }
      if (vid) {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      }
    };
  }, [mounted, url]);

  useEffect(() => {
    const vid = vidRef.current;
    if (!mounted || !vid) return;
    let cancelled = false;
    unlockRef.current?.();
    unlockRef.current = null;
    vid.playbackRate = playbackRate;

    const armCarouselUnlock = () => {
      if (cancelled || unlockRef.current) return;
      const tryUnlock = () => {
        const v = vidRef.current;
        if (cancelled || !v || !active || paused) return;
        unlockGlobalAudioContext();
        onAudioUnlocked?.();
        v.muted = false;
        v.volume = 1;
        const up = v.play();
        if (up && typeof up.then === 'function') {
          up.then(() => {
            window.setTimeout(() => {
              if (cancelled || !vidRef.current) return;
              if (!vidRef.current.muted && !vidRef.current.paused) {
                onAudioUnlocked?.();
                onMutedChange?.(false);
                unlockRef.current?.();
                unlockRef.current = null;
              } else {
                vidRef.current.muted = true;
                onMutedChange?.(true);
              }
            }, 60);
          }).catch(() => {
            v.muted = true;
            onMutedChange?.(true);
          });
        }
      };
      unlockRef.current = bindAudioUnlockHandlers(tryUnlock);
    };

    if (active && !paused) {
      vid.muted = false;
      vid.volume = 1;
      onMutedChange?.(false);
      const p = vid.play();
      if (p && typeof p.catch === 'function') {
        p.then(() => {
          if (cancelled || !vidRef.current) return;
          if (vidRef.current.muted) {
            onMutedChange?.(true);
            armCarouselUnlock();
          }
        }).catch(() => {
          if (cancelled) return;
          vid.muted = true;
          onMutedChange?.(true);
          vid.play().catch(() => {});
          armCarouselUnlock();
        });
      }
    } else {
      vid.muted = true;
      vid.pause();
    }

    return () => {
      cancelled = true;
      unlockRef.current?.();
      unlockRef.current = null;
    };
  }, [mounted, active, paused, playbackRate]);

  if (!mounted) {
    return posterUrl ? (
      <img
        src={posterUrl}
        alt=""
        decoding="async"
        className="max-h-full w-full object-contain"
        draggable={false}
      />
    ) : null;
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      {(!hasSlideFrame || !active) && posterUrl && (
        <img
          src={posterUrl}
          alt=""
          decoding="async"
          className="pointer-events-none absolute inset-0 z-0 h-full w-full object-contain"
          draggable={false}
        />
      )}
      <video
        ref={vidRef}
        playsInline
        loop
        preload="auto"
        poster={posterUrl || undefined}
        onLoadedData={() => setHasSlideFrame(true)}
        onPlaying={() => setHasSlideFrame(true)}
        onCanPlay={(e) => {
          const v = e.currentTarget;
          if (active && !paused && v.paused) {
            v.muted = false;
            v.volume = 1;
            v.play().catch(() => {
              v.muted = true;
              onMutedChange?.(true);
              v.play().catch(() => {});
            });
          }
        }}
        onVolumeChange={(e) => {
          if (active) {
            onMutedChange?.(Boolean(e.currentTarget.muted));
          }
        }}
        style={{ transform: 'translateZ(0)' }}
        className="relative z-10 max-h-full w-full object-contain"
      />
    </div>
  );
}
