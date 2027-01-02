import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Bookmark,
  ChevronLeft,
  Copy,
  Repeat2,
  Share2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCount, getDisplayEpisodeViews, t } from '../lib/i18n';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import {
  getCachedVideoThumb,
  requestVideoThumbSnapshot,
} from '../lib/videoThumb';
import type { AdminProfile, FeedItem, Lang, User } from '../types';

interface AdminProfileModalProps {
  open: boolean;
  lang: Lang;
  isAdmin?: boolean;
  user: User | null;
  adminProfile: AdminProfile | null;
  feed: FeedItem[];
  currentEpisodeId: number | null;
  onClose: () => void;
  onFollowAlerts: () => void;
  onShare: () => void;
  onPlayEpisode: (dramaId: number, episodeNumber?: number, resumeSec?: number) => void;
}

export function AdminProfileModal({
  open,
  lang,
  isAdmin = false,
  user,
  adminProfile,
  feed,
  currentEpisodeId,
  onClose,
  onFollowAlerts,
  onShare,
  onPlayEpisode,
}: AdminProfileModalProps) {
  const strings = t(lang);
  const [tab, setTab] = useState<'posts' | 'reposts'>('posts');
  const [adChatPhase, setAdChatPhase] = useState<0 | 1 | 2>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setAdChatPhase(0);
      return;
    }
    const timer = window.setInterval(() => {
      setAdChatPhase((p) => ((p + 1) % 3) as 0 | 1 | 2);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [open]);

  const likedOrPopular = useMemo(() => {
    const liked = feed.filter((item) => item.is_liked);
    if (liked.length > 0) return liked;
    return [...feed].sort((a, b) => b.likes_count - a.likes_count);
  }, [feed]);

  if (!open) return null;

  const adminName = adminProfile?.name || 'ផួង ស្រីលីន';
  const adminHandle = adminProfile?.username
    ? `@${adminProfile.username.replace(/^@/, '')}`
    : '@EE_LinFaa';
  const adminPhotoUrl = adminProfile?.photo_url || '/posters/admin-avatar.jpg';
  const adminCoverUrl = adminProfile?.cover_url || '/posters/crimson-moon.svg';
  const adminChatUrl =
    adminProfile?.chat_url || `https://t.me/${adminHandle.replace(/^@/, '')}`;
  const adminBio = adminProfile?.bio || strings.defaultBio;
  const followingCount = adminProfile?.following_count ?? 84;
  const followersCount = Math.max(
    100_000,
    adminProfile?.followers_count || 128_400,
  );
  const likesCount = adminProfile?.likes_count || 158_000;

  const profilePosts = useMemo(() => {
    const visible = feed.filter((item) => item.show_on_profile !== false);
    const hasExplicitPin = visible.some((item) => item.is_pinned);
    if (!hasExplicitPin) return visible;
    return [
      ...visible.filter((item) => item.is_pinned),
      ...visible.filter((item) => !item.is_pinned),
    ];
  }, [feed]);
  const hasExplicitPins = useMemo(
    () => profilePosts.some((item) => item.is_pinned),
    [profilePosts],
  );
  const gridItems = tab === 'posts' ? profilePosts : likedOrPopular;

  function handleMessageAdmin() {
    triggerHaptic('medium');
    openTelegramChatUrl(adminChatUrl);
  }

  return (
    <div
      onTouchStart={(e) => {
        touchStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }}
      onTouchEnd={(e) => {
        if (!touchStartRef.current) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
        const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (dx > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          triggerHaptic('light');
          onClose();
        }
      }}
      className="fixed inset-0 z-50 overflow-y-auto bg-white text-black no-scrollbar"
    >
      <div className="mx-auto min-h-full max-w-md bg-white pb-24">
        {/* Atmospheric Cover Banner fading smoothly into white */}
        <div className="relative h-44 w-full overflow-hidden bg-neutral-200">
          <img
            src={adminCoverUrl}
            alt="Admin Cover"
            className="h-full w-full object-cover opacity-85 grayscale-[25%]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white via-white/45 to-black/30" />

          {/* Floating Back, Notification Bell, Share buttons */}
          <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 pt-3 safe-top">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label={strings.close}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-xs active:scale-90"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onFollowAlerts}
                aria-label={strings.followAlertsTitle}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-xs active:scale-90"
              >
                <Bell
                  className={`h-4 w-4 ${user?.can_notify ? 'fill-white' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onShare();
                }}
                aria-label={strings.share}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-xs active:scale-90"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Name, Verify, Stats (left) & Spinning Gradient Avatar Ring (right) */}
        <div className="relative -mt-9 flex items-start justify-between gap-3 px-4">
          <div className="min-w-0 flex-1 pt-2">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-[23px] leading-tight font-black tracking-tight text-black">
                {adminName}
              </h1>
              <BadgeCheck className="h-5 w-5 shrink-0 fill-[#20D5EC] text-white" />
            </div>

            <button
              type="button"
              onClick={handleMessageAdmin}
              className="mt-0.5 text-[13px] font-medium text-neutral-500 active:opacity-70"
            >
              {adminHandle}
            </button>

            {/* 3-Column Stats Row */}
            <div className="mt-3.5 flex items-center gap-6">
              <div>
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(followingCount)}
                </p>
                <p className="text-[12px] text-neutral-500">
                  {strings.followingLabel}
                </p>
              </div>
              <div>
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(followersCount)}
                </p>
                <p className="text-[12px] text-neutral-500">
                  {strings.followersLabel}
                </p>
              </div>
              <div>
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(likesCount)}
                </p>
                <p className="text-[12px] text-neutral-500">
                  {strings.likesLabel}
                </p>
              </div>
            </div>
          </div>

          {/* Animated Spinning Rainbow Ring around Admin Photo */}
          <button
            type="button"
            onClick={handleMessageAdmin}
            aria-label={adminName}
            className="relative h-[94px] w-[94px] shrink-0 active:scale-95"
          >
            {/* Outer continuously spinning gradient ring */}
            <span
              className="absolute inset-0 animate-[spin_3.2s_linear_infinite] rounded-full"
              style={{
                background:
                  'conic-gradient(from 0deg, #25F4EE, #38bdf8, #818cf8, #FE2C55, #20D5EC, #25F4EE)',
              }}
            />
            {/* Stationary crisp photo inside */}
            <span className="absolute inset-[3.5px] overflow-hidden rounded-full bg-white p-[2.5px] shadow-md">
              <img
                src={adminPhotoUrl}
                alt={adminName}
                className="h-full w-full rounded-full object-cover"
              />
            </span>
          </button>
        </div>

        {/* Follow + Message + Invite Buttons (both Follow & Message open Admin Telegram link) */}
        <div className="mt-4 flex items-center gap-2 px-4">
          <button
            type="button"
            onClick={handleMessageAdmin}
            className="inline-flex flex-1 items-center justify-center rounded-xl bg-[#FE2C55] py-2.5 text-[14px] font-bold text-white shadow-xs active:scale-[0.98]"
          >
            Follow
          </button>

          <button
            type="button"
            onClick={handleMessageAdmin}
            className="inline-flex flex-1 items-center justify-center rounded-xl bg-[#F1F1F2] py-2.5 text-[14px] font-bold text-black active:bg-neutral-200"
          >
            Message
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onShare();
            }}
            aria-label={strings.share}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F1F1F2] text-black active:bg-neutral-200"
          >
            <UserPlus className="h-4 w-4" />
          </button>
        </div>

        {/* Bio */}
        <p className="mt-3 whitespace-pre-line px-4 text-[13.5px] leading-snug text-neutral-900">
          {adminBio}
        </p>

        {/* 2-Tab Bar (Posts Grid + Reposts/Popular) */}
        <div className="mt-4 grid grid-cols-2 border-b border-neutral-200 bg-white">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('posts');
            }}
            aria-label="Posts"
            className={`relative flex h-11 items-center justify-center ${
              tab === 'posts' ? 'text-black' : 'text-neutral-400'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none">
              <path
                d="M4 5.5v13M8.5 5.5v13M13 5.5v13M16.5 9l2.75 3L22 9"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {tab === 'posts' && (
              <span className="absolute bottom-0 h-[2px] w-12 rounded-full bg-black" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('reposts');
            }}
            aria-label="Liked"
            className={`relative flex h-11 items-center justify-center ${
              tab === 'reposts' ? 'text-black' : 'text-neutral-400'
            }`}
          >
            <Repeat2 className="h-[20px] w-[20px] stroke-[2]" />
            {tab === 'reposts' && (
              <span className="absolute bottom-0 h-[2px] w-12 rounded-full bg-black" />
            )}
          </button>
        </div>

        {/* 3-Column Edge-to-Edge Posts Grid */}
        <div className="grid grid-cols-3 gap-[1.5px] bg-white pt-[1.5px]">
          {gridItems.map((item, idx) => {
            const isPhoto =
              (item.photo_urls && item.photo_urls.length > 0) ||
              item.stream_type === 'photo';
            const isJustWatched = currentEpisodeId === item.id;
            const isPinnedItem =
              tab === 'posts' && (hasExplicitPins ? Boolean(item.is_pinned) : idx < 3);
            const displayViews = getDisplayEpisodeViews(
              item,
              isAdmin,
              isPinnedItem,
              idx,
            );
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onClose();
                  onPlayEpisode(item.drama_id, item.episode_number, 0);
                }}
                className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900"
              >
                <VideoFrameThumb
                  videoUrl={item.video_url}
                  fallbackUrl={getFirstImageUrl(item)}
                  streamType={
                    isVideoUrl(item.video_url) && !getFirstImageUrl(item)
                      ? 'mp4'
                      : item.stream_type
                  }
                  alt={lang === 'km' ? item.title_km : item.title_en}
                />

                {/* Top-left Pinned badge */}
                {isPinnedItem && (
                  <span className="absolute top-1.5 left-1.5 z-10 rounded bg-[#FE2C55] px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                    Pinned
                  </span>
                )}

                {/* Top-right Photo Carousel icon */}
                {isPhoto && (
                  <span className="absolute top-1.5 right-1.5 z-10 text-white drop-shadow">
                    <Copy className="h-3.5 w-3.5 fill-white/25" />
                  </span>
                )}

                {/* Just Watched indicator overlay */}
                {isJustWatched && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/55 px-2 text-center text-white">
                    <Bookmark className="hidden" />
                    <span className="text-[11px] font-bold tracking-tight">
                      ▶ Just watched
                    </span>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                <div className="absolute bottom-1.5 left-1.5 z-10 flex items-center gap-1 text-[12px] font-bold text-white drop-shadow">
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
                    <path
                      d="M4.5 3.2L12.5 8L4.5 12.8V3.2Z"
                      stroke="white"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{formatCount(displayViews)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Floating Telegram Incoming-Chat Ad Banner */}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto max-w-md px-4 safe-bottom">
        <button
          type="button"
          onClick={handleMessageAdmin}
          className="animate-chat-bob pointer-events-auto relative flex w-full items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-[#2AABEE] via-[#229ED9] to-[#1982C4] px-3.5 py-3 text-left text-white shadow-[0_14px_34px_rgba(34,158,217,0.52)] ring-2 ring-white/85 transition-transform active:scale-[0.97]"
        >
          {/* Admin Avatar + Live Online Dot + Telegram Badge + Unread "1" */}
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center">
            <span className="h-11 w-11 overflow-hidden rounded-full ring-2 ring-white shadow-md">
              <img
                src={adminPhotoUrl}
                alt={adminName}
                className="h-full w-full object-cover"
              />
            </span>
            {/* Pulsing Green Online Indicator */}
            <span className="absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-80" />
              <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#229ED9]" />
            </span>
            {/* Unread Telegram Notification Badge */}
            <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FE2C55] px-1 text-[10px] font-black text-white shadow ring-2 ring-white">
              1
            </span>
          </span>

          {/* Simulated Live Incoming Telegram Chat Text / Typing Indicator */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 shrink-0 fill-white"
                aria-hidden="true"
              >
                <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
              </svg>
              <span className="truncate text-[13.5px] font-black leading-tight text-white">
                {adminName}
              </span>
              <span className="shrink-0 rounded-full bg-emerald-400/25 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-100">
                Online
              </span>
            </div>

            {adChatPhase === 0 ? (
              <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5">
                  <span className="typing-dot-1 h-1.5 w-1.5 rounded-full bg-white" />
                  <span className="typing-dot-2 h-1.5 w-1.5 rounded-full bg-white" />
                  <span className="typing-dot-3 h-1.5 w-1.5 rounded-full bg-white" />
                </span>
                <span className="truncate text-white/90">
                  {lang === 'km' ? 'កំពុងផ្ញើសារមកអ្នក...' : 'Typing a message...'}
                </span>
              </div>
            ) : adChatPhase === 1 ? (
              <p className="mt-1 truncate text-[12px] font-bold text-white">
                {adminProfile?.chat_cta?.trim() ||
                  (lang === 'km'
                    ? '💬 ឆាតមកបងឥឡូវនេះ 🥰 ចុចទីនេះ...'
                    : '💬 Message me now 🥰 Tap here...')}
              </p>
            ) : (
              <p className="mt-1 truncate text-[12px] font-bold text-white">
                {lang === 'km'
                  ? '🔥 មានឈុតពិសេស VIP ផ្ញើជូនក្នុង Telegram!'
                  : '🔥 Exclusive VIP clips waiting in Telegram!'}
              </p>
            )}
          </div>

          {/* Animated Nudge Reply Arrow */}
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-black text-[#1D8CC2] shadow-md">
            <span>{lang === 'km' ? 'ឆាតតប' : 'Chat'}</span>
            <ArrowRight className="animate-arrow-nudge h-4 w-4 stroke-[2.8]" />
          </span>
        </button>
      </div>
    </div>
  );
}

function VideoFrameThumb({
  videoUrl,
  fallbackUrl,
  streamType,
  alt,
}: {
  videoUrl: string;
  fallbackUrl: string;
  streamType: string;
  alt: string;
}) {
  const needsCapture =
    streamType === 'mp4' &&
    (!fallbackUrl || fallbackUrl.endsWith('.svg')) &&
    videoUrl.startsWith('http');
  const [src, setSrc] = useState<string>(() =>
    needsCapture ? getCachedVideoThumb(videoUrl) || fallbackUrl : fallbackUrl,
  );

  useEffect(() => {
    if (!needsCapture) {
      setSrc(fallbackUrl);
      return;
    }
    const cached = getCachedVideoThumb(videoUrl);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(fallbackUrl);
    return requestVideoThumbSnapshot(videoUrl, (captured) => setSrc(captured));
  }, [videoUrl, fallbackUrl, needsCapture]);

  return (
    <img
      src={src}
      alt={alt}
      className="h-full w-full object-cover transition-transform duration-300 group-active:scale-95"
      loading="lazy"
    />
  );
}
