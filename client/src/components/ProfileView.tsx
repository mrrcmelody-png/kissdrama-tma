import {
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Globe,
  Heart,
  Lock,
  Menu,
  Pencil,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatCount, t } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';
import type { Drama, FeedItem, Lang, User, WatchHistoryItem } from '../types';

type ProfileTab = 'videos' | 'history' | 'saved' | 'liked';

interface ProfileViewProps {
  user: User | null;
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
  onOpenShareProfile: () => void;
  onPlayEpisode: (dramaId: number, episodeNumber?: number, resumeSec?: number) => void;
  onOpenDrama: (dramaId: number) => void;
}

const STORAGE_BIO_KEY = 'kissdrama_profile_bio';
const STORAGE_NOTE_KEY = 'kissdrama_profile_note';

export function ProfileView({
  user,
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
  onOpenShareProfile,
  onPlayEpisode,
  onOpenDrama,
}: ProfileViewProps) {
  const strings = t(lang);

  const [activeTab, setActiveTab] = useState<ProfileTab>(() =>
    feed.some((item) => item.is_liked) ? 'liked' : 'videos',
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [idTapCount, setIdTapCount] = useState(0);

  const [bio, setBio] = useState<string>(() => {
    return localStorage.getItem(STORAGE_BIO_KEY) || strings.defaultBio;
  });
  const [note, setNote] = useState<string>(() => {
    return localStorage.getItem(STORAGE_NOTE_KEY) || strings.defaultNote;
  });
  const [draftBio, setDraftBio] = useState(bio);
  const [draftNote, setDraftNote] = useState(note);

  const displayName = user
    ? `${user.first_name}${user.last_name ? ` ${user.last_name}` : ''}`
    : 'KissDrama';
  const handleText = user?.username ? `@${user.username}` : '@kissdrama';
  const initials = (user?.first_name || 'K').slice(0, 1).toUpperCase();

  const likedVideos = useMemo(() => feed.filter((item) => item.is_liked), [feed]);

  // Display videos for the liked tab, falling back cleanly to empty state if none
  const totalLikesCount = useMemo(() => {
    if (likedVideos.length > 0) {
      return likedVideos.reduce((sum, item) => sum + (item.likes_count || 1), 0);
    }
    return feed.reduce((sum, item) => sum + (item.likes_count || 0), 0);
  }, [feed, likedVideos]);

  const followersCount = useMemo(() => {
    const totalViews = feed.reduce((sum, item) => sum + (item.views_count || 0), 0);
    return totalViews > 0 ? Math.max(1, Math.floor(totalViews / 10)) : 0;
  }, [feed]);

  // Thumbnail lookup by episode id for watch history items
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

  function openEditModal() {
    triggerHaptic('light');
    setDraftBio(bio);
    setDraftNote(note);
    setEditOpen(true);
  }

  function handleSaveProfileEdits(e: React.FormEvent) {
    e.preventDefault();
    const cleanBio = draftBio.trim() || strings.defaultBio;
    const cleanNote = draftNote.trim() || strings.defaultNote;
    setBio(cleanBio);
    setNote(cleanNote);
    localStorage.setItem(STORAGE_BIO_KEY, cleanBio);
    localStorage.setItem(STORAGE_NOTE_KEY, cleanNote);
    triggerHaptic('medium');
    setEditOpen(false);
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
          <button
            type="button"
            onClick={openEditModal}
            aria-label={strings.editProfileTitle}
            className="-ml-1.5 flex h-9 w-9 items-center justify-center rounded-full text-black active:bg-neutral-100"
          >
            <Pencil className="h-[19px] w-[19px] stroke-[2.1]" />
          </button>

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

        {/* Name + Handle + Stats (left) and Avatar + Thought Bubble + Plus Badge (right) */}
        <div className="flex items-start justify-between gap-3 px-4 pt-0.5">
          <div className="min-w-0 flex-1 pt-0.5">
            {/* Display Name + Chevron + Notification dot */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex max-w-full items-center gap-1.5 text-left"
            >
              <h1 className="truncate text-[26px] leading-[1.15] font-extrabold tracking-tight text-black">
                {displayName}
              </h1>
              <span className="relative inline-flex shrink-0 items-center pt-0.5">
                <ChevronDown className="h-4 w-4 fill-black text-black" />
                <span className="absolute -top-1 -right-1.5 h-2 w-2 rounded-full bg-[#FE2C55]" />
              </span>
            </button>

            {/* @username + QR icon */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onOpenShareProfile();
              }}
              className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-medium text-neutral-500 active:opacity-70"
            >
              <span className="truncate">{handleText}</span>
              <QrCode className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            </button>

            {/* Following / Followers / Likes Stats Row */}
            <div className="mt-4 flex items-center gap-5">
              <button
                type="button"
                onClick={() => handleSwitchProfileTab('saved')}
                className="text-left active:opacity-70"
              >
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(favorites.length)}
                </p>
                <p className="text-[12px] font-normal text-neutral-500">
                  {strings.followingLabel}
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchProfileTab('videos')}
                className="text-left active:opacity-70"
              >
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(followersCount)}
                </p>
                <p className="text-[12px] font-normal text-neutral-500">
                  {strings.followersLabel}
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchProfileTab('liked')}
                className="text-left active:opacity-70"
              >
                <p className="text-[17px] leading-tight font-extrabold text-black">
                  {formatCount(totalLikesCount)}
                </p>
                <p className="text-[12px] font-normal text-neutral-500">
                  {strings.likesLabel}
                </p>
              </button>
            </div>
          </div>

          {/* Right Avatar + Thought Bubble + Cyan Plus Badge */}
          <div className="relative mt-2 shrink-0 pt-5 pr-0.5">
            {/* Thought Bubble */}
            <button
              type="button"
              onClick={openEditModal}
              className="absolute top-0 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-white px-2.5 py-1 text-center text-[11px] leading-tight font-semibold text-neutral-700 shadow-[0_3px_12px_rgba(0,0,0,0.12)] ring-1 ring-black/6 active:scale-95"
            >
              {note}
              <span className="absolute -bottom-1 left-4 h-2 w-2 rounded-full bg-white shadow-sm ring-1 ring-black/5" />
            </button>

            <div className="relative h-[88px] w-[88px]">
              {user?.photo_url ? (
                <img
                  src={user.photo_url}
                  alt={displayName}
                  className="h-full w-full rounded-full object-cover ring-1 ring-black/10"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#FE2C55] via-[#ff6b81] to-[#25F4EE] text-3xl font-black text-white ring-1 ring-black/10">
                  {initials}
                </div>
              )}

              {/* Bright cyan + badge bottom-right */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  if (isAdmin) {
                    onOpenAdmin();
                  } else {
                    openEditModal();
                  }
                }}
                aria-label={isAdmin ? strings.studioLabel : strings.editProfileTitle}
                className="absolute right-0 bottom-0 flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[#20D5EC] text-white ring-[2.5px] ring-white active:scale-90"
              >
                <Plus className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>
        </div>

        {/* Bio + Studio Pill Row */}
        <div className="mt-3 px-4">
          <button
            type="button"
            onClick={openEditModal}
            className="block max-w-full text-left text-[13.5px] leading-snug font-normal text-neutral-900 active:opacity-70"
          >
            {bio}
          </button>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenAdmin();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F1F1F2] px-3.5 py-2 text-[13px] font-semibold text-black active:bg-neutral-200"
              >
                <Sparkles className="h-4 w-4 fill-[#FE2C55] text-[#FE2C55]" />
                <span>{strings.studioLabel}</span>
              </button>
            )}

            {!user?.can_notify && (
              <button
                type="button"
                onClick={onRequestFollowAlerts}
                className="inline-flex items-center gap-1 rounded-lg bg-[#FE2C55] px-3.5 py-2 text-[13px] font-semibold text-white active:scale-95"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>{strings.followAlertsBtn}</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Icon TikTok Profile Tabs */}
        <div className="mt-4 grid grid-cols-4 border-b border-neutral-200 bg-white">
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

        {/* 3-Column Edge-to-Edge Video Grid */}
        {activeTab === 'videos' && (
          <EpisodeThumbGrid
            items={feed}
            emptyText={strings.emptyVideos}
            onTap={(item) => onPlayEpisode(item.drama_id, item.episode_number, 0)}
          />
        )}

        {activeTab === 'liked' && (
          <EpisodeThumbGrid
            items={likedVideos}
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
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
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
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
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

      {/* Edit Note & Bio Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center"
          onClick={() => setEditOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveProfileEdits}
            className="w-full max-w-md rounded-t-2xl bg-white p-5 text-black shadow-2xl sm:rounded-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold">{strings.editProfileTitle}</h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-neutral-600">
                  {strings.statusNoteLabel}
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-sm font-medium text-black outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-neutral-600">
                  {strings.bioLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={120}
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  className="w-full resize-none rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
                />
              </div>
            </div>

            <button
              type="submit"
              className="mt-4 w-full rounded-xl bg-[#FE2C55] py-3 text-sm font-bold text-white active:scale-[0.99]"
            >
              {strings.saveChanges}
            </button>
          </form>
        </div>
      )}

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
  emptyText,
  onTap,
}: {
  items: FeedItem[];
  emptyText: string;
  onTap: (item: FeedItem) => void;
}) {
  if (items.length === 0) {
    return <EmptyGridNotice text={emptyText} />;
  }
  return (
    <div className="grid grid-cols-3 gap-[1.5px] bg-white pt-[1.5px]">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onTap(item);
          }}
          className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900"
        >
          <img
            src={item.thumbnail_url || item.drama_poster_url}
            alt={item.title_en}
            className="h-full w-full object-cover transition-transform duration-300 group-active:scale-95"
            loading="lazy"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[12px] font-bold text-white drop-shadow">
            <OutlinePlayIcon />
            <span>{formatCount(item.views_count)}</span>
          </div>
        </button>
      ))}
    </div>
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
