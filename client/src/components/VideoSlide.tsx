import Hls from 'hls.js';
import {
  Bookmark,
  Check,
  Forward,
  Heart,
  Layers,
  Pause,
  Play,
  Plus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatCount, t } from '../lib/i18n';
import type { FeedItem, Lang } from '../types';

interface VideoSlideProps {
  item: FeedItem;
  lang: Lang;
  isActive: boolean;
  shouldLoad: boolean;
  muted: boolean;
  playbackRate: number;
  autoPlayNext: boolean;
  initialTimeSec?: number;
  onToggleMute: () => void;
  onAutoMuteFallback?: () => void;
  onCycleSpeed: () => void;
  onLike: (item: FeedItem, forceLike?: boolean) => void;
  onToggleFavorite: (dramaId: number) => void;
  onOpenEpisodes: (dramaId: number, currentEpNumber: number) => void;
  onOpenDramaDetail: (dramaId: number) => void;
  onShare: (item: FeedItem) => void;
  onEnded: () => void;
  onProgress: (item: FeedItem, seconds: number) => void;
}

export function VideoSlide({
  item,
  lang,
  isActive,
  shouldLoad,
  muted,
  playbackRate,
  autoPlayNext,
  initialTimeSec = 0,
  onToggleMute,
  onAutoMuteFallback,
  onCycleSpeed,
  onLike,
  onToggleFavorite,
  onOpenEpisodes,
  onOpenDramaDetail,
  onShare,
  onEnded,
  onProgress,
}: VideoSlideProps) {
  const strings = t(lang);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const lastSavedSecRef = useRef<number>(0);
  const appliedInitialSeekRef = useRef<boolean>(false);

  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(item.duration_sec || 60);
  const [centerFlash, setCenterFlash] = useState<'play' | 'pause' | null>(null);
  const [hearts, setHearts] = useState<Array<{ id: number; x: number; y: number }>>([]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !shouldLoad) return;

    setVideoError(false);
    appliedInitialSeekRef.current = false;

    const isHls =
      item.stream_type === 'hls' || item.video_url.toLowerCase().includes('.m3u8');

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 20,
      });
      hlsRef.current = hls;
      hls.loadSource(item.video_url);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setVideoError(true);
        }
      });
    } else {
      video.src = item.video_url;
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [item.video_url, item.stream_type, shouldLoad]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !shouldLoad) return;

    video.muted = muted;
    video.playbackRate = playbackRate;

    if (isActive) {
      setPaused(false);
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Browser blocked unmuted autoplay without prior tap; fall back cleanly
          video.muted = true;
          onAutoMuteFallback?.();
          video.play().catch(() => setPaused(true));
        });
      }
    } else {
      video.pause();
      if (video.currentTime > 0) {
        video.currentTime = 0;
      }
      setProgress(0);
    }
  }, [isActive, shouldLoad]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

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
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.muted = muted;
      video.play().catch(() => {});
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
    tapTimerRef.current = window.setTimeout(() => {
      togglePlay();
      tapTimerRef.current = null;
    }, 240);
  }

  function handleScrub(e: React.ChangeEvent<HTMLInputElement>) {
    const nextTime = Number(e.target.value);
    if (videoRef.current && Number.isFinite(nextTime)) {
      videoRef.current.currentTime = nextTime;
      setProgress(nextTime);
    }
  }

  const dramaTitle = lang === 'km' ? item.drama_title_km : item.drama_title_en;
  const epTitle = lang === 'km' ? item.title_km : item.title_en;
  const caption = lang === 'km' ? item.caption_km : item.caption_en;

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-black select-none">
      {/* Pure black TikTok-style video stage */}
      <video
        ref={videoRef}
        playsInline
        preload={shouldLoad ? 'metadata' : 'none'}
        poster={item.thumbnail_url}
        loop={!autoPlayNext}
        onLoadedMetadata={(e) => {
          const vid = e.currentTarget;
          if (vid.duration && Number.isFinite(vid.duration)) {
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
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
          setVideoError(false);
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          setProgress(cur);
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
        className="relative z-10 h-full w-full object-contain"
      />

      <div
        onClick={handleSurfaceTap}
        className="absolute inset-0 z-20 cursor-pointer"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-56 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />

      {(paused || centerFlash) && !videoError && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white/95 backdrop-blur-xs">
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

      {/* TikTok-style Right Vertical Action Rail */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute right-2.5 bottom-4 z-30 flex flex-col items-center gap-4"
      >
        {/* Drama Avatar + Follow (+) Badge */}
        <div className="relative mb-1">
          <button
            type="button"
            onClick={() => onOpenDramaDetail(item.drama_id)}
            className="block h-12 w-12 overflow-hidden rounded-full ring-2 ring-white shadow-lg active:scale-95"
            title={dramaTitle}
          >
            <img
              src={item.drama_poster_url}
              alt={dramaTitle}
              className="h-full w-full object-cover"
            />
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(item.drama_id)}
            className={`absolute -bottom-1.5 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full text-white shadow transition-colors ${
              item.is_favorite_drama ? 'bg-emerald-500' : 'bg-[#FE2C55]'
            }`}
            aria-label={strings.save}
          >
            {item.is_favorite_drama ? (
              <Check className="h-3 w-3 stroke-[3]" />
            ) : (
              <Plus className="h-3.5 w-3.5 stroke-[3]" />
            )}
          </button>
        </div>

        {/* Heart Like */}
        <button
          type="button"
          onClick={() => onLike(item)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <Heart
            className={`h-8 w-8 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-colors ${
              item.is_liked
                ? 'fill-[#FE2C55] text-[#FE2C55]'
                : 'fill-white/95 text-white'
            }`}
          />
          <span className="text-[11px] font-bold text-white drop-shadow">
            {formatCount(item.likes_count)}
          </span>
        </button>

        {/* Episodes Drawer */}
        <button
          type="button"
          onClick={() => onOpenEpisodes(item.drama_id, item.episode_number)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <Layers className="h-8 w-8 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]" />
          <span className="text-[11px] font-bold text-white drop-shadow">
            {item.episode_number}/{item.drama_total_episodes}
          </span>
        </button>

        {/* Bookmark / Save */}
        <button
          type="button"
          onClick={() => onToggleFavorite(item.drama_id)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <Bookmark
            className={`h-8 w-8 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-colors ${
              item.is_favorite_drama
                ? 'fill-[#FACE15] text-[#FACE15]'
                : 'fill-white/95 text-white'
            }`}
          />
          <span className="text-[11px] font-bold text-white drop-shadow">
            {item.is_favorite_drama ? strings.saved : strings.save}
          </span>
        </button>

        {/* Share */}
        <button
          type="button"
          onClick={() => onShare(item)}
          className="flex flex-col items-center gap-0.5 active:scale-90 transition-transform"
        >
          <Forward className="h-8 w-8 fill-white/95 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]" />
          <span className="text-[11px] font-bold text-white drop-shadow">
            {strings.share}
          </span>
        </button>

        {/* Spinning Poster Disc */}
        <button
          type="button"
          onClick={() => onOpenDramaDetail(item.drama_id)}
          className={`mt-1 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-tr from-zinc-900 via-zinc-700 to-zinc-900 p-2 ring-2 ring-zinc-600/80 ${
            isActive && !paused ? 'animate-spin-slow' : ''
          }`}
          aria-label={dramaTitle}
        >
          <img
            src={item.drama_poster_url}
            alt=""
            className="h-full w-full rounded-full object-cover"
          />
        </button>
      </div>

      {/* Bottom-left TikTok Caption & Thin Scrubber */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 z-30 px-3.5 pb-1.5"
      >
        <div className="mr-16 space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDramaDetail(item.drama_id)}
              className="line-clamp-1 text-left text-[15px] font-extrabold text-white drop-shadow"
            >
              {dramaTitle}
            </button>
          </div>

          <p className="line-clamp-2 text-[13px] leading-snug text-white/90 drop-shadow">
            <span className="font-semibold text-white">
              {strings.epShort} {item.episode_number} | {epTitle}
            </span>{' '}
            {caption}{' '}
            <span className="font-semibold text-white/80">#{item.drama_genre}</span>
          </p>

          <div className="flex items-center gap-2 pt-0.5 text-[11px] font-semibold text-white/80">
            <button
              type="button"
              onClick={() => onOpenEpisodes(item.drama_id, item.episode_number)}
              className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs"
            >
              {strings.allEpisodes} ({item.drama_total_episodes})
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-white"
              aria-label="Toggle Mute"
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5 text-[#FE2C55]" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-white" />
              )}
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              className="rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-bold text-white"
            >
              {playbackRate}x
            </button>

            <span className="text-[10px] tabular-nums text-white/65">
              {formatTime(progress)} / {formatTime(duration)}
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={duration || 60}
          step={0.2}
          value={Math.min(progress, duration || 60)}
          onChange={handleScrub}
          aria-label="Seek video"
          className="mt-2 h-[3px] w-full cursor-pointer appearance-none rounded-full bg-white/25 accent-white"
        />
      </div>
    </div>
  );
}
