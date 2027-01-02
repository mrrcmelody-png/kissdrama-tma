import {
  ChevronLeft,
  Copy,
  Heart,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatCount, getDisplayEpisodeLikes, t } from '../lib/i18n';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import {
  getCachedVideoThumb,
  requestVideoThumbSnapshot,
} from '../lib/videoThumb';
import { getWatchedEpisodeIds, markEpisodeWatched } from '../lib/watched';
import type { AdminProfile, Drama, FeedItem, Lang, User } from '../types';
import { FloatingTelegramAd } from './FloatingTelegramAd';

type DiscoverFilterTab = string;

interface DiscoverViewProps {
  feed: FeedItem[];
  dramas: Drama[];
  adminProfile: AdminProfile | null;
  viewerUser?: User | null;
  lang: Lang;
  loading: boolean;
  isAdmin?: boolean;
  onBackHome: () => void;
  onOpenCreatorProfile: () => void;
  onAdminAdd?: () => void;
  onOpenDrama: (dramaId: number) => void;
  onPlayEpisode: (dramaId: number, episodeNumber?: number, resumeSec?: number) => void;
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = (seed || 1) >>> 0;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function DiscoverView({
  feed,
  dramas,
  adminProfile,
  viewerUser,
  lang,
  loading,
  isAdmin = false,
  onBackHome,
  onOpenCreatorProfile,
  onAdminAdd,
  onOpenDrama,
  onPlayEpisode,
}: DiscoverViewProps) {
  const strings = t(lang);
  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<DiscoverFilterTab>('top');
  const [shuffleSeed, setShuffleSeed] = useState<number>(() =>
    Math.floor(Math.random() * 1_000_000) + 1,
  );
  const [watchedVersion, setWatchedVersion] = useState(0);

  const watchedSet = useMemo(() => getWatchedEpisodeIds(), [watchedVersion]);

  const adminName = adminProfile?.name || 'ផួង ស្រីលីន';
  const adminHandle = adminProfile?.username
    ? adminProfile.username.replace(/^@/, '')
    : 'EE_LinFaa';
  const adminPhotoUrl = adminProfile?.photo_url || '/posters/admin-avatar.jpg';
  const adminFollowers = Math.max(
    100_000,
    adminProfile?.followers_count || 128_400,
  );
  const adminLikes = adminProfile?.likes_count || 316_900;
  const adminChatUrl =
    adminProfile?.chat_url || `https://t.me/${adminHandle}`;

  const customTabs = useMemo(() => {
    const reserved = new Set(['top', 'videos', 'photos', 'series']);
    const list: string[] = [];
    const seen = new Set<string>();
    for (const tabName of adminProfile?.discover_tabs || []) {
      const clean = tabName.trim();
      if (clean && !reserved.has(clean.toLowerCase()) && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    }
    for (const item of feed) {
      if (item.show_on_discover === false) continue;
      const clean = (item.discover_tab || '').trim();
      if (clean && !reserved.has(clean.toLowerCase()) && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    }
    return list;
  }, [adminProfile?.discover_tabs, feed]);

  // Build randomized, non-repeating list prioritizing UNWATCHED posts first
  const randomizedItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = feed.filter((item) => {
      if (item.show_on_discover === false) return false;
      const slides = item.photo_urls || [];
      const isCarousel = slides.length > 0 || item.stream_type === 'photo';
      const hasPhotoSlide =
        slides.some((u) => !isVideoUrl(u)) || item.stream_type === 'photo';
      const hasVideoSlide = !isCarousel || slides.some((u) => isVideoUrl(u));
      if (filterTab === 'videos' && !hasVideoSlide) return false;
      if (filterTab === 'photos' && !hasPhotoSlide) return false;
      if (
        filterTab !== 'top' &&
        filterTab !== 'videos' &&
        filterTab !== 'photos' &&
        filterTab !== 'series' &&
        (item.discover_tab || '').trim() !== filterTab
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title_en.toLowerCase().includes(q) ||
        item.title_km.toLowerCase().includes(q) ||
        item.drama_title_en.toLowerCase().includes(q) ||
        item.drama_title_km.toLowerCase().includes(q) ||
        item.caption_en.toLowerCase().includes(q) ||
        item.caption_km.toLowerCase().includes(q) ||
        item.drama_genre.toLowerCase().includes(q) ||
        (item.discover_tab || '').toLowerCase().includes(q)
      );
    });

    const unwatched = matched.filter(
      (item) => !item.is_watched && !watchedSet.has(item.id),
    );
    const watched = matched.filter(
      (item) => Boolean(item.is_watched) || watchedSet.has(item.id),
    );

    return [
      ...seededShuffle(unwatched, shuffleSeed),
      ...seededShuffle(watched, shuffleSeed + 7919),
    ];
  }, [feed, query, filterTab, shuffleSeed, watchedSet]);

  const filteredDramas = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? dramas.filter(
          (d) =>
            d.title_en.toLowerCase().includes(q) ||
            d.title_km.toLowerCase().includes(q) ||
            d.genre.toLowerCase().includes(q),
        )
      : dramas;
    return seededShuffle(list, shuffleSeed);
  }, [dramas, query, shuffleSeed]);

  function handleReshuffle() {
    triggerHaptic('light');
    setShuffleSeed(Math.floor(Math.random() * 1_000_000) + 1);
    setWatchedVersion((v) => v + 1);
  }

  return (
    <div className="relative flex h-full flex-col bg-white text-black">
      {/* Fixed Top TikTok Search Bar & Tabs (solid white behind status bar, never overlapped by scroll) */}
      <div className="z-20 shrink-0 bg-white safe-top">
        <div className="mx-auto max-w-md pt-1">
          <div className="flex items-center gap-2 px-3 pb-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onBackHome();
              }}
              aria-label="Back"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-black active:bg-neutral-100"
            >
              <ChevronLeft className="h-6 w-6 stroke-[2.2]" />
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-[#F1F1F2] py-1.5 pr-1.5 pl-3.5">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={strings.searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-black outline-none placeholder:text-neutral-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-300 text-white"
                >
                  <X className="h-3 w-3 stroke-[3]" />
                </button>
              )}
              <button
                type="button"
                onClick={handleReshuffle}
                aria-label="Randomize"
                className="flex h-7 w-10 shrink-0 items-center justify-center rounded-full bg-[#FE2C55] text-white active:scale-95"
              >
                <Search className="h-4 w-4 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* TikTok Horizontal Tabs: Top | Videos | Photos | Series | Custom + Shuffle */}
          <div className="flex items-center justify-between border-b border-neutral-200 px-3">
            <div className="flex min-w-0 flex-1 items-center gap-5 overflow-x-auto no-scrollbar pr-2">
              {[
                ['top', lang === 'km' ? 'ទាំងអស់' : 'Top'],
                ['videos', lang === 'km' ? 'វីដេអូ' : 'Videos'],
                ['photos', lang === 'km' ? 'រូបភាព' : 'Photos'],
                ['series', lang === 'km' ? 'រឿងភាគ' : 'Series'],
                ...customTabs.map((ct): [string, string] => [ct, ct]),
              ].map(([key, label]) => {
                const active = filterTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setFilterTab(key);
                      setShuffleSeed(Math.floor(Math.random() * 1_000_000) + 1);
                      setWatchedVersion((v) => v + 1);
                    }}
                    className={`relative shrink-0 py-2.5 text-[14px] transition-colors ${
                      active ? 'font-bold text-black' : 'font-medium text-neutral-500'
                    }`}
                  >
                    {label}
                    {active && (
                      <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-black" />
                    )}
                  </button>
                );
              })}
            </div>

            {isAdmin && onAdminAdd && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onAdminAdd();
                }}
                className="ml-1 flex shrink-0 items-center gap-0.5 rounded-full bg-black px-2.5 py-1 text-[11px] font-bold text-white active:scale-95"
              >
                <Plus className="h-3 w-3 stroke-[2.5]" />
                <span>Add</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Feed Body */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-28 no-scrollbar">
        <div className="mx-auto max-w-md">
        {/* Featured Admin Creator Banner Row (matching TikTok Search Profile row) */}
        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenCreatorProfile();
            }}
            className="flex min-w-0 flex-1 items-center gap-3 text-left active:opacity-80"
          >
            <img
              src={adminPhotoUrl}
              alt={adminName}
              className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-black/10"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14.5px] font-extrabold text-black">
                {adminName}
              </p>
              <p className="truncate text-[12px] text-neutral-500">
                @{adminHandle} · Official
              </p>
              <p className="truncate text-[12px] font-medium text-neutral-500">
                {formatCount(adminFollowers)} {strings.followersLabel} ·{' '}
                {formatCount(adminLikes)} {strings.likesLabel}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              openTelegramChatUrl(adminChatUrl);
            }}
            className="shrink-0 rounded-md bg-[#FE2C55] px-5 py-2 text-[13px] font-bold text-white active:scale-95"
          >
            Follow
          </button>
        </div>

        {/* 2-Column Randomized Anti-Repeat Video / Photo Feed */}
        {loading && feed.length === 0 ? (
          <div className="grid grid-cols-2 gap-2.5 px-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[3/4] animate-pulse rounded-xl bg-neutral-200"
              />
            ))}
          </div>
        ) : filterTab === 'series' ? (
          <div className="grid grid-cols-2 gap-2.5 px-3 pb-4">
            {filteredDramas.map((drama) => (
              <button
                key={drama.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenDrama(drama.id);
                }}
                className="group text-left"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-neutral-900">
                  <img
                    src={drama.poster_url}
                    alt={lang === 'km' ? drama.title_km : drama.title_en}
                    className="h-full w-full object-cover transition-transform duration-300 group-active:scale-95"
                    loading="lazy"
                  />
                  <span className="absolute top-2 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                    {drama.genre}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-snug text-neutral-900">
                  {lang === 'km' ? drama.title_km : drama.title_en}
                </p>
                <div className="mt-1 flex items-center justify-between text-[11px] text-neutral-500">
                  <span>
                    {drama.total_episodes} {strings.episodes}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="h-3 w-3" />
                    {formatCount(drama.likes_count)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : randomizedItems.length === 0 ? (
          <div className="py-16 text-center text-sm font-medium text-neutral-500">
            {lang === 'km'
              ? 'មិនមានវីដេអូត្រូវនឹងការស្វែងរកទេ'
              : 'No matching videos found'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-4 px-3 pb-4">
            {randomizedItems.map((item) => {
              const isPhoto =
                (item.photo_urls && item.photo_urls.length > 0) ||
                item.stream_type === 'photo';
              const isWatched = watchedSet.has(item.id);
              const epTitle = (
                lang === 'km' ? item.title_km : item.title_en
              ).trim();
              const epCaption = (
                lang === 'km' ? item.caption_km : item.caption_en
              ).trim();
              const dramaTitle = (
                lang === 'km' ? item.drama_title_km : item.drama_title_en
              ).trim();
              const hasDistinctCaption =
                Boolean(epTitle) &&
                Boolean(epCaption) &&
                epTitle.toLowerCase() !== epCaption.toLowerCase();
              const altText = epTitle || epCaption || dramaTitle;

              const topBadge = item.is_favorite_drama
                ? 'Following'
                : item.is_pinned || item.likes_count >= 5000
                  ? 'Top liked'
                  : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    markEpisodeWatched(item.id);
                    setWatchedVersion((v) => v + 1);
                    onPlayEpisode(item.drama_id, item.episode_number, 0);
                  }}
                  className={`group flex flex-col text-left ${
                    isWatched ? 'opacity-80' : ''
                  }`}
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-neutral-900">
                    <DiscoverVideoThumb
                      videoUrl={item.video_url}
                      fallbackUrl={getFirstImageUrl(item)}
                      streamType={
                        isVideoUrl(item.video_url) && !getFirstImageUrl(item)
                          ? 'mp4'
                          : item.stream_type
                      }
                      alt={altText}
                    />

                    {topBadge && (
                      <span className="absolute top-2 left-2 z-10 rounded bg-black/50 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-xs">
                        {topBadge}
                      </span>
                    )}

                    {/* Bottom-right sound/photo badge matching TikTok */}
                    <span className="absolute right-2 bottom-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-xs">
                      {isPhoto ? (
                        <Copy className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </div>

                  {/* 2-Line Video Title + Caption */}
                  <p className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-neutral-800">
                    {hasDistinctCaption ? (
                      <>
                        <span className="font-bold text-black">{epTitle}</span>
                        {' · '}
                        {epCaption}
                      </>
                    ) : epTitle ? (
                      <span className="font-bold text-black">{epTitle}</span>
                    ) : (
                      epCaption || dramaTitle
                    )}
                  </p>

                  {/* Creator avatar + name + Likes footer */}
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {(item.author_photo_url || '').trim() ? (
                        <img
                          src={(item.author_photo_url || '').trim()}
                          alt=""
                          className="h-4 w-4 shrink-0 rounded-full object-cover"
                        />
                      ) : /^[A-Za-z0-9]$/.test(
                          Array.from((item.author_name || '').trim())[0] || '',
                        ) ? (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EA4C89] text-[9px] font-extrabold text-white">
                          {(
                            Array.from((item.author_name || '').trim())[0] || ''
                          ).toUpperCase()}
                        </span>
                      ) : (
                        <img
                          src={
                            (item.author_name || '').trim() && getFirstImageUrl(item)
                              ? getFirstImageUrl(item)
                              : adminPhotoUrl
                          }
                          alt=""
                          className="h-4 w-4 shrink-0 rounded-full object-cover"
                        />
                      )}
                      <span className="truncate font-medium text-neutral-700">
                        {(item.author_name || '').trim() || adminName}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium text-neutral-600">
                      <Heart className="h-3 w-3" />
                      <span>{formatCount(getDisplayEpisodeLikes(item))}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {/* Floating Telegram Incoming-Chat Ad on Discover screen */}
      <FloatingTelegramAd
        adminName={adminName}
        adminPhotoUrl={adminPhotoUrl}
        chatUrl={adminChatUrl}
        chatCta={adminProfile?.chat_cta}
        viewerUser={viewerUser}
        lang={lang}
        wrapperClassName="absolute inset-x-0 bottom-8 z-30"
      />
    </div>
  );
}

function DiscoverVideoThumb({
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
