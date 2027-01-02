import { Bookmark, Compass, Home, Plus, User as UserIcon } from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { VerticalPlayer } from './components/VerticalPlayer';
import {
  authenticateTelegram,
  getAdminStatus,
  getAppInfo,
  getDramas,
  getFavorites,
  getShotsFeed,
  getWatchHistory,
  saveNotifyPermission,
  toggleDramaFavorite,
  toggleEpisodeLike,
} from './lib/api';

const AdminModal = lazy(() =>
  import('./components/AdminModal').then((m) => ({ default: m.AdminModal })),
);
const AdminProfileModal = lazy(() =>
  import('./components/AdminProfileModal').then((m) => ({
    default: m.AdminProfileModal,
  })),
);
const DiscoverView = lazy(() =>
  import('./components/DiscoverView').then((m) => ({ default: m.DiscoverView })),
);
const DramaDetailModal = lazy(() =>
  import('./components/DramaDetailModal').then((m) => ({
    default: m.DramaDetailModal,
  })),
);
const MyListView = lazy(() =>
  import('./components/MyListView').then((m) => ({ default: m.MyListView })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView })),
);
const SearchModal = lazy(() =>
  import('./components/SearchModal').then((m) => ({ default: m.SearchModal })),
);
const ShareSheet = lazy(() =>
  import('./components/ShareSheet').then((m) => ({ default: m.ShareSheet })),
);

const FEED_CACHE_KEY = 'kissdrama_feed_cache_v2';
const DRAMAS_CACHE_KEY = 'kissdrama_dramas_cache_v1';
const ADMIN_PROFILE_CACHE_KEY = 'kissdrama_admin_profile_v1';

function readCachedJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeCachedJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}
import { t } from './lib/i18n';
import {
  getLaunchTarget,
  initTelegramWebApp,
  requestTelegramWriteAccess,
  triggerHaptic,
} from './lib/telegram';
import {
  buildSessionFeed,
  getWatchedEpisodeIds,
  markEpisodeWatched,
  mergeFreshFeedPreservingCurrent,
  syncWatchedEpisodeIds,
} from './lib/watched';
import type {
  AdminProfile,
  Drama,
  FeedItem,
  Lang,
  TabKey,
  User,
  WatchHistoryItem,
} from './types';

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('kissdrama_lang');
    return saved === 'en' || saved === 'km' ? saved : 'km';
  });

  // Start directly on the TikTok-style For You feed
  const [tab, setTab] = useState<TabKey>('shorts');

  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'telegram' | 'dev'>('dev');
  const [authReady, setAuthReady] = useState(false);

  const bootWatchedRef = useRef<Set<number>>(getWatchedEpisodeIds());
  const sessionWeightsRef = useRef<Map<number, number>>(new Map());
  const [initialBoot] = useState<{
    feed: FeedItem[];
    initialIndex: number;
  }>(() => {
    const cached = readCachedJson<FeedItem[]>(FEED_CACHE_KEY, []);
    const target = getLaunchTarget();
    if (target.dramaId || cached.length === 0) {
      return { feed: cached, initialIndex: 0 };
    }
    return buildSessionFeed(
      cached,
      bootWatchedRef.current,
      sessionWeightsRef.current,
    );
  });
  const [feed, setFeed] = useState<FeedItem[]>(initialBoot.feed);
  const [activeIndex, setActiveIndex] = useState(initialBoot.initialIndex);
  const activeIndexRef = useRef(initialBoot.initialIndex);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);
  const feedRef = useRef<FeedItem[]>(initialBoot.feed);
  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);
  const [feedLoading, setFeedLoading] = useState(() => feed.length === 0);
  const [resumeTimeSec, setResumeTimeSec] = useState(0);
  const [autoPlayNext, setAutoPlayNext] = useState(true);

  const [allDramas, setAllDramas] = useState<Drama[]>(() =>
    readCachedJson<Drama[]>(DRAMAS_CACHE_KEY, []),
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [favorites, setFavorites] = useState<Drama[]>([]);
  const [history, setHistory] = useState<WatchHistoryItem[]>([]);

  const [detailDramaId, setDetailDramaId] = useState<number | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [creatorProfileOpen, setCreatorProfileOpen] = useState(false);
  const [adminInitialView, setAdminInitialView] = useState<
    'post' | 'list' | 'newDrama' | 'profile'
  >('post');
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(() =>
    readCachedJson<AdminProfile | null>(ADMIN_PROFILE_CACHE_KEY, null),
  );
  const [miniAppLinkBase, setMiniAppLinkBase] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    title: string;
    dramaId: number;
    episodeNumber: number;
  } | null>(null);

  const strings = t(lang);

  useEffect(() => {
    localStorage.setItem('kissdrama_lang', lang);
  }, [lang]);

  useEffect(() => {
    const tgEnv = initTelegramWebApp();
    authenticateTelegram(tgEnv.initData)
      .then((res) => {
        setUser(res.user);
        setAuthMode(res.mode);
        if (res.user.is_admin) setIsAdmin(true);
        if (res.miniAppLinkBase) setMiniAppLinkBase(res.miniAppLinkBase);
        if (res.adminProfile) {
          setAdminProfile(res.adminProfile);
          writeCachedJson(ADMIN_PROFILE_CACHE_KEY, res.adminProfile);
        }
      })
      .catch((err) => {
        console.error('Auth error:', err);
        getAppInfo()
          .then((info) => {
            if (info.miniAppLinkBase) setMiniAppLinkBase(info.miniAppLinkBase);
            if (info.adminProfile) {
              setAdminProfile(info.adminProfile);
              writeCachedJson(ADMIN_PROFILE_CACHE_KEY, info.adminProfile);
            }
          })
          .catch(() => {});
      })
      .finally(() => setAuthReady(true));
  }, []);

  const refreshAdminAccess = useCallback(() => {
    if (!authReady) return;
    const savedKey = localStorage.getItem('kissdrama_admin_key') || undefined;
    getAdminStatus(savedKey)
      .then((res) => {
        setIsAdmin(Boolean(res.canManage));
        if (res.adminProfile) {
          setAdminProfile(res.adminProfile);
          writeCachedJson(ADMIN_PROFILE_CACHE_KEY, res.adminProfile);
        }
      })
      .catch(() => {});
  }, [authReady]);

  useEffect(() => {
    refreshAdminAccess();
  }, [refreshAdminAccess]);

  // Preconnect to external video/CDN origins (e.g. Cloudflare R2) as soon as feed loads
  useEffect(() => {
    const origins = new Set<string>();
    for (const item of feed.slice(0, 6)) {
      for (const raw of [item.video_url, item.thumbnail_url]) {
        if (raw && raw.startsWith('http')) {
          try {
            origins.add(new URL(raw).origin);
          } catch {
            // ignore malformed url
          }
        }
      }
    }
    for (const origin of origins) {
      if (origin === window.location.origin) continue;
      if (!document.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
        const pre = document.createElement('link');
        pre.rel = 'preconnect';
        pre.href = origin;
        pre.crossOrigin = 'anonymous';
        document.head.appendChild(pre);
      }
    }
  }, [feed]);

  // Parallel startup: fetch public feed & dramas immediately while auth runs
  useEffect(() => {
    const target = getLaunchTarget();
    const linkDramaId = target.dramaId;
    const linkEpNum = target.episodeNumber;

    getShotsFeed(linkDramaId)
      .then((res) => {
        if (linkDramaId) {
          setFeed(res.feed);
          writeCachedJson(FEED_CACHE_KEY, res.feed.slice(0, 24));
          if (linkEpNum) {
            const idx = res.feed.findIndex(
              (f) => f.drama_id === linkDramaId && f.episode_number === linkEpNum,
            );
            if (idx >= 0) setActiveIndex(idx);
          }
          return;
        }

        if (feedRef.current.length === 0) {
          const built = buildSessionFeed(
            res.feed,
            getWatchedEpisodeIds(),
            sessionWeightsRef.current,
          );
          setFeed(built.feed);
          setActiveIndex(built.initialIndex);
          writeCachedJson(FEED_CACHE_KEY, built.feed.slice(0, 120));
        } else {
          const synced = mergeFreshFeedPreservingCurrent(
            feedRef.current,
            res.feed,
            activeIndexRef.current,
            sessionWeightsRef.current,
          );
          setFeed(synced.feed);
          if (synced.activeIndex !== activeIndexRef.current) {
            setActiveIndex(synced.activeIndex);
          }
          writeCachedJson(FEED_CACHE_KEY, synced.feed.slice(0, 120));
        }
      })
      .catch((err) => console.error('Feed error:', err))
      .finally(() => setFeedLoading(false));

    getDramas()
      .then((res) => {
        setAllDramas(res.dramas);
        writeCachedJson(DRAMAS_CACHE_KEY, res.dramas);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!authReady) return;

    const target = getLaunchTarget();
    const linkDramaId = target.dramaId;
    const linkEpNum = target.episodeNumber;

    getShotsFeed(linkDramaId)
      .then((res) => {
        const serverWatchedIds = res.feed
          .filter((item) => item.is_watched)
          .map((item) => item.id);
        syncWatchedEpisodeIds(serverWatchedIds);
        for (const id of serverWatchedIds) {
          bootWatchedRef.current.add(id);
        }

        if (linkDramaId) {
          setFeed(res.feed);
          writeCachedJson(FEED_CACHE_KEY, res.feed.slice(0, 24));
          if (linkEpNum) {
            const idx = res.feed.findIndex(
              (f) => f.drama_id === linkDramaId && f.episode_number === linkEpNum,
            );
            if (idx >= 0) setActiveIndex(idx);
          }
          return;
        }

        if (feedRef.current.length === 0) {
          const built = buildSessionFeed(
            res.feed,
            getWatchedEpisodeIds(),
            sessionWeightsRef.current,
          );
          setFeed(built.feed);
          setActiveIndex(built.initialIndex);
          writeCachedJson(FEED_CACHE_KEY, built.feed.slice(0, 120));
        } else {
          const synced = mergeFreshFeedPreservingCurrent(
            feedRef.current,
            res.feed,
            activeIndexRef.current,
            sessionWeightsRef.current,
          );
          setFeed(synced.feed);
          if (synced.activeIndex !== activeIndexRef.current) {
            setActiveIndex(synced.activeIndex);
          }
          writeCachedJson(FEED_CACHE_KEY, synced.feed.slice(0, 120));
        }
      })
      .catch((err) => console.error('Feed error:', err))
      .finally(() => setFeedLoading(false));
  }, [authReady]);

  const refreshCatalog = useCallback(() => {
    if (!authReady) return;
    getDramas()
      .then((res) => {
        setAllDramas(res.dramas);
        writeCachedJson(DRAMAS_CACHE_KEY, res.dramas);
      })
      .catch(() => {});
    getShotsFeed()
      .then((res) => {
        if (feedRef.current.length === 0) {
          const built = buildSessionFeed(
            res.feed,
            getWatchedEpisodeIds(),
            sessionWeightsRef.current,
          );
          setFeed(built.feed);
          setActiveIndex(built.initialIndex);
          writeCachedJson(FEED_CACHE_KEY, built.feed.slice(0, 120));
        } else {
          const synced = mergeFreshFeedPreservingCurrent(
            feedRef.current,
            res.feed,
            activeIndexRef.current,
            sessionWeightsRef.current,
          );
          setFeed(synced.feed);
          if (synced.activeIndex !== activeIndexRef.current) {
            setActiveIndex(synced.activeIndex);
          }
          writeCachedJson(FEED_CACHE_KEY, synced.feed.slice(0, 120));
        }
      })
      .catch(() => {});
    getAppInfo()
      .then((info) => {
        if (info.adminProfile) {
          setAdminProfile(info.adminProfile);
          writeCachedJson(ADMIN_PROFILE_CACHE_KEY, info.adminProfile);
        }
      })
      .catch(() => {});
  }, [authReady]);

  // Load unfiltered catalog once auth settles (for per-user favorite flags)
  useEffect(() => {
    if (!authReady) return;
    getDramas()
      .then((res) => {
        setAllDramas(res.dramas);
        writeCachedJson(DRAMAS_CACHE_KEY, res.dramas);
      })
      .catch(() => {});
  }, [authReady]);

  const refreshMyList = useCallback(() => {
    if (!authReady) return;
    Promise.all([getFavorites(), getWatchHistory()])
      .then(([favRes, histRes]) => {
        setFavorites(favRes.dramas);
        setHistory(histRes.history);
        for (const h of histRes.history) {
          markEpisodeWatched(h.episode_id);
        }
      })
      .catch(() => {});
  }, [authReady]);

  useEffect(() => {
    if (tab === 'mylist' || tab === 'profile') {
      refreshMyList();
    }
  }, [tab, refreshMyList]);

  const handleToggleLike = useCallback(
    async (item: FeedItem, forceLike = false) => {
      if (forceLike && item.is_liked) return;
      triggerHaptic('light');

      const nextLiked = !item.is_liked;
      const delta = nextLiked ? 1 : -1;
      setFeed((prev) =>
        prev.map((f) =>
          f.id === item.id
            ? {
                ...f,
                is_liked: nextLiked,
                likes_count: Math.max(0, f.likes_count + delta),
              }
            : f,
        ),
      );

      try {
        const res = await toggleEpisodeLike(item.id);
        setFeed((prev) =>
          prev.map((f) =>
            f.id === item.id
              ? { ...f, is_liked: res.is_liked, likes_count: res.likes_count }
              : f,
          ),
        );
      } catch {
        setFeed((prev) =>
          prev.map((f) =>
            f.id === item.id
              ? { ...f, is_liked: item.is_liked, likes_count: item.likes_count }
              : f,
          ),
        );
      }
    },
    [],
  );

  const handleToggleFavorite = useCallback(
    async (dramaId: number) => {
      triggerHaptic('medium');
      try {
        const res = await toggleDramaFavorite(dramaId);
        setFeed((prev) =>
          prev.map((f) =>
            f.drama_id === dramaId
              ? { ...f, is_favorite_drama: res.is_favorite }
              : f,
          ),
        );
        setAllDramas((prev) =>
          prev.map((d) =>
            d.id === dramaId ? { ...d, is_favorite: res.is_favorite } : d,
          ),
        );
        if (tab === 'mylist') {
          refreshMyList();
        }
        // Ask for Telegram notification permission when user taps + Follow
        if (res.is_favorite && user && !user.can_notify) {
          requestTelegramWriteAccess().then((allowed) => {
            if (allowed) {
              saveNotifyPermission(true)
                .then(() =>
                  setUser((prev) => (prev ? { ...prev, can_notify: true } : prev)),
                )
                .catch(() => {});
            }
          });
        }
      } catch {
        // Ignore unauthenticated error
      }
    },
    [tab, user, refreshMyList],
  );

  const handleOpenDramaDetail = useCallback((id: number) => {
    setDetailDramaId(id);
  }, []);

  const handleOpenCreatorProfile = useCallback(() => {
    triggerHaptic('light');
    setCreatorProfileOpen(true);
  }, []);

  const handleShareItem = useCallback(
    (item: FeedItem) => {
      setShareTarget({
        title: lang === 'km' ? item.drama_title_km : item.drama_title_en,
        dramaId: item.drama_id,
        episodeNumber: item.episode_number,
      });
    },
    [lang],
  );

  async function handleEnableFollowAlerts() {
    triggerHaptic('medium');
    const allowed = await requestTelegramWriteAccess();
    if (allowed) {
      await saveNotifyPermission(true).catch(() => {});
      setUser((prev) => (prev ? { ...prev, can_notify: true } : prev));
    }
  }

  async function jumpToDramaEpisode(
    dramaId: number,
    episodeNumber = 1,
    resumeSec = 0,
  ) {
    triggerHaptic('light');
    setDetailDramaId(null);
    setSearchOpen(false);
    setCreatorProfileOpen(false);
    setTab('shorts');
    setResumeTimeSec(resumeSec);

    const existingIdx = feed.findIndex(
      (f) => f.drama_id === dramaId && f.episode_number === episodeNumber,
    );
    if (existingIdx >= 0) {
      setActiveIndex(existingIdx);
      return;
    }

    if (feed.length === 0) {
      setFeedLoading(true);
    }
    try {
      const res = await getShotsFeed(dramaId);
      setFeed(res.feed);
      writeCachedJson(FEED_CACHE_KEY, res.feed.slice(0, 24));
      const targetIdx = res.feed.findIndex(
        (f) => f.drama_id === dramaId && f.episode_number === episodeNumber,
      );
      setActiveIndex(targetIdx >= 0 ? targetIdx : 0);
    } finally {
      setFeedLoading(false);
    }
  }

  function switchTab(nextTab: TabKey) {
    triggerHaptic('light');
    setCreatorProfileOpen(false);
    setTab(nextTab);
  }

  const handleRefreshFeed = useCallback(() => {
    const excludeId = feedRef.current[activeIndexRef.current]?.id;
    sessionWeightsRef.current = new Map();
    setResumeTimeSec(0);

    if (feedRef.current.length > 0) {
      const rebuilt = buildSessionFeed(
        feedRef.current,
        getWatchedEpisodeIds(),
        sessionWeightsRef.current,
        excludeId,
      );
      setFeed(rebuilt.feed);
      setActiveIndex(0);
      writeCachedJson(FEED_CACHE_KEY, rebuilt.feed.slice(0, 120));
    }

    getShotsFeed()
      .then((res) => {
        if (feedRef.current.length === 0) {
          const rebuilt = buildSessionFeed(
            res.feed,
            getWatchedEpisodeIds(),
            sessionWeightsRef.current,
            excludeId,
          );
          setFeed(rebuilt.feed);
          setActiveIndex(0);
          writeCachedJson(FEED_CACHE_KEY, rebuilt.feed.slice(0, 120));
          return;
        }
        const synced = mergeFreshFeedPreservingCurrent(
          feedRef.current,
          res.feed,
          activeIndexRef.current,
          sessionWeightsRef.current,
        );
        setFeed(synced.feed);
        writeCachedJson(FEED_CACHE_KEY, synced.feed.slice(0, 120));
      })
      .catch(() => {});
  }, []);

  const searchResults = searchQuery.trim()
    ? allDramas.filter((d) => {
        const q = searchQuery.trim().toLowerCase();
        return (
          d.title_en.toLowerCase().includes(q) ||
          d.title_km.toLowerCase().includes(q) ||
          d.genre.toLowerCase().includes(q) ||
          d.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
    : allDramas;

  const hotDramas = [...allDramas].sort((a, b) => b.views_count - a.views_count);

  return (
    <div className="relative mx-auto flex h-full w-full max-w-md flex-col overflow-hidden bg-black shadow-2xl sm:border-x sm:border-white/10">
      <main className="relative min-h-0 flex-1">
        <Suspense fallback={null}>
          {tab === 'discover' && (
            <DiscoverView
              feed={feed}
              dramas={allDramas}
              adminProfile={adminProfile}
              viewerUser={user}
              lang={lang}
              loading={feedLoading}
              isAdmin={isAdmin}
              onBackHome={() => switchTab('shorts')}
              onOpenCreatorProfile={() => {
                triggerHaptic('light');
                setCreatorProfileOpen(true);
              }}
              onAdminAdd={() => {
                triggerHaptic('light');
                setAdminInitialView('post');
                setAdminOpen(true);
              }}
              onOpenDrama={(id) => setDetailDramaId(id)}
              onPlayEpisode={jumpToDramaEpisode}
            />
          )}

          {tab === 'shorts' && (
            <VerticalPlayer
              feed={feed}
              activeIndex={activeIndex}
              lang={lang}
              autoPlayNext={autoPlayNext}
              loading={feedLoading}
              isAdmin={isAdmin}
              currentUser={user}
              adminProfile={adminProfile}
              resumeTimeSec={resumeTimeSec}
              onRefreshFeed={handleRefreshFeed}
              onChangeIndex={(idx) => {
                setResumeTimeSec(0);
                setActiveIndex(idx);
              }}
              onToggleLike={handleToggleLike}
              onToggleFavorite={handleToggleFavorite}
              onOpenDramaDetail={handleOpenDramaDetail}
              onOpenCreatorProfile={handleOpenCreatorProfile}
              onJumpToDramaEpisode={(dramaId, epNum) =>
                jumpToDramaEpisode(dramaId, epNum, 0)
              }
              onCommentCountChange={(episodeId, totalCount) =>
                setFeed((prev) =>
                  prev.map((f) =>
                    f.id === episodeId ? { ...f, comments_count: totalCount } : f,
                  ),
                )
              }
              onShareItem={handleShareItem}
              onOpenSearch={(q) => {
                if (typeof q === 'string') setSearchQuery(q);
                setSearchOpen(true);
              }}
              onOpenDiscover={() => switchTab('discover')}
            />
          )}

          {tab === 'mylist' && (
            <MyListView
              lang={lang}
              history={history}
              favorites={favorites}
              onPlayEpisode={jumpToDramaEpisode}
              onOpenDrama={(id) => setDetailDramaId(id)}
              onGoDiscover={() => switchTab('discover')}
            />
          )}

          {tab === 'profile' && (
            <ProfileView
              user={user}
              adminProfile={adminProfile}
              authMode={authMode}
              isAdmin={isAdmin}
              lang={lang}
              autoPlayNext={autoPlayNext}
              feed={feed}
              favorites={favorites}
              history={history}
              onChangeLang={setLang}
              onToggleAutoPlayNext={() => setAutoPlayNext((v) => !v)}
              onRequestFollowAlerts={handleEnableFollowAlerts}
              onOpenAdmin={() => {
                setAdminInitialView('post');
                setAdminOpen(true);
              }}
              onEditAdminProfile={() => {
                setAdminInitialView('profile');
                setAdminOpen(true);
              }}
              onOpenShareProfile={() => {
                const first = feed[0];
                if (first) {
                  setShareTarget({
                    title: lang === 'km' ? first.drama_title_km : first.drama_title_en,
                    dramaId: first.drama_id,
                    episodeNumber: first.episode_number,
                  });
                } else {
                  setShareTarget({
                    title: strings.appName,
                    dramaId: 0,
                    episodeNumber: 1,
                  });
                }
              }}
              onPlayEpisode={jumpToDramaEpisode}
              onOpenDrama={(id) => setDetailDramaId(id)}
            />
          )}

          {/* TikTok Creator / Admin Profile View (kept inside main so bottom bar stays visible) */}
          {creatorProfileOpen && (
            <AdminProfileModal
              open={creatorProfileOpen}
              lang={lang}
              isAdmin={isAdmin}
              user={user}
              adminProfile={adminProfile}
              feed={feed}
              currentEpisodeId={feed[activeIndex]?.id ?? null}
              onClose={() => setCreatorProfileOpen(false)}
              onFollowAlerts={handleEnableFollowAlerts}
              onShare={() => {
                const first = feed[activeIndex] || feed[0];
                setShareTarget({
                  title: adminProfile?.name || strings.appName,
                  dramaId: first?.drama_id ?? 0,
                  episodeNumber: first?.episode_number ?? 1,
                });
              }}
              onPlayEpisode={jumpToDramaEpisode}
            />
          )}
        </Suspense>
      </main>

      {/* TikTok-style 5-tab Bottom Navigation Bar */}
      <nav
        className={`z-40 grid grid-cols-5 items-center border-t px-1 backdrop-blur-lg safe-bottom transition-colors ${
          tab === 'profile' || tab === 'discover' || creatorProfileOpen
            ? 'border-neutral-200 bg-white text-black'
            : 'border-white/10 bg-black/95 text-white'
        }`}
      >
        <NavButton
          active={!creatorProfileOpen && tab === 'shorts'}
          lightTheme={tab === 'profile' || tab === 'discover' || creatorProfileOpen}
          label={strings.tabHome}
          icon={
            <Home
              className={`h-5 w-5 ${!creatorProfileOpen && tab === 'shorts' ? 'fill-current' : ''}`}
            />
          }
          onClick={() => {
            if (creatorProfileOpen) {
              switchTab('shorts');
            } else if (tab === 'shorts') {
              triggerHaptic('medium');
              handleRefreshFeed();
            } else {
              switchTab('shorts');
            }
          }}
        />
        <NavButton
          active={!creatorProfileOpen && tab === 'discover'}
          lightTheme={tab === 'profile' || tab === 'discover' || creatorProfileOpen}
          label={strings.tabDiscover}
          icon={<Compass className="h-5 w-5" />}
          onClick={() => switchTab('discover')}
        />

        {/* Center TikTok (+) Post / Admin Button (Search for regular viewers, Admin Studio for Admin) */}
        <div className="flex items-center justify-center py-1.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              if (isAdmin) {
                setAdminInitialView('post');
                setAdminOpen(true);
              } else {
                setCreatorProfileOpen(false);
                setSearchOpen(true);
              }
            }}
            aria-label={isAdmin ? strings.adminStudio : strings.searchPlaceholder}
            className={`relative flex h-7 w-11 items-center justify-center rounded-lg shadow-[_-3px_0_0_#25F4EE,3px_0_0_#FE2C55] transition-transform active:scale-90 ${
              tab === 'profile' || tab === 'discover' || creatorProfileOpen
                ? 'bg-black text-white'
                : 'bg-white text-black'
            }`}
          >
            <Plus className="h-5 w-5 stroke-[2.8]" />
          </button>
        </div>

        <NavButton
          active={!creatorProfileOpen && tab === 'mylist'}
          lightTheme={tab === 'profile' || tab === 'discover' || creatorProfileOpen}
          label={strings.tabMyList}
          icon={
            <Bookmark
              className={`h-5 w-5 ${!creatorProfileOpen && tab === 'mylist' ? 'fill-current' : ''}`}
            />
          }
          onClick={() => switchTab('mylist')}
        />
        <NavButton
          active={!creatorProfileOpen && tab === 'profile'}
          lightTheme={tab === 'profile' || tab === 'discover' || creatorProfileOpen}
          label={strings.tabProfile}
          icon={
            <UserIcon
              className={`h-5 w-5 ${!creatorProfileOpen && tab === 'profile' ? 'fill-current' : ''}`}
            />
          }
          onClick={() => switchTab('profile')}
        />
      </nav>

      <Suspense fallback={null}>
        {/* ReelShort-style Search Modal */}
        {searchOpen && (
          <SearchModal
            open={searchOpen}
            lang={lang}
            query={searchQuery}
            results={searchResults}
            hotDramas={hotDramas}
            onChangeQuery={setSearchQuery}
            onSelectDrama={(id) => {
              setSearchOpen(false);
              setDetailDramaId(id);
            }}
            onClose={() => setSearchOpen(false)}
          />
        )}

        {/* Drama Detail Sheet */}
        {detailDramaId !== null && (
          <DramaDetailModal
            dramaId={detailDramaId}
            lang={lang}
            isAdmin={isAdmin}
            telegramUrl={adminProfile?.chat_url}
            onClose={() => setDetailDramaId(null)}
            onPlayEpisode={jumpToDramaEpisode}
            onToggleFavorite={handleToggleFavorite}
            onShareDrama={(title, dramaId, episodeNumber) =>
              setShareTarget({ title, dramaId, episodeNumber })
            }
            onDramaUpdated={refreshCatalog}
          />
        )}

        {/* Real Share Sheet (Copy Mini App link, Telegram, Facebook, WhatsApp, OS Apps) */}
        {shareTarget !== null && (
          <ShareSheet
            open={shareTarget !== null}
            lang={lang}
            title={shareTarget?.title || ''}
            dramaId={shareTarget?.dramaId ?? null}
            episodeNumber={shareTarget?.episodeNumber || 1}
            miniAppLinkBase={miniAppLinkBase}
            onClose={() => setShareTarget(null)}
          />
        )}

        {/* Admin Studio Modal */}
        {adminOpen && (
          <AdminModal
            open={adminOpen}
            lang={lang}
            dramas={allDramas}
            initialView={adminInitialView}
            onClose={() => {
              setAdminOpen(false);
              refreshAdminAccess();
            }}
            onChanged={refreshCatalog}
          />
        )}
      </Suspense>
    </div>
  );
}

function NavButton({
  active,
  lightTheme = false,
  label,
  icon,
  onClick,
}: {
  active: boolean;
  lightTheme?: boolean;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  const colorClass = lightTheme
    ? active
      ? 'text-black'
      : 'text-neutral-500 hover:text-black'
    : active
      ? 'text-white'
      : 'text-white/55 hover:text-white';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-0.5 py-2 transition-colors ${colorClass}`}
    >
      {icon}
      <span className="text-[10px] font-bold">{label}</span>
    </button>
  );
}
export default App;
