import {
  BadgeCheck,
  Bell,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Globe,
  Heart,
  Lock,
  Menu,
  MessageCircle,
  Pencil,
  QrCode,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatCount, getDisplayEpisodeViews, t } from '../lib/i18n';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import {
  getCachedVideoThumb,
  requestVideoThumbSnapshot,
} from '../lib/videoThumb';
import type {
  AdminProfile,
  Drama,
  FeedItem,
  Lang,
  User,
  WatchHistoryItem,
} from '../types';

type ProfileTab = 'videos' | 'history' | 'saved' | 'liked';

interface ProfileViewProps {
  user: User | null;
  adminProfile: AdminProfile | null;
  authMode: 'telegram' | 'dev';
  isAdmin: boolean;
  lang: Lang;
  autoPlayNext: boolean;
  feed: FeedItem[];
  favorites: Drama[];
  history: WatchHistoryItem[];
  onChangeLang: (lang: Lang) => void;
  onToggleAutoPlayNext: () => void;
  onRequestFollowAlerts: () => void;
  onOpenAdmin: () => void;
  onEditAdminProfile: () => void;
  onOpenShareProfile: () => void;
  onPlayEpisode: (dramaId: number, episodeNumber?: number, resumeSec?: number) => void;
  onOpenDrama: (dramaId: number) => void;
}

export function ProfileView({
  user,
  adminProfile,
  authMode,
  isAdmin,
  lang,
  autoPlayNext,
  feed,
  favorites,
  history,
  onChangeLang,
  onToggleAutoPlayNext,
  onRequestFollowAlerts,
  onOpenAdmin,
  onEditAdminProfile,
  onOpenShareProfile,
  onPlayEpisode,
  onOpenDrama,
}: ProfileViewProps) {
  const strings = t(lang);

  // Default to our uploaded posts grid right away
  const [activeTab, setActiveTab] = useState<ProfileTab>('videos');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [idTapCount, setIdTapCount] = useState(0);

  const userName = user
    ? `${user.first_name}${user.last_name ? ` ${user.last_name}` : ''}`
    : 'Friend';
  const userInitial = (user?.first_name || 'U').slice(0, 1).toUpperCase();

  const adminName = adminProfile?.name || 'ផួង ស្រីលីន';
  const adminHandle = adminProfile?.username
    ? `@${adminProfile.username.replace(/^@/, '')}`
    : '@EE_LinFaa';
  const adminChatUrl =
    adminProfile?.chat_url || `https://t.me/${adminHandle.replace(/^@/, '')}`;
  const adminBio = adminProfile?.bio || strings.defaultBio;
  const adminPhotoUrl = adminProfile?.photo_url || '/posters/admin-avatar.jpg';
  const bubbleNote = adminProfile?.note || 'ឆាតមកអូន 😘';
  const badgeText = adminProfile?.badge_text || strings.intimateBadge;
  const chatCtaText = adminProfile?.chat_cta || strings.chatAdmin;
  const adminFollowersCount = Math.max(
    100_000,
    adminProfile?.followers_count || 128_400,
  );
  const adminLikesCount = useMemo(() => {
    if (adminProfile?.likes_count) return adminProfile.likes_count;
    const sum = feed.reduce((acc, item) => acc + (item.likes_count || 0), 0);
    return 158_000 + sum;
  }, [adminProfile?.likes_count, feed]);

  const profilePosts = useMemo(() => {
    const visible = feed.filter((item) => item.show_on_profile !== false);
    const hasExplicitPin = visible.some((item) => item.is_pinned);
    if (!hasExplicitPin) return visible;
    return [
      ...visible.filter((item) => item.is_pinned),
      ...visible.filter((item) => !item.is_pinned),
    ];
  }, [feed]);
  const likedVideos = useMemo(() => feed.filter((item) => item.is_liked), [feed]);

  const episodeThumbById = useMemo(() => {
    const map = new Map<number, { thumbnail_url: string; views_count: number }>();
    for (const item of feed) {
      map.set(item.id, {
        thumbnail_url: item.thumbnail_url || item.drama_poster_url,
        views_count: item.views_count,
      });
    }
    return map;
  }, [feed]);

  function handleChatAdmin() {
    triggerHaptic('medium');
    openTelegramChatUrl(adminChatUrl);
  }

  function openEditAdminProfile() {
    triggerHaptic('light');
    onEditAdminProfile();
  }

  function handleSwitchProfileTab(next: ProfileTab) {
    triggerHaptic('light');
    setActiveTab(next);
  }

  return (
    <div className="relative h-full overflow-y-auto bg-white text-black no-scrollbar safe-top">
      <div className="mx-auto max-w-md pb-6">
        {/* Top Action Icons Row (TikTok Header) */}
        <div className="flex items-center justify-between px-4 pt-2 pb-0.5">
          {isAdmin ? (
            <button
              type="button"
              onClick={openEditAdminProfile}
              aria-label={strings.editProfileTitle}
              className="-ml-1.5 flex h-9 w-9 items-center justify-center rounded-full text-black active:bg-neutral-100"
            >
              <Pencil className="h-[19px] w-[19px] stroke-[2.1]" />
            </button>
          ) : (
            <div className="h-9 w-9" />
          )}

          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => handleSwitchProfileTab('history')}
              aria-label={strings.historyTab}
              className="flex h-9 w-9 items-center justify-center rounded-full text-black active:bg-neutral-100"
            >
              <Calendar className="h-[22px] w-[22px] stroke-[1.9]" />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onOpenShareProfile();
              }}
              aria-label={strings.share}
              className="flex h-9 w-9 items-center justify-center rounded-full text-black active:bg-neutral-100"
            >
              <UserPlus className="h-[22px] w-[22px] stroke-[1.9]" />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSettingsOpen(true);
              }}
              aria-label={strings.settingsMenu}
              className="-mr-1.5 flex h-9 w-9 items-center justify-center rounded-full text-black active:bg-neutral-100"
            >
              <Menu className="h-[24px] w-[24px] stroke-[2.1]" />
            </button>
          </div>
        </div>

        {/* Intimate Admin + User Profile Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-1">
          <div className="min-w-0 flex-1">
            {/* Admin Display Name + Verified + Online indicator */}
            <button
              type="button"
              onClick={handleChatAdmin}
              className="flex max-w-full items-center gap-1.5 text-left active:opacity-80"
            >
              <h1 className="truncate text-[23px] leading-[1.15] font-extrabold tracking-tight text-black">
                {adminName}
              </h1>
              <BadgeCheck
                className="animate-verify-rainbow h-[19px] w-[19px] shrink-0"
                fill="currentColor"
                stroke="#ffffff"
                strokeWidth={2.2}
              />
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 ring-2 ring-emerald-100" />
            </button>

            {/* @admin_handle + Friendly Mutual Connection Badge with User */}
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleChatAdmin}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-neutral-500 active:opacity-70"
              >
                <span className="truncate">{adminHandle}</span>
                <QrCode className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              </button>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FE2C55]/10 px-2 py-0.5 text-[11px] font-bold text-[#FE2C55]">
                <Heart className="h-2.5 w-2.5 fill-[#FE2C55] text-[#FE2C55]" />
                <span>
                  {badgeText} • {userName}
                </span>
              </span>
            </div>

            {/* Warm Bio inviting user to chat */}
            <button
              type="button"
              onClick={handleChatAdmin}
              className="mt-2.5 block max-w-full text-left text-[13.5px] leading-snug font-medium text-neutral-900 active:opacity-75"
            >
              {adminBio}
            </button>
          </div>

          {/* Right: Overlapping Intimate Dual Avatars (Admin + User) */}
          <div className="relative mt-1 shrink-0 pt-5 pr-0.5">
            {/* Floating thought bubble */}
            <button
              type="button"
              onClick={handleChatAdmin}
              className="absolute top-0 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-white px-2.5 py-1 text-center text-[11px] leading-tight font-bold text-[#FE2C55] shadow-[0_3px_12px_rgba(0,0,0,0.12)] ring-1 ring-[#FE2C55]/20 active:scale-95"
            >
              {bubbleNote}
              <span className="absolute -bottom-1 left-4 h-2 w-2 rounded-full bg-white shadow-sm ring-1 ring-black/5" />
            </button>

            <div className="relative flex items-center">
              {/* Admin Circular Avatar with chat & online indicators attached to Admin */}
              <button
                type="button"
                onClick={handleChatAdmin}
                aria-label={strings.chatAdmin}
                className="relative z-10 h-[76px] w-[76px] shrink-0 rounded-full bg-gradient-to-br from-[#FE2C55] via-[#ff6b81] to-[#20D5EC] p-[2.5px] shadow-md active:scale-95"
              >
                <span className="block h-full w-full overflow-hidden rounded-full bg-white ring-[1.5px] ring-white">
                  <img
                    src={adminPhotoUrl}
                    alt={adminName}
                    className="h-full w-full object-cover"
                  />
                </span>
                <span className="absolute top-0.5 left-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                <span className="absolute -bottom-0.5 left-0 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-[#FE2C55] text-white shadow ring-2 ring-white">
                  <MessageCircle className="h-3.5 w-3.5 fill-white" />
                </span>
              </button>

              {/* User Circular Avatar cleanly overlapping on the right (no icon badge on User) */}
              <div className="relative z-10 -ml-4 mt-6 h-[48px] w-[48px] shrink-0 overflow-hidden rounded-full bg-neutral-100 ring-[3px] ring-white shadow-md">
                {user?.photo_url ? (
                  <img
                    src={user.photo_url}
                    alt={userName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-700 to-neutral-900 text-sm font-black text-white">
                    {user?.first_name ? (
                      userInitial
                    ) : (
                      <UserIcon className="h-5 w-5 text-white/90" />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Chat with Admin + Follow Action Row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 px-4">
          <button
            type="button"
            onClick={handleChatAdmin}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#FE2C55] px-4 py-2 text-[13px] font-bold text-white shadow-sm active:scale-[0.98]"
          >
            <MessageCircle className="h-4 w-4 fill-white" />
            <span>{chatCtaText}</span>
          </button>

          {user?.can_notify ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3.5 py-2 text-[12.5px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              <Check className="h-3.5 w-3.5" />
              <span>{strings.saved}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={onRequestFollowAlerts}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F1F1F2] px-4 py-2 text-[13px] font-bold text-black active:bg-neutral-200"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>{strings.followAlertsBtn}</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onOpenAdmin();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-black px-3.5 py-2 text-[13px] font-bold text-white active:scale-95"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#20D5EC]" />
              <span>Studio</span>
            </button>
          )}
        </div>

        {/* Subtle compact Admin 100K+ Followers bar below Profile (User has NO follow count) */}
        <div className="mt-2.5 flex items-center gap-3 px-4 text-[12px] text-neutral-500">
          <div className="inline-flex items-center gap-1">
            <span className="font-extrabold text-neutral-800">
              {formatCount(adminFollowersCount)}
            </span>
            <span>{strings.adminFollowersLabel}</span>
          </div>
          <span className="text-neutral-300">•</span>
          <div className="inline-flex items-center gap-1">
            <span className="font-extrabold text-neutral-800">
              {formatCount(adminLikesCount)}
            </span>
            <span>{strings.likesLabel}</span>
          </div>
        </div>

        {/* 4-Icon TikTok Profile Tabs */}
        <div className="mt-3 grid grid-cols-4 border-b border-neutral-200 bg-white">
          <ProfileTabButton
            active={activeTab === 'videos'}
            label="Videos"
            onClick={() => handleSwitchProfileTab('videos')}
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
          </ProfileTabButton>

          <ProfileTabButton
            active={activeTab === 'history'}
            label={strings.historyTab}
            onClick={() => handleSwitchProfileTab('history')}
          >
            <Lock className="h-[20px] w-[20px] stroke-[2]" />
          </ProfileTabButton>

          <ProfileTabButton
            active={activeTab === 'saved'}
            label={strings.favoritesTab}
            onClick={() => handleSwitchProfileTab('saved')}
          >
            <Bookmark
              className={`h-[20px] w-[20px] stroke-[2] ${
                activeTab === 'saved' ? 'fill-black text-black' : ''
              }`}
            />
          </ProfileTabButton>

          <ProfileTabButton
            active={activeTab === 'liked'}
            label={strings.likesLabel}
            onClick={() => handleSwitchProfileTab('liked')}
          >
            <Heart
              className={`h-[20px] w-[20px] stroke-[2] ${
                activeTab === 'liked' ? 'fill-black text-black' : ''
              }`}
            />
          </ProfileTabButton>
        </div>

        {/* 3-Column Edge-to-Edge Video Grid (Our Posts + User Tabs) */}
        {activeTab === 'videos' && (
          <EpisodeThumbGrid
            items={profilePosts}
            showPins
            isAdmin={isAdmin}
            emptyText={strings.emptyVideos}
            onTap={(item) => onPlayEpisode(item.drama_id, item.episode_number, 0)}
          />
        )}

        {activeTab === 'liked' && (
          <EpisodeThumbGrid
            items={likedVideos}
            isAdmin={isAdmin}
            emptyText={strings.emptyLiked}
            onTap={(item) => onPlayEpisode(item.drama_id, item.episode_number, 0)}
          />
        )}

        {activeTab === 'saved' && (
          <>
            {favorites.length === 0 ? (
              <EmptyGridNotice text={strings.noFavorites} />
            ) : (
              <div className="grid grid-cols-3 gap-[1.5px] bg-white pt-[1.5px]">
                {favorites.map((drama) => (
                  <button
                    key={drama.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onOpenDrama(drama.id);
                    }}
                    className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900"
                  >
                    <img
                      src={drama.poster_url}
                      alt={lang === 'km' ? drama.title_km : drama.title_en}
                      className="h-full w-full object-cover transition-transform duration-300 group-active:scale-95"
                      loading="lazy"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                    <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[12px] font-bold text-white drop-shadow">
                      <OutlinePlayIcon />
                      <span>{formatCount(drama.views_count)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'history' && (
          <>
            {history.length === 0 ? (
              <EmptyGridNotice text={strings.noHistory} />
            ) : (
              <div className="grid grid-cols-3 gap-[1.5px] bg-white pt-[1.5px]">
                {history.map((item) => {
                  const info = episodeThumbById.get(item.episode_id);
                  return (
                    <button
                      key={`${item.drama_id}-${item.episode_id}`}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onPlayEpisode(
                          item.drama_id,
                          item.episode_number,
                          item.progress_sec,
                        );
                      }}
                      className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900"
                    >
                      <img
                        src={info?.thumbnail_url || item.drama_poster_url}
                        alt={
                          lang === 'km' ? item.drama_title_km : item.drama_title_en
                        }
                        className="h-full w-full object-cover transition-transform duration-300 group-active:scale-95"
                        loading="lazy"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                      <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[12px] font-bold text-white drop-shadow">
                        <OutlinePlayIcon />
                        <span>
                          {info ? formatCount(info.views_count) : `EP ${item.episode_number}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* TikTok-style Hamburger Settings & Privacy Bottom Sheet */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-2xl bg-[#F8F8F8] px-4 pt-3 pb-6 text-black shadow-2xl safe-bottom"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-neutral-300" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-extrabold">{strings.settingsMenu}</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-200/70 text-neutral-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Connection & Telegram ID card */}
            <div className="mb-3 rounded-2xl bg-white p-3.5 ring-1 ring-black/5">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold">
                  {authMode === 'telegram' ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">{strings.telegramMode}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-amber-600" />
                      <span className="text-amber-700">{strings.devMode}</span>
                    </>
                  )}
                </div>
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = idTapCount + 1;
                      if (next >= 5) {
                        setIdTapCount(0);
                        setSettingsOpen(false);
                        onOpenAdmin();
                      } else {
                        setIdTapCount(next);
                      }
                    }}
                    className="font-mono text-xs font-semibold text-neutral-500"
                  >
                    ID: {user.telegram_id}
                  </button>
                )}
              </div>
            </div>

            {/* Settings Items */}
            <div className="space-y-1.5 rounded-2xl bg-white p-2 ring-1 ring-black/5">
              <div className="flex items-center justify-between rounded-xl px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-4 w-4 text-[#FE2C55]" />
                  <span className="text-sm font-semibold">{strings.language}</span>
                </div>
                <div className="flex rounded-full bg-neutral-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeLang('km')}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                      lang === 'km' ? 'bg-black text-white' : 'text-neutral-600'
                    }`}
                  >
                    ខ្មែរ
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLang('en')}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                      lang === 'en' ? 'bg-black text-white' : 'text-neutral-600'
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleAutoPlayNext}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left active:bg-neutral-50"
              >
                <div className="flex items-center gap-2.5">
                  <Zap className="h-4 w-4 text-amber-500" />
                  <span className="text-sm font-semibold">{strings.autoPlayNext}</span>
                </div>
                <TogglePill active={autoPlayNext} />
              </button>

              <div className="flex items-center justify-between rounded-xl px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Bell className="h-4 w-4 text-[#FE2C55]" />
                  <span className="text-sm font-semibold">
                    {strings.followAlertsTitle}
                  </span>
                </div>
                {user?.can_notify ? (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                    {strings.followAlertsActive}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onRequestFollowAlerts}
                    className="rounded-full bg-[#FE2C55] px-3 py-1 text-xs font-bold text-white active:scale-95"
                  >
                    {strings.followAlertsBtn}
                  </button>
                )}
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    onOpenAdmin();
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left active:bg-neutral-50"
                >
                  <div className="flex items-center gap-2.5">
                    <Clapperboard className="h-4 w-4 text-black" />
                    <div>
                      <p className="text-sm font-semibold">{strings.adminStudio}</p>
                      <p className="text-[11px] text-neutral-500">
                        {strings.adminSubtitle}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-neutral-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileTabButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`relative flex h-11 items-center justify-center transition-colors ${
        active ? 'text-black' : 'text-neutral-400 hover:text-neutral-700'
      }`}
    >
      {children}
      {active && (
        <span className="absolute bottom-0 h-[2px] w-11 rounded-full bg-black" />
      )}
    </button>
  );
}

function EpisodeThumbGrid({
  items,
  showPins = false,
  isAdmin = false,
  emptyText,
  onTap,
}: {
  items: FeedItem[];
  showPins?: boolean;
  isAdmin?: boolean;
  emptyText: string;
  onTap: (item: FeedItem) => void;
}) {
  if (items.length === 0) {
    return <EmptyGridNotice text={emptyText} />;
  }
  const hasExplicitPins = showPins && items.some((item) => item.is_pinned);
  return (
    <div className="grid grid-cols-3 gap-[1.5px] bg-white pt-[1.5px]">
      {items.map((item, idx) => {
        const isPinned = showPins && (hasExplicitPins ? Boolean(item.is_pinned) : idx < 3);
        const displayViews = getDisplayEpisodeViews(
          item,
          isAdmin,
          isPinned,
          idx,
        );
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onTap(item);
            }}
            className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900"
          >
            <EpisodeGridThumb
              videoUrl={item.video_url}
              fallbackUrl={getFirstImageUrl(item)}
              streamType={
                isVideoUrl(item.video_url) && !getFirstImageUrl(item)
                  ? 'mp4'
                  : item.stream_type
              }
              alt={item.title_en}
            />
            {isPinned && (
              <span className="absolute top-1.5 left-1.5 z-10 rounded bg-[#FE2C55] px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                Pinned
              </span>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
            <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[12px] font-bold text-white drop-shadow">
              <OutlinePlayIcon />
              <span>{formatCount(displayViews)}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function EpisodeGridThumb({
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

function OutlinePlayIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
      <path
        d="M4.5 3.2L12.5 8L4.5 12.8V3.2Z"
        stroke="white"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EmptyGridNotice({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-sm font-semibold text-neutral-500">{text}</p>
    </div>
  );
}

function TogglePill({ active }: { active: boolean }) {
  return (
    <div
      className={`h-6 w-11 rounded-full p-0.5 transition-colors ${
        active ? 'bg-[#20D5EC]' : 'bg-neutral-300'
      }`}
    >
      <div
        className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
          active ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </div>
  );
}
