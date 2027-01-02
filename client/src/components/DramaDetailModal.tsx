import { Bookmark, Copy, Pencil, Play, Share2, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  adminUpdateDrama,
  getAdminStatus,
  getDramaDetail,
  uploadFileDirectToR2,
} from '../lib/api';
import { t } from '../lib/i18n';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import { openTelegramChatUrl, triggerHaptic } from '../lib/telegram';
import {
  getCachedVideoThumb,
  requestVideoThumbSnapshot,
} from '../lib/videoThumb';
import type { Drama, Episode, Lang } from '../types';

interface DramaDetailModalProps {
  dramaId: number | null;
  lang: Lang;
  isAdmin?: boolean;
  telegramUrl?: string | null;
  onClose: () => void;
  onPlayEpisode: (dramaId: number, episodeNumber: number, resumeSec?: number) => void;
  onToggleFavorite: (dramaId: number) => void;
  onShareDrama: (title: string, dramaId: number, episodeNumber: number) => void;
  onDramaUpdated?: () => void;
}

export function DramaDetailModal({
  dramaId,
  lang,
  isAdmin = false,
  telegramUrl,
  onClose,
  onPlayEpisode,
  onToggleFavorite,
  onShareDrama,
  onDramaUpdated,
}: DramaDetailModalProps) {
  const strings = t(lang);
  const [loading, setLoading] = useState(false);
  const [drama, setDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [expandedPlot, setExpandedPlot] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editSynopsis, setEditSynopsis] = useState('');
  const [editGenre, setEditGenre] = useState('Romance');
  const [editTags, setEditTags] = useState('');
  const [editPoster, setEditPoster] = useState('');
  const [editShowEpisodes, setEditShowEpisodes] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [r2Enabled, setR2Enabled] = useState(false);
  const [lastWatched, setLastWatched] = useState<{
    episode_id: number;
    progress_sec: number;
  } | null>(null);

  useEffect(() => {
    if (!dramaId) {
      setDrama(null);
      setExpandedPlot(false);
      setEditing(false);
      setEditError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setEditing(false);
    setEditError(null);
    getDramaDetail(dramaId)
      .then((res) => {
        if (cancelled) return;
        setDrama(res.drama);
        setEpisodes(res.episodes);
        setLastWatched(res.lastWatched);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    if (isAdmin) {
      const savedKey = localStorage.getItem('kissdrama_admin_key') || undefined;
      getAdminStatus(savedKey)
        .then((st) => {
          if (!cancelled) setR2Enabled(Boolean(st.r2Configured));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [dramaId, isAdmin]);

  if (!dramaId) return null;

  const title = drama ? (lang === 'km' ? drama.title_km : drama.title_en) : '';
  const synopsis = drama
    ? lang === 'km'
      ? drama.synopsis_km
      : drama.synopsis_en
    : '';
  const resumeEp = lastWatched
    ? episodes.find((e) => e.id === lastWatched.episode_id)
    : null;
  const activeEpNumber = resumeEp ? resumeEp.episode_number : 1;

  function handleShare() {
    if (!drama) return;
    triggerHaptic('light');
    onShareDrama(title, drama.id, activeEpNumber);
  }

  function openEditor() {
    if (!drama) return;
    setEditTitle(lang === 'km' ? drama.title_km : drama.title_en);
    setEditSynopsis(lang === 'km' ? drama.synopsis_km : drama.synopsis_en);
    setEditGenre(drama.genre || 'Romance');
    setEditTags(Array.isArray(drama.tags) ? drama.tags.join(', ') : '');
    setEditPoster(drama.poster_url || '');
    setEditShowEpisodes(drama.show_episodes !== false);
    setEditError(null);
    setEditing(true);
  }

  async function handlePosterUpload(file: File | undefined) {
    if (!file) return;
    setSaving(true);
    setEditError(null);
    try {
      const savedKey = localStorage.getItem('kissdrama_admin_key') || undefined;
      if (r2Enabled) {
        const uploadedUrl = await uploadFileDirectToR2(file, 'posters', savedKey);
        setEditPoster(uploadedUrl);
      } else {
        const imgUrl = URL.createObjectURL(file);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = imgUrl;
          });
          const canvas = document.createElement('canvas');
          const size = 400;
          canvas.width = size;
          canvas.height = Math.round((size * 4) / 3);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas unavailable');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setEditPoster(canvas.toDataURL('image/jpeg', 0.85));
        } finally {
          URL.revokeObjectURL(imgUrl);
        }
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!drama) return;
    if (!editTitle.trim()) {
      setEditError('សូមបញ្ចូលចំណងជើង');
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      const savedKey = localStorage.getItem('kissdrama_admin_key') || undefined;
      const res = await adminUpdateDrama(
        drama.id,
        {
          title_km: editTitle.trim(),
          title_en: editTitle.trim(),
          synopsis_km: editSynopsis.trim(),
          synopsis_en: editSynopsis.trim(),
          genre: editGenre.trim() || 'Romance',
          tags: editTags,
          poster_url: editPoster.trim() || undefined,
          show_episodes: editShowEpisodes,
        },
        savedKey,
      );
      setDrama({ ...res.drama, is_favorite: drama.is_favorite });
      setEditing(false);
      onDramaUpdated?.();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-t border-white/10 bg-black pb-7 shadow-2xl no-scrollbar sm:rounded-3xl sm:border"
      >
        <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-2">
          {isAdmin && drama && !editing && (
            <button
              type="button"
              onClick={openEditor}
              className="flex h-8 items-center gap-1 rounded-full bg-white/15 px-3 text-[11px] font-bold text-white backdrop-blur-md hover:bg-white/25"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>កែ</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
            aria-label={strings.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading || !drama ? (
          <div className="flex h-72 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-[#E52E2E]" />
          </div>
        ) : editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-3 px-4 pt-12">
            <h3 className="text-sm font-black text-white">កែព័ត៌មានបង្ហាញទៅ User ទាំងអស់</h3>
            {editError && (
              <div className="rounded-xl bg-[#FE2C55]/20 px-3 py-2 text-xs text-white">
                {editError}
              </div>
            )}
            <div className="flex items-center gap-3">
              <img
                src={editPoster || drama.poster_url}
                alt=""
                className="aspect-[3/4] w-16 shrink-0 rounded-xl object-cover ring-1 ring-white/20"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white">
                  <Upload className="h-3.5 w-3.5 text-[#25F4EE]" />
                  <span>ប្ដូររូប Profile / Poster</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={saving}
                    onChange={(e) => {
                      handlePosterUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <input
                  value={editPoster}
                  onChange={(e) => setEditPoster(e.target.value)}
                  placeholder="ឬបិទភ្ជាប់ Link រូបភាព (https://...)"
                  className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-1.5 text-xs text-white outline-none"
                />
              </div>
            </div>
            <input
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="ចំណងជើង (ឧ. ឈុតពិសេស LinFafa VIP8)"
              className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-white/40"
            />
            <textarea
              rows={3}
              value={editSynopsis}
              onChange={(e) => setEditSynopsis(e.target.value)}
              placeholder="សរសេរព័ត៌មាន / Caption..."
              className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/40"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={editGenre}
                onChange={(e) => setEditGenre(e.target.value)}
                placeholder="ប្រភេទ (ឧ. Romance)"
                className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white outline-none"
              />
              <input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="Tags (VIP8, Hot)"
                className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white/85">
              <input
                type="checkbox"
                checked={editShowEpisodes}
                onChange={(e) => setEditShowEpisodes(e.target.checked)}
                className="accent-[#FE2C55]"
              />
              <span>បង្ហាញរូប Thumbnail ខាងក្រោម</span>
            </label>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(false)}
                className="flex-1 rounded-full bg-white/10 py-2.5 text-xs font-bold text-white"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-full bg-[#FE2C55] py-2.5 text-xs font-black text-white disabled:opacity-50"
              >
                {saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក (Save)'}
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Ambient blurred poster backdrop fading to #000000 */}
            <div className="relative overflow-hidden px-4 pt-6 pb-4">
              <img
                src={drama.poster_url}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-2xl"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-black/60 to-black" />

              <div className="relative z-10 flex items-end gap-4">
                <img
                  src={drama.poster_url}
                  alt={title}
                  className="aspect-[3/4] w-28 shrink-0 rounded-xl object-cover shadow-2xl ring-1 ring-white/15"
                />

                <div className="min-w-0 flex-1 space-y-2 pb-1">
                  <h2 className="line-clamp-2 text-lg font-black leading-snug text-white">
                    {title}
                  </h2>

                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/90">
                      {drama.genre}
                    </span>
                    {drama.tags.slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-white/75"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 px-4">
              {/* Primary Telegram CTA Pill */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  openTelegramChatUrl(
                    telegramUrl && telegramUrl.trim()
                      ? telegramUrl.trim()
                      : 'https://t.me/EE_LinFaa',
                  );
                }}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2AABEE] to-[#229ED9] py-3 text-sm font-black text-white shadow-lg shadow-[#229ED9]/30 active:scale-[0.98]"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5 fill-white"
                  aria-hidden="true"
                >
                  <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
                </svg>
                <span>Join Telegram</span>
              </button>

              {/* Two Half-Width Dark Action Pills (Add to My List + Share) */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite(drama.id);
                    setDrama((prev) =>
                      prev ? { ...prev, is_favorite: !prev.is_favorite } : prev,
                    );
                  }}
                  className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold transition-colors ${
                    drama.is_favorite
                      ? 'bg-[#E52E2E]/20 text-[#ff6b6b] ring-1 ring-[#E52E2E]'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  <Bookmark
                    className={`h-4 w-4 ${drama.is_favorite ? 'fill-[#ff6b6b]' : ''}`}
                  />
                  {drama.is_favorite ? strings.inMyList : strings.addToMyList}
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="flex items-center justify-center gap-2 rounded-full bg-white/10 py-2.5 text-xs font-bold text-white hover:bg-white/15"
                >
                  <Share2 className="h-4 w-4" />
                  {strings.share}
                </button>
              </div>

              {/* Synopsis with More/Less toggle */}
              <div>
                <p
                  className={`text-xs leading-relaxed text-white/75 ${
                    expandedPlot ? '' : 'line-clamp-3'
                  }`}
                >
                  {synopsis}
                </p>
                {synopsis.length > 100 && (
                  <button
                    type="button"
                    onClick={() => setExpandedPlot((v) => !v)}
                    className="mt-1 text-xs font-bold text-white/90"
                  >
                    {expandedPlot ? strings.less : strings.more}
                  </button>
                )}
              </div>

              {/* Small Thumbnail Grid (Admin-toggleable, no numbers) */}
              {drama.show_episodes !== false && episodes.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {episodes.map((ep) => {
                    const isActive = ep.episode_number === activeEpNumber;
                    const isCarousel =
                      (ep.photo_urls && ep.photo_urls.length > 0) ||
                      ep.stream_type === 'photo';
                    const fallbackThumb = getFirstImageUrl({
                      thumbnail_url: ep.thumbnail_url,
                      drama_poster_url: drama.poster_url,
                      photo_urls: ep.photo_urls,
                    });
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => onPlayEpisode(drama.id, ep.episode_number, 0)}
                        className={`relative aspect-[3/4] overflow-hidden rounded-lg bg-[#1f1f22] transition-transform active:scale-95 ${
                          isActive
                            ? 'ring-2 ring-[#FE2C55]'
                            : 'ring-1 ring-white/10'
                        }`}
                      >
                        <MiniEpisodeThumb
                          videoUrl={ep.video_url}
                          fallbackUrl={fallbackThumb}
                          streamType={
                            isVideoUrl(ep.video_url) && !fallbackThumb
                              ? 'mp4'
                              : ep.stream_type
                          }
                          alt={lang === 'km' ? ep.title_km : ep.title_en}
                        />
                        <span className="pointer-events-none absolute right-1 bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-white">
                          {isCarousel ? (
                            <Copy className="h-2.5 w-2.5" />
                          ) : (
                            <Play className="h-2.5 w-2.5 fill-white" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MiniEpisodeThumb({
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
      loading="lazy"
      className="h-full w-full object-cover"
    />
  );
}
