import { Bookmark, Compass, Home, Plus, User as UserIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminModal } from './components/AdminModal';
import { DiscoverView } from './components/DiscoverView';
import { DramaDetailModal } from './components/DramaDetailModal';
import { MyListView } from './components/MyListView';
import { ProfileView } from './components/ProfileView';
import { SearchModal } from './components/SearchModal';
import { ShareSheet } from './components/ShareSheet';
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
import { t } from './lib/i18n';
import {
  getLaunchTarget,
  initTelegramWebApp,
  requestTelegramWriteAccess,
  triggerHaptic,
} from './lib/telegram';
import type {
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

  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [feedLoading, setFeedLoading] = useState(true);
  const [resumeTimeSec, setResumeTimeSec] = useState(0);
  const [autoPlayNext, setAutoPlayNext] = useState(true);

  const [allDramas, setAllDramas] = useState<Drama[]>([]);
  const [dramas, setDramas] = useState<Drama[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [dramasLoading, setDramasLoading] = useState(true);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [favorites, setFavorites] = useState<Drama[]>([]);
  const [history, setHistory] = useState<WatchHistoryItem[]>([]);

  const [detailDramaId, setDetailDramaId] = useState<number | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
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
      })
      .catch((err) => {
        console.error('Auth error:', err);
        getAppInfo()
          .then((info) => {
            if (info.miniAppLinkBase) setMiniAppLinkBase(info.miniAppLinkBase);
          })
          .catch(() => {});
      })
      .finally(() => setAuthReady(true));
  }, []);

  const refreshAdminAccess = useCallback(() => {
    if (!authReady) return;
    const savedKey = localStorage.getItem('kissdrama_admin_key') || undefined;
    getAdminStatus(savedKey)
      .then((res) => setIsAdmin(Boolean(res.canManage)))
      .catch(() => {});
  }, [authReady]);

  useEffect(() => {
    refreshAdminAccess();
  }, [refreshAdminAccess]);

  useEffect(() => {
    if (!authReady) return;

    const target = getLaunchTarget();
    const linkDramaId = target.dramaId;
    const linkEpNum = target.episodeNumber;

    setFeedLoading(true);
    getShotsFeed(linkDramaId)
      .then((res) => {
        setFeed(res.feed);
        if (linkDramaId && linkEpNum) {
          const idx = res.feed.findIndex(
            (f) => f.drama_id === linkDramaId && f.episode_number === linkEpNum,
          );
          if (idx >= 0) setActiveIndex(idx);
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
        if (res.genres.length > 0) setGenres(res.genres);
      })
      .catch(() => {});
    getDramas({ genre: selectedGenre })
      .then((res) => {
        setDramas(res.dramas);
      })
      .catch(() => {});
    getShotsFeed()
      .then((res) => setFeed(res.feed))
      .catch(() => {});
  }, [authReady, selectedGenre]);

  // Load unfiltered catalog once for Hero / TOP / Hot Movie modal
  useEffect(() => {
    if (!authReady) return;
    getDramas()
      .then((res) => {
        setAllDramas(res.dramas);
        if (res.genres.length > 0) setGenres(res.genres);
      })
      .catch(() => {});
  }, [authReady]);

  // Filtered dramas for Discover grid
  useEffect(() => {
    if (!authReady) return;
    setDramasLoading(true);
    getDramas({ genre: selectedGenre })
      .then((res) => {
        setDramas(res.dramas);
        if (res.genres.length > 0) setGenres(res.genres);
      })
      .catch((err) => console.error('Dramas error:', err))
      .finally(() => setDramasLoading(false));
  }, [authReady, selectedGenre]);

  const refreshMyList = useCallback(() => {
    if (!authReady) return;
    Promise.all([getFavorites(), getWatchHistory()])
      .then(([favRes, histRes]) => {
        setFavorites(favRes.dramas);
        setHistory(histRes.history);
      })
      .catch(() => {});
  }, [authReady]);

  useEffect(() => {
    if (tab === 'mylist' || tab === 'profile') {
      refreshMyList();
    }
  }, [tab, refreshMyList]);

  async function handleToggleLike(item: FeedItem, forceLike = false) {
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
  }

  async function handleToggleFavorite(dramaId: number) {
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
      setDramas((prev) =>
        prev.map((d) =>
          d.id === dramaId ? { ...d, is_favorite: res.is_favorite } : d,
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
  }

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
    setTab('shorts');
    setResumeTimeSec(resumeSec);

    const existingIdx = feed.findIndex(
      (f) => f.drama_id === dramaId && f.episode_number === episodeNumber,
    );
    if (existingIdx >= 0) {
      setActiveIndex(existingIdx);
      return;
    }

    setFeedLoading(true);
    try {
      const res = await getShotsFeed(dramaId);
      setFeed(res.feed);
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
    setTab(nextTab);
  }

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
        {tab === 'discover' && (
          <DiscoverView
            dramas={dramas}
            allDramas={allDramas}
            genres={genres}
            selectedGenre={selectedGenre}
            lang={lang}
            loading={dramasLoading}
            onChangeGenre={setSelectedGenre}
            onToggleLang={() => setLang((l) => (l === 'km' ? 'en' : 'km'))}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenDrama={(id) => setDetailDramaId(id)}
            onPlayDrama={(id, ep = 1) => jumpToDramaEpisode(id, ep, 0)}
          />
        )}

        {tab === 'shorts' && (
          <VerticalPlayer
            feed={feed}
            activeIndex={activeIndex}
            lang={lang}
            autoPlayNext={autoPlayNext}
            loading={feedLoading}
            currentUser={user}
            resumeTimeSec={resumeTimeSec}
            onChangeIndex={(idx) => {
              setResumeTimeSec(0);
              setActiveIndex(idx);
            }}
            onToggleLike={handleToggleLike}
            onToggleFavorite={handleToggleFavorite}
            onOpenDramaDetail={(id) => setDetailDramaId(id)}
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
            onShareItem={(item) =>
              setShareTarget({
                title: lang === 'km' ? item.drama_title_km : item.drama_title_en,
                dramaId: item.drama_id,
                episodeNumber: item.episode_number,
              })
            }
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
            onOpenAdmin={() => setAdminOpen(true)}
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
      </main>

      {/* TikTok-style 5-tab Bottom Navigation Bar */}
      <nav
        className={`z-40 grid grid-cols-5 items-center border-t px-1 backdrop-blur-lg safe-bottom transition-colors ${
          tab === 'profile'
            ? 'border-neutral-200 bg-white text-black'
            : 'border-white/10 bg-black/95 text-white'
        }`}
      >
        <NavButton
          active={tab === 'shorts'}
          lightTheme={tab === 'profile'}
          label={strings.tabHome}
          icon={<Home className={`h-5 w-5 ${tab === 'shorts' ? 'fill-current' : ''}`} />}
          onClick={() => switchTab('shorts')}
        />
        <NavButton
          active={tab === 'discover'}
          lightTheme={tab === 'profile'}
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
                setAdminOpen(true);
              } else {
                setSearchOpen(true);
              }
            }}
            aria-label={isAdmin ? strings.adminStudio : strings.searchPlaceholder}
            className={`relative flex h-7 w-11 items-center justify-center rounded-lg shadow-[_-3px_0_0_#25F4EE,3px_0_0_#FE2C55] transition-transform active:scale-90 ${
              tab === 'profile' ? 'bg-black text-white' : 'bg-white text-black'
            }`}
          >
            <Plus className="h-5 w-5 stroke-[2.8]" />
          </button>
        </div>

        <NavButton
          active={tab === 'mylist'}
          lightTheme={tab === 'profile'}
          label={strings.tabMyList}
          icon={<Bookmark className={`h-5 w-5 ${tab === 'mylist' ? 'fill-current' : ''}`} />}
          onClick={() => switchTab('mylist')}
        />
        <NavButton
          active={tab === 'profile'}
          lightTheme={tab === 'profile'}
          label={strings.tabProfile}
          icon={<UserIcon className={`h-5 w-5 ${tab === 'profile' ? 'fill-current' : ''}`} />}
          onClick={() => switchTab('profile')}
        />
      </nav>

      {/* ReelShort-style Search Modal */}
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

      {/* Drama Detail Sheet */}
      <DramaDetailModal
        dramaId={detailDramaId}
        lang={lang}
        onClose={() => setDetailDramaId(null)}
        onPlayEpisode={jumpToDramaEpisode}
        onToggleFavorite={handleToggleFavorite}
        onShareDrama={(title, dramaId, episodeNumber) =>
          setShareTarget({ title, dramaId, episodeNumber })
        }
      />

      {/* Real Share Sheet (Copy Mini App link, Telegram, Facebook, WhatsApp, OS Apps) */}
      <ShareSheet
        open={shareTarget !== null}
        lang={lang}
        title={shareTarget?.title || ''}
        dramaId={shareTarget?.dramaId ?? null}
        episodeNumber={shareTarget?.episodeNumber || 1}
        miniAppLinkBase={miniAppLinkBase}
        onClose={() => setShareTarget(null)}
      />

      {/* Admin Studio Modal */}
      <AdminModal
        open={adminOpen}
        lang={lang}
        dramas={allDramas}
        onClose={() => {
          setAdminOpen(false);
          refreshAdminAccess();
        }}
        onChanged={refreshCatalog}
      />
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
