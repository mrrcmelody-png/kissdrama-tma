import { Cloud, Film, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  adminAddEpisode,
  adminBatchImportEpisodes,
  adminClearCatalog,
  adminCreateDrama,
  adminDeleteDrama,
  adminDeleteEpisode,
  adminImportWebUrl,
  adminUpdateEpisodeFlags,
  adminUpdateProfile,
  getAdminStatus,
  getDramaDetail,
  uploadFileDirectToR2,
} from '../lib/api';
import { getFirstImageUrl, isVideoUrl } from '../lib/media';
import {
  captureVideoThumbnailFromFile,
  captureVideoThumbnailFromUrl,
} from '../lib/videoThumb';
import { t } from '../lib/i18n';
import type { Drama, Episode, Lang } from '../types';

const POSTER_PRESETS = [
  '/posters/ceo-bride.svg',
  '/posters/ashes-heiress.svg',
  '/posters/neon-shadow.svg',
  '/posters/crimson-moon.svg',
  '/posters/billionaire-secret.svg',
  '/posters/mafia-vow.svg',
  '/posters/twin-revenge.svg',
  '/posters/royal-doctor.svg',
];

interface AdminModalProps {
  open: boolean;
  lang: Lang;
  dramas: Drama[];
  initialView?: 'post' | 'list' | 'newDrama' | 'profile';
  onClose: () => void;
  onChanged: () => void;
}

export function AdminModal({
  open,
  lang,
  dramas,
  initialView = 'post',
  onClose,
  onChanged,
}: AdminModalProps) {
  const strings = t(lang);
  const [adminKey, setAdminKey] = useState(
    () => localStorage.getItem('kissdrama_admin_key') || '',
  );
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [requiresKey, setRequiresKey] = useState(false);
  const [r2Configured, setR2Configured] = useState(false);
  const [notifiableUsers, setNotifiableUsers] = useState(0);
  const [notifyUsers, setNotifyUsers] = useState(true);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [view, setView] = useState<
    'post' | 'manage' | 'list' | 'newDrama' | 'episodes' | 'profile'
  >('post');
  const [manageEpisodes, setManageEpisodes] = useState<
    (Episode & { dramaTitle?: string })[]
  >([]);
  const [manageFilter, setManageFilter] = useState<'all' | 'pin' | 'web' | 'ad'>('all');
  const [manageSearch, setManageSearch] = useState('');
  const [loadingManage, setLoadingManage] = useState(false);
  const [editingEpId, setEditingEpId] = useState<number | null>(null);
  const [editTitleKm, setEditTitleKm] = useState('');
  const [editCaptionKm, setEditCaptionKm] = useState('');
  const [editThumbUrl, setEditThumbUrl] = useState('');
  const [editFloatingAd, setEditFloatingAd] = useState(false);

  // Admin Public Profile
  const [profName, setProfName] = useState('ផួង ស្រីលីន');
  const [profChatUrl, setProfChatUrl] = useState('https://t.me/EE_LinFaa');
  const [profPhotoUrl, setProfPhotoUrl] = useState('/posters/admin-avatar.jpg');
  const [profCoverUrl, setProfCoverUrl] = useState('/posters/crimson-moon.svg');
  const [profBio, setProfBio] = useState('ឆាតមកបងៗ 🌹🦋🍒');
  const [profNote, setProfNote] = useState('ឆាតមកអូន 😘');
  const [profBadgeText, setProfBadgeText] = useState('ស្គាល់គ្នា');
  const [profChatCta, setProfChatCta] = useState('ឆាតមក Admin');
  const [profFollowing, setProfFollowing] = useState(84);
  const [profFollowers, setProfFollowers] = useState(128400);
  const [profLikesBase, setProfLikesBase] = useState(158000);
  const [profShareTitle, setProfShareTitle] = useState('');
  const [profShareDesc, setProfShareDesc] = useState('');
  const [profShareImageUrl, setProfShareImageUrl] = useState('');
  const [discoverTabs, setDiscoverTabs] = useState<string[]>([]);
  const [newDiscoverTab, setNewDiscoverTab] = useState('');

  // New Drama Form
  const [titleKm, setTitleKm] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [genre, setGenre] = useState('Romance');
  const [tagsText, setTagsText] = useState('CEO, Sweet');
  const [posterUrl, setPosterUrl] = useState(POSTER_PRESETS[0]);
  const [synopsisKm, setSynopsisKm] = useState('');
  const [synopsisEn, setSynopsisEn] = useState('');
  const [isHot, setIsHot] = useState(true);
  const [isFeatured, setIsFeatured] = useState(true);

  // Episodes Manager
  const [selectedDrama, setSelectedDrama] = useState<Drama | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [epNum, setEpNum] = useState(1);
  const [epNumInput, setEpNumInput] = useState('');
  const [epShowEpLabel, setEpShowEpLabel] = useState(false);
  const [epTitleKm, setEpTitleKm] = useState('');
  const [epTitleEn, setEpTitleEn] = useState('');
  const [epCaption, setEpCaption] = useState('');
  const [epVideoUrl, setEpVideoUrl] = useState('');
  const [epThumbUrl, setEpThumbUrl] = useState('');
  const [tiktokLinkInput, setTiktokLinkInput] = useState('');
  const [batchCount, setBatchCount] = useState(10);
  const [showBookmarkHelper, setShowBookmarkHelper] = useState(false);
  const [importingTikTok, setImportingTikTok] = useState(false);
  const [epPostKind, setEpPostKind] = useState<'video' | 'photo'>('video');
  const [epPhotoUrls, setEpPhotoUrls] = useState<string[]>([]);
  const [epPhotoUrlInput, setEpPhotoUrlInput] = useState('');
  const [epAudioUrl, setEpAudioUrl] = useState('');
  const [epShowOnProfile, setEpShowOnProfile] = useState(true);
  const [epShowOnDiscover, setEpShowOnDiscover] = useState(true);
  const [epIsPinned, setEpIsPinned] = useState(false);
  const [epShowFloatingAd, setEpShowFloatingAd] = useState(false);
  const [epDiscoverTab, setEpDiscoverTab] = useState('');
  const [epSearchTag, setEpSearchTag] = useState('');
  const [epAuthorName, setEpAuthorName] = useState('');
  const [epAuthorPhotoUrl, setEpAuthorPhotoUrl] = useState('');
  const [epSourceDomain, setEpSourceDomain] = useState('');
  const [epDuration, setEpDuration] = useState(60);

  const [busy, setBusy] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView(initialView);
    setShowKeyBox(false);
    setMessage(null);
    getAdminStatus(adminKey || undefined)
      .then((res) => {
        setCanManage(res.canManage);
        setRequiresKey(res.requiresKey);
        setR2Configured(res.r2Configured);
        setNotifiableUsers(res.notifiableUsers || 0);
        if (res.adminProfile) {
          setProfName(res.adminProfile.name || 'ផួង ស្រីលីន');
          setProfChatUrl(
            res.adminProfile.chat_url ||
              (res.adminProfile.username
                ? `https://t.me/${res.adminProfile.username}`
                : 'https://t.me/EE_LinFaa'),
          );
          setProfPhotoUrl(res.adminProfile.photo_url || '/posters/admin-avatar.jpg');
          setProfCoverUrl(res.adminProfile.cover_url || '/posters/crimson-moon.svg');
          setProfBio(res.adminProfile.bio || 'ឆាតមកបងៗ 🌹🦋🍒');
          setProfNote(res.adminProfile.note || 'ឆាតមកអូន 😘');
          setProfBadgeText(res.adminProfile.badge_text || 'ស្គាល់គ្នា');
          setProfChatCta(res.adminProfile.chat_cta || 'ឆាតមក Admin');
          setProfFollowing(res.adminProfile.following_count ?? 84);
          setProfFollowers(res.adminProfile.followers_count || 128400);
          setProfLikesBase(res.adminProfile.likes_base ?? 158000);
          setProfShareTitle(res.adminProfile.share_title || '');
          setProfShareDesc(res.adminProfile.share_description || '');
          setProfShareImageUrl(res.adminProfile.share_image_url || '');
          setDiscoverTabs(res.adminProfile.discover_tabs || []);
        }
      })
      .catch(() => setCanManage(false));
  }, [open, adminKey, initialView]);

  // Keep selectedDrama synced cleanly for 1-click Quick Post
  useEffect(() => {
    if (!open || !canManage) return;
    if (dramas.length > 0 && (!selectedDrama || !dramas.some((d) => d.id === selectedDrama.id))) {
      const targetDrama = dramas[0];
      setSelectedDrama(targetDrama);
      getDramaDetail(targetDrama.id)
        .then((detail) => {
          setEpisodes(detail.episodes);
          const nextNum =
            detail.episodes.length > 0
              ? Math.max(...detail.episodes.map((e) => e.episode_number)) + 1
              : 1;
          setEpNum(nextNum);
        })
        .catch(() => {});
    }
  }, [open, canManage, dramas, selectedDrama]);

  if (!open) return null;

  async function selectDramaForPosting(drama: Drama, nextView: 'post' | 'episodes' = 'episodes') {
    setSelectedDrama(drama);
    setView(nextView);
    setMessage(null);
    const detail = await getDramaDetail(drama.id);
    setEpisodes(detail.episodes);
    const nextNum =
      detail.episodes.length > 0
        ? Math.max(...detail.episodes.map((e) => e.episode_number)) + 1
        : 1;
    setEpNum(nextNum);
  }

  async function openDramaEpisodes(drama: Drama) {
    await selectDramaForPosting(drama, 'episodes');
  }

  async function handleCreateDrama(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const created = await adminCreateDrama(
        {
          title_en: titleEn.trim() || titleKm.trim(),
          title_km: titleKm.trim() || titleEn.trim(),
          synopsis_en: synopsisEn.trim() || synopsisKm.trim() || 'Drama shot series',
          synopsis_km: synopsisKm.trim() || synopsisEn.trim() || 'ឈុតរឿងភាគខ្លីៗ',
          genre,
          tags: tagsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          poster_url: posterUrl.trim(),
          is_hot: isHot,
          is_featured: isFeatured,
          notify_users: notifyUsers,
        },
        adminKey || undefined,
      );
      setTitleKm('');
      setTitleEn('');
      setSynopsisKm('');
      setSynopsisEn('');
      setMessage(
        created.notifiedUsers
          ? `Drama created! Sending alerts to ${created.notifiedUsers} followers.`
          : 'Drama created!',
      );
      setView('list');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to create drama');
    } finally {
      setBusy(false);
    }
  }

  const TIKTOK_COLLECTOR_BOOKMARKLET =
    "javascript:(()=>{const u=[...new Set([...document.querySelectorAll('a[href*=\"/video/\"],a[href*=\"/photo/\"]')].map(a=>a.href.split('?')[0]).filter(s=>/\\/(?:video|photo)\\/\\d+/.test(s)))];if(!u.length){alert('មិនទាន់ឃើញ Video Link ទេ! សូម Scroll ចុះក្រោមលើ TikTok បន្តិចសិន');return;}const t=u.join('\\n');if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(()=>alert('✅ បាន Copy '+u.length+' TikTok Links! ឥឡូវត្រឡប់មកបិទភ្ជាប់ចូល Admin Studio')).catch(()=>prompt('Copy Links ('+u.length+'):',t));}else{prompt('Copy Links ('+u.length+'):',t);}})()";

  function isBatchCollectionInput(raw: string): boolean {
    const urls =
      raw.match(
        /(?:https?:\/\/[^\s<>"']+|(?:www\.|m\.|vt\.|vm\.)?tiktok\.com\/[^\s<>"']+)/gi,
      ) || [];
    const firstUrl = urls[0];
    if (urls.length === 0 || urls.length > 1 || !firstUrl) return true;
    const normalizedFirst = /^https?:\/\//i.test(firstUrl)
      ? firstUrl
      : `https://${firstUrl}`;
    try {
      const parsed = new URL(normalizedFirst);
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.replace(/\/+$/, '');
      if (host !== 'tiktok.com' && host !== 'www.tiktok.com' && host !== 'm.tiktok.com') {
        return false;
      }
      if (/\/(?:video|photo)\/\d+/i.test(path)) return false;
      return (
        path === '/search' ||
        path.startsWith('/search/') ||
        /^\/tag\/[^/]+/i.test(path) ||
        /^\/@[^/]+$/.test(path)
      );
    } catch {
      return false;
    }
  }

  async function ensureTargetDrama(): Promise<Drama> {
    let targetDrama = selectedDrama || dramas[0] || null;
    if (!targetDrama) {
      const created = await adminCreateDrama(
        {
          title_en: 'LinFafa VIP8',
          title_km: 'ឈុតពិសេស LinFafa VIP8',
          synopsis_en: 'Exclusive short videos & photo stories.',
          synopsis_km: 'ឈុតវីដេអូ និងរូបភាពពិសេសៗប្រចាំថ្ងៃ។',
          genre: 'Romance',
          tags: ['VIP8', 'Hot'],
          poster_url: profPhotoUrl || POSTER_PRESETS[0],
          is_featured: true,
          is_hot: true,
          notify_users: false,
        },
        adminKey || undefined,
      );
      targetDrama = created.drama;
      setSelectedDrama(targetDrama);
    }
    return targetDrama;
  }

  async function handleBatchImportLinks(rawInput?: string) {
    const linkInput = (rawInput ?? tiktokLinkInput).trim();
    if (!linkInput) return;
    setBusy(true);
    setImportingTikTok(true);
    setMessage(null);
    try {
      const targetDrama = await ensureTargetDrama();
      const res = await adminBatchImportEpisodes(
        targetDrama.id,
        {
          input: linkInput,
          count: batchCount,
          show_on_profile: epShowOnProfile,
          show_on_discover: epShowOnDiscover,
          show_ep_label: false,
          is_pinned: epIsPinned,
          show_floating_ad: epShowFloatingAd,
          discover_tab: epDiscoverTab.trim(),
          search_tag: epSearchTag.trim(),
        },
        adminKey || undefined,
      );
      setTiktokLinkInput('');
      await selectDramaForPosting(targetDrama, 'post');
      setMessage(
        `✅ បានទាញ និងផុសរួមចំនួន ${res.importedCount} ឈុតរួចរាល់!` +
          (res.skippedCount > 0 ? ` (រំលងឈុតជាន់ ${res.skippedCount})` : '') +
          (res.failedCount > 0 ? ` (បរាជ័យ ${res.failedCount})` : ''),
      );
      onChanged();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'មិនអាចទាញផុសរួមពី Link នេះបានទេ';
      if (msg.includes('403')) setShowBookmarkHelper(true);
      setMessage(msg);
    } finally {
      setImportingTikTok(false);
      setBusy(false);
    }
  }

  async function handleImportTikTokUrl(rawInput?: string) {
    const link = (rawInput ?? tiktokLinkInput).trim();
    if (!link) return;
    if (!rawInput && isBatchCollectionInput(link)) {
      await handleBatchImportLinks(link);
      return;
    }
    setBusy(true);
    setImportingTikTok(true);
    setMessage(null);
    try {
      const res = await adminImportWebUrl(link, adminKey || undefined);
      if (
        (res.kind === 'photo' || res.kind === 'mixed') &&
        res.photoUrls.length > 0
      ) {
        setEpPostKind('photo');
        setEpPhotoUrls(res.photoUrls);
        if (res.thumbnailUrl && !isVideoUrl(res.thumbnailUrl)) {
          setEpThumbUrl(res.thumbnailUrl);
        }
        setEpAudioUrl(res.audioUrl || '');
      } else {
        setEpPostKind('video');
        setEpVideoUrl(res.videoUrl);
        if (res.thumbnailUrl && !isVideoUrl(res.thumbnailUrl)) {
          setEpThumbUrl(res.thumbnailUrl);
        }
        setEpAudioUrl('');
        setEpDuration(res.durationSec || 30);
      }
      if (res.title && !epTitleKm.trim()) {
        setEpTitleKm(res.title);
      }
      if (res.description && !epCaption.trim()) {
        setEpCaption(res.description);
      }
      if (res.authorName) {
        setEpAuthorName(res.authorName);
      }
      setEpAuthorPhotoUrl(res.authorAvatarUrl || '');
      setEpSourceDomain(res.sourceDomain || '');
      setTiktokLinkInput('');
      setMessage(
        res.mirroredToR2
          ? '✅ បានទាញមាតិកា និងរក្សាទុកចូល R2 រួចរាល់! អាចគ្រីស «📢 លោត Floating AD» ហើយចុច «ផុសឥឡូវនេះ» បានភ្លាម។'
          : '✅ បានទាញវីដេអូ/រូបភាពពី Link រួចរាល់! អាចគ្រីស «📢 លោត Floating AD» ហើយចុច «ផុសឥឡូវនេះ» បានភ្លាម។',
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to import URL media');
    } finally {
      setImportingTikTok(false);
      setBusy(false);
    }
  }

  async function handleAddEpisode(e: React.FormEvent) {
    e.preventDefault();
    if (epPostKind === 'photo' && epPhotoUrls.length === 0) {
      setMessage('សូមជ្រើសរើស ឬដាក់ Link រូបភាពយ៉ាងតិច ១ សន្លឹកជាមុនសិន។');
      return;
    }
    if (epPostKind === 'video' && !epVideoUrl.trim()) {
      setMessage('សូម Upload វីដេអូ ឬដាក់ Video URL ជាមុនសិន។');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const targetDrama = await ensureTargetDrama();

      const parsedEpNum = epNumInput.trim() ? Number(epNumInput.trim()) : undefined;
      if (parsedEpNum !== undefined && (!Number.isInteger(parsedEpNum) || parsedEpNum <= 0)) {
        setMessage('លេខភាគត្រូវជាលេខវិជ្ជមាន (ឬទុកទទេបើមិនចង់ដាក់ EP)');
        setBusy(false);
        return;
      }

      const firstCarouselVideo =
        epPostKind === 'photo'
          ? epPhotoUrls.find((u) => isVideoUrl(u))
          : undefined;
      const firstCarouselImage =
        epPostKind === 'photo'
          ? epPhotoUrls.find((u) => !isVideoUrl(u))
          : undefined;
      const safeImageThumb =
        epThumbUrl.trim() && !isVideoUrl(epThumbUrl) ? epThumbUrl.trim() : '';

      const added = await adminAddEpisode(
        targetDrama.id,
        {
          episode_number: parsedEpNum,
          title_en: epTitleEn.trim() || epTitleKm.trim(),
          title_km: epTitleKm.trim() || epTitleEn.trim(),
          caption_en: epCaption.trim(),
          caption_km: epCaption.trim(),
          video_url:
            epPostKind === 'photo'
              ? firstCarouselVideo || epPhotoUrls[0]
              : epVideoUrl.trim(),
          thumbnail_url:
            epPostKind === 'photo'
              ? safeImageThumb || firstCarouselImage || undefined
              : safeImageThumb || undefined,
          photo_urls: epPostKind === 'photo' ? epPhotoUrls : [],
          show_on_profile: epShowOnProfile,
          show_on_discover: epShowOnDiscover,
          show_ep_label: parsedEpNum !== undefined ? epShowEpLabel : false,
          is_pinned: epIsPinned,
          show_floating_ad: epShowFloatingAd,
          discover_tab: epDiscoverTab.trim(),
          search_tag: epSearchTag.trim(),
          author_name: epAuthorName.trim(),
          author_photo_url: epAuthorPhotoUrl.trim() || undefined,
          source_domain: epSourceDomain.trim() || undefined,
          audio_url: epPostKind === 'photo' && epAudioUrl.trim() ? epAudioUrl.trim() : '',
          duration_sec:
            epPostKind === 'photo'
              ? firstCarouselVideo
                ? epDuration || 60
                : 15
              : epDuration,
          notify_users: notifyUsers,
        },
        adminKey || undefined,
      );
      if (epDiscoverTab.trim() && !discoverTabs.includes(epDiscoverTab.trim())) {
        setDiscoverTabs((prev) => [...prev, epDiscoverTab.trim()]);
      }
      setEpNumInput('');
      setEpShowEpLabel(false);
      setEpShowFloatingAd(false);
      setEpTitleKm('');
      setEpTitleEn('');
      setEpCaption('');
      setEpSearchTag('');
      setEpAuthorName('');
      setEpAuthorPhotoUrl('');
      setEpSourceDomain('');
      setEpAudioUrl('');
      setEpDiscoverTab('');
      setEpVideoUrl('');
      setEpThumbUrl('');
      setEpPhotoUrls([]);
      setEpPhotoUrlInput('');
      setMessage(
        added.notifiedUsers
          ? `✅ ផុសជោគជ័យ! កំពុងផ្ញើដំណឹងទៅ Followers ${added.notifiedUsers} នាក់។`
          : '✅ បានផុសឡើងជោគជ័យ!',
      );
      await selectDramaForPosting(targetDrama, view === 'post' ? 'post' : 'episodes');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to add post');
    } finally {
      setBusy(false);
    }
  }

  async function handleCaptureThumbFromUrl() {
    const url = epVideoUrl.trim();
    if (!url || !r2Configured) return;
    setBusy(true);
    setMessage(null);
    try {
      const captured = await captureVideoThumbnailFromUrl(url);
      if (!captured?.blob) {
        setMessage('Cannot capture frame from this video URL (CORS blocked).');
        return;
      }
      setEpDuration(captured.durationSec);
      const thumbPublicUrl = await uploadFileDirectToR2(
        captured.blob,
        'posters',
        adminKey || undefined,
        undefined,
        `video-thumb-${Date.now()}.jpg`,
      );
      setEpThumbUrl(thumbPublicUrl);
      setMessage('Captured video thumbnail uploaded to Cloudflare R2!');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Capture failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleMultiPhotoUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files).slice(0, 20 - epPhotoUrls.length);
    if (list.length === 0) return;
    setBusy(true);
    setMessage(null);
    const uploaded: string[] = [];
    try {
      for (let i = 0; i < list.length; i += 1) {
        setUploadPct(Math.round(((i + 0.5) / list.length) * 100));
        const folder = list[i].type.startsWith('video/') ? 'videos' : 'posters';
        const url = await uploadFileDirectToR2(
          list[i],
          folder,
          adminKey || undefined,
        );
        uploaded.push(url);
      }
      setEpPhotoUrls((prev) => [...prev, ...uploaded]);
      setMessage(`Uploaded ${uploaded.length} media slide(s) to Cloudflare R2!`);
    } catch (err) {
      if (uploaded.length > 0) {
        setEpPhotoUrls((prev) => [...prev, ...uploaded]);
      }
      setMessage(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploadPct(null);
      setBusy(false);
    }
  }

  async function compressImageToDataUrl(file: File): Promise<string> {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl;
      });
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  async function handleR2Upload(
    file: File | undefined,
    folder: 'posters' | 'videos' | 'adminPhoto' | 'adminCover' | 'shareImage' | 'editThumb',
  ) {
    if (!file) return;
    setBusy(true);
    setUploadPct(0);
    setMessage(null);
    try {
      if ((folder === 'adminPhoto' || folder === 'adminCover') && !r2Configured) {
        const dataUrl = await compressImageToDataUrl(file);
        if (folder === 'adminCover') setProfCoverUrl(dataUrl);
        else setProfPhotoUrl(dataUrl);
        setMessage('Photo ready! Click Save Admin Profile to apply.');
        return;
      }
      const r2Folder = folder === 'videos' ? 'videos' : 'posters';
      const publicUrl = await uploadFileDirectToR2(
        file,
        r2Folder,
        adminKey || undefined,
        (pct) => setUploadPct(pct),
      );
      if (folder === 'posters') {
        setPosterUrl(publicUrl);
        setMessage('Poster uploaded to Cloudflare R2!');
      } else if (folder === 'adminPhoto') {
        setProfPhotoUrl(publicUrl);
        setMessage('Admin photo uploaded to Cloudflare R2! Click Save Admin Profile.');
      } else if (folder === 'adminCover') {
        setProfCoverUrl(publicUrl);
        setMessage('Admin cover uploaded to Cloudflare R2! Click Save Admin Profile.');
      } else if (folder === 'shareImage') {
        setProfShareImageUrl(publicUrl);
        setMessage('✅ រូបភាព Link Preview បាន Upload រួចរាល់! សូមចុច Save ដើម្បីរក្សាទុក។');
      } else if (folder === 'editThumb') {
        setEditThumbUrl(publicUrl);
        setMessage('✅ រូបភាពផុសបាន Upload រួចរាល់! សូមចុច «💾 រក្សាទុក»។');
      } else {
        setEpVideoUrl(publicUrl);
        // Automatically capture a JPEG thumbnail frame from the uploaded video file
        const captured = await captureVideoThumbnailFromFile(file);
        if (captured) {
          setEpDuration(captured.durationSec);
          if (r2Configured) {
            const thumbPublicUrl = await uploadFileDirectToR2(
              captured.blob,
              'posters',
              adminKey || undefined,
              undefined,
              `video-thumb-${Date.now()}.jpg`,
            ).catch(() => null);
            if (thumbPublicUrl) {
              setEpThumbUrl(thumbPublicUrl);
            }
          }
        }
        setMessage('Video + Thumbnail uploaded to Cloudflare R2!');
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'R2 upload failed');
    } finally {
      setUploadPct(null);
      setBusy(false);
    }
  }

  async function handleSaveAdminProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await adminUpdateProfile(
        {
          name: profName.trim() || 'ផួង ស្រីលីន',
          chat_url: profChatUrl.trim() || 'https://t.me/EE_LinFaa',
          photo_url: profPhotoUrl.trim(),
          cover_url: profCoverUrl.trim(),
          bio: profBio.trim(),
          note: profNote.trim(),
          badge_text: profBadgeText.trim(),
          chat_cta: profChatCta.trim(),
          following_count: Math.max(0, Number(profFollowing) || 0),
          followers_count: Math.max(100_000, Number(profFollowers) || 128_400),
          likes_base: Math.max(0, Number(profLikesBase) || 0),
          share_title: profShareTitle.trim(),
          share_description: profShareDesc.trim(),
          share_image_url: profShareImageUrl.trim(),
          discover_tabs: discoverTabs,
        },
        adminKey || undefined,
      );
      setMessage('បានរក្សាទុក! User ទាំងអស់នឹងឃើញដូចគ្នាភ្លាម។');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDrama(id: number) {
    setBusy(true);
    try {
      await adminDeleteDrama(id, adminKey || undefined);
      if (selectedDrama?.id === id) {
        setSelectedDrama(null);
        setEpisodes([]);
      }
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearAllCatalog() {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      return;
    }
    setBusy(true);
    setConfirmClearAll(false);
    setMessage(null);
    try {
      await adminClearCatalog(adminKey || undefined);
      setSelectedDrama(null);
      setEpisodes([]);
      setMessage('✅ បានលុបវីដេអូ និងរឿងទាំងអស់ស្អាតរួចរាល់!');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Clear failed');
    } finally {
      setBusy(false);
    }
  }

  function patchEpisodeLocally(epId: number, patch: Partial<Episode>) {
    setEpisodes((prev) =>
      prev.map((row) => (row.id === epId ? { ...row, ...patch } : row)),
    );
    setManageEpisodes((prev) =>
      prev.map((row) => (row.id === epId ? { ...row, ...patch } : row)),
    );
  }

  async function loadManageEpisodes() {
    setLoadingManage(true);
    try {
      const details = await Promise.all(
        dramas.map((d) =>
          getDramaDetail(d.id)
            .then((res) => ({ drama: d, episodes: res.episodes }))
            .catch(() => ({ drama: d, episodes: [] as Episode[] })),
        ),
      );
      const merged = details
        .flatMap(({ drama, episodes: eps }) =>
          eps.map((ep) => ({
            ...ep,
            dramaTitle: lang === 'km' ? drama.title_km : drama.title_en,
          })),
        )
        .sort((a, b) => b.id - a.id);
      setManageEpisodes(merged);
    } finally {
      setLoadingManage(false);
    }
  }

  function startEditEpisode(ep: Episode) {
    setEditingEpId(ep.id);
    setEditTitleKm((ep.title_km || ep.title_en || '').trim());
    setEditCaptionKm((ep.caption_km || ep.caption_en || '').trim());
    setEditThumbUrl((ep.thumbnail_url || '').trim());
    setEditFloatingAd(Boolean(ep.show_floating_ad));
  }

  async function handleSaveEpisodeEdit(ep: Episode) {
    setBusy(true);
    setMessage(null);
    try {
      const nextTitle =
        editTitleKm.trim() || ep.title_km || ep.title_en || `Video #${ep.episode_number}`;
      const nextCaption = editCaptionKm.trim();
      const nextThumb = editThumbUrl.trim();
      await adminUpdateEpisodeFlags(
        ep.id,
        {
          title_km: nextTitle,
          title_en: nextTitle,
          caption_km: nextCaption,
          caption_en: nextCaption,
          thumbnail_url: nextThumb || undefined,
          show_floating_ad: editFloatingAd,
        },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, {
        title_km: nextTitle,
        title_en: nextTitle,
        caption_km: nextCaption,
        caption_en: nextCaption,
        ...(nextThumb ? { thumbnail_url: nextThumb } : {}),
        show_floating_ad: editFloatingAd,
      });
      setEditingEpId(null);
      setMessage('✅ បានរក្សាទុកការកែសម្រួល និង Floating AD រួចរាល់!');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save post');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEpisode(epId: number) {
    setBusy(true);
    try {
      await adminDeleteEpisode(epId, adminKey || undefined);
      setEpisodes((prev) => prev.filter((row) => row.id !== epId));
      setManageEpisodes((prev) => prev.filter((row) => row.id !== epId));
      if (editingEpId === epId) setEditingEpId(null);
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleProfileVisibility(ep: Episode) {
    const nextVal = ep.show_on_profile === false;
    setBusy(true);
    try {
      await adminUpdateEpisodeFlags(
        ep.id,
        { show_on_profile: nextVal },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, { show_on_profile: nextVal });
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleDiscoverVisibility(ep: Episode) {
    const nextVal = ep.show_on_discover === false;
    setBusy(true);
    try {
      await adminUpdateEpisodeFlags(
        ep.id,
        { show_on_discover: nextVal },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, { show_on_discover: nextVal });
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCustomDiscoverTab() {
    const label = newDiscoverTab.trim().slice(0, 30);
    if (!label) return;
    const next = Array.from(new Set([...discoverTabs, label])).slice(0, 15);
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminUpdateProfile(
        { discover_tabs: next },
        adminKey || undefined,
      );
      setDiscoverTabs(res.adminProfile.discover_tabs || next);
      setEpDiscoverTab(label);
      setNewDiscoverTab('');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to add tab');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveCustomDiscoverTab(tabName: string) {
    const next = discoverTabs.filter((t) => t !== tabName);
    setBusy(true);
    try {
      const res = await adminUpdateProfile(
        { discover_tabs: next },
        adminKey || undefined,
      );
      setDiscoverTabs(res.adminProfile.discover_tabs || next);
      if (epDiscoverTab === tabName) setEpDiscoverTab('');
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to remove tab');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleEpLabel(ep: Episode) {
    const nextVal = ep.show_ep_label === false;
    setBusy(true);
    try {
      await adminUpdateEpisodeFlags(
        ep.id,
        { show_ep_label: nextVal },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, { show_ep_label: nextVal });
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFloatingAd(ep: Episode) {
    const nextVal = !ep.show_floating_ad;
    setBusy(true);
    try {
      await adminUpdateEpisodeFlags(
        ep.id,
        { show_floating_ad: nextVal },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, { show_floating_ad: nextVal });
      if (editingEpId === ep.id) setEditFloatingAd(nextVal);
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePin(ep: Episode) {
    const nextPin = !ep.is_pinned;
    setBusy(true);
    try {
      await adminUpdateEpisodeFlags(
        ep.id,
        { is_pinned: nextPin },
        adminKey || undefined,
      );
      patchEpisodeLocally(ep.id, { is_pinned: nextPin });
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update pin');
    } finally {
      setBusy(false);
    }
  }

  function renderEpisodeRowCard(ep: Episode & { dramaTitle?: string }) {
    const thumb = getFirstImageUrl(ep) || '/posters/admin-avatar.jpg';
    const isEditing = editingEpId === ep.id;
    return (
      <div
        key={ep.id}
        className="space-y-2 rounded-2xl bg-[#16161a] p-2.5 ring-1 ring-white/10"
      >
        <div className="flex items-center gap-2.5">
          <img
            src={thumb}
            alt=""
            className="h-14 w-10 shrink-0 rounded-lg bg-black object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-white">
              {ep.show_ep_label !== false ? `EP ${ep.episode_number}: ` : ''}
              {(lang === 'km' ? ep.title_km : ep.title_en) ||
                `Video #${ep.episode_number}`}
            </p>
            <p className="truncate text-[10px] text-white/55">
              {ep.source_domain ? `🌐 ${ep.source_domain} • ` : ''}
              {ep.photo_urls && ep.photo_urls.length > 0
                ? `PHOTO (${ep.photo_urls.length})`
                : ep.stream_type.toUpperCase()}
              {ep.dramaTitle ? ` • ${ep.dramaTitle}` : ''} •{' '}
              {ep.real_views_count ?? 0} real views
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleFloatingAd(ep)}
            className={`shrink-0 rounded-full px-2.5 py-1.5 text-[10.5px] font-black transition-colors ${
              ep.show_floating_ad
                ? 'bg-[#2AABEE] text-white shadow'
                : 'bg-white/10 text-white/65 hover:text-white'
            }`}
          >
            {ep.show_floating_ad ? '📢 AD: បើក' : '+ Floating AD'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              isEditing ? setEditingEpId(null) : startEditEpisode(ep)
            }
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs transition-colors ${
              isEditing
                ? 'bg-white text-black'
                : 'bg-white/10 text-white/80 hover:bg-white/20'
            }`}
            aria-label="Edit post"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleEpLabel(ep)}
            className={`rounded-full px-2 py-1 text-[10px] font-bold transition-colors ${
              ep.show_ep_label !== false
                ? 'bg-white/20 text-white ring-1 ring-white/40'
                : 'bg-white/5 text-white/45'
            }`}
          >
            {ep.show_ep_label !== false ? '✓ EP' : '+ EP'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleTogglePin(ep)}
            className={`rounded-full px-2 py-1 text-[10px] font-bold transition-colors ${
              ep.is_pinned
                ? 'bg-[#FE2C55]/25 text-[#FE2C55] ring-1 ring-[#FE2C55]/50'
                : 'bg-white/10 text-white/55'
            }`}
          >
            {ep.is_pinned ? '📌 Pinned' : 'Pin'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleDiscoverVisibility(ep)}
            className={`rounded-full px-2 py-1 text-[10px] font-bold transition-colors ${
              ep.show_on_discover !== false
                ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40'
                : 'bg-white/10 text-white/55'
            }`}
          >
            {ep.show_on_discover !== false ? '✓ រកមើល' : '+ រកមើល'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleProfileVisibility(ep)}
            className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${
              ep.show_on_profile !== false
                ? 'bg-[#20D5EC]/20 text-[#20D5EC] ring-1 ring-[#20D5EC]/40'
                : 'bg-white/10 text-white/55'
            }`}
          >
            {ep.show_on_profile !== false ? '✓ Profile' : '+ Add to profile'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleDeleteEpisode(ep.id)}
            className="ml-auto rounded-full bg-white/5 p-1.5 text-white/50 hover:text-[#E52E2E]"
            aria-label="Delete episode"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {isEditing && (
          <div className="space-y-2 rounded-xl border border-white/15 bg-black/70 p-2.5">
            <input
              value={editTitleKm}
              onChange={(e) => setEditTitleKm(e.target.value)}
              placeholder="ចំណងជើង..."
              className="w-full rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#2AABEE]"
            />
            <textarea
              rows={2}
              value={editCaptionKm}
              onChange={(e) => setEditCaptionKm(e.target.value)}
              placeholder="Caption / សារខ្លី..."
              className="w-full rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#2AABEE]"
            />
            <div className="flex items-center gap-1.5">
              <input
                value={editThumbUrl}
                onChange={(e) => setEditThumbUrl(e.target.value)}
                placeholder="រូបភាព Thumbnail / Preview URL..."
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#2AABEE]"
              />
              {r2Configured && (
                <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20">
                  <Upload className="h-3 w-3 text-[#20D5EC]" />
                  <span>Upload រូប</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={busy}
                    onChange={(e) => {
                      handleR2Upload(e.target.files?.[0], 'editThumb');
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-[#38BDF8]">
              <input
                type="checkbox"
                checked={editFloatingAd}
                onChange={(e) => setEditFloatingAd(e.target.checked)}
                className="accent-[#2AABEE]"
              />
              <span>📢 លោត Floating AD (Telegram ឆាតលើវីដេអូ/រូបភាព)</span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingEpId(null)}
                className="rounded-lg bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/75"
              >
                បោះបង់
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveEpisodeEdit(ep)}
                className="rounded-lg bg-[#2AABEE] px-3.5 py-1.5 text-[11px] font-black text-white disabled:opacity-50"
              >
                💾 រក្សាទុក
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/90 sm:items-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col bg-[#0d0d10] shadow-2xl safe-top sm:h-[92dvh] sm:rounded-3xl sm:border sm:border-white/10"
      >
        {/* Fixed Spacious Studio Header */}
        <div className="shrink-0 border-b border-white/10 px-4 pt-2 pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-black text-white">
                {strings.adminStudio}
              </h2>
              <p className="truncate text-[11.5px] text-white/55">
                {strings.adminSubtitle}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {requiresKey && canManage && (
                <button
                  type="button"
                  onClick={() => setShowKeyBox((v) => !v)}
                  className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/80 hover:bg-white/20"
                >
                  {showKeyBox ? 'លាក់ Key' : '🔑 Key'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white active:scale-95"
                aria-label={strings.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {canManage && (
            <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  setView('post');
                  setMessage(null);
                }}
                className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold transition-colors ${
                  view === 'post' || view === 'episodes'
                    ? 'bg-[#FE2C55] text-white'
                    : 'bg-white/10 text-white'
                }`}
              >
                🎬 ផុសថ្មី
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('manage');
                  setMessage(null);
                  loadManageEpisodes();
                }}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-extrabold transition-colors ${
                  view === 'manage'
                    ? 'bg-[#2AABEE] text-white'
                    : 'bg-white/10 text-white'
                }`}
              >
                📋 កែផុស (AD)
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('list');
                  setMessage(null);
                }}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                  view === 'list' ? 'bg-white text-black' : 'bg-white/10 text-white'
                }`}
              >
                រឿង ({dramas.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('newDrama');
                  setMessage(null);
                }}
                className={`flex shrink-0 items-center gap-1 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                  view === 'newDrama'
                    ? 'bg-[#E52E2E] text-white'
                    : 'bg-white/10 text-white'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                រឿងថ្មី
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('profile');
                  setMessage(null);
                }}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                  view === 'profile'
                    ? 'bg-[#20D5EC] text-black'
                    : 'bg-white/10 text-white'
                }`}
              >
                {strings.adminProfileTab}
              </button>
            </div>
          )}
        </div>

        {/* Spacious Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-10 no-scrollbar safe-bottom">
        {(!canManage || showKeyBox) && (
          <div className="mb-4 space-y-2 rounded-2xl bg-white/5 p-3.5 ring-1 ring-white/10">
            <label className="block text-xs font-bold text-white/80">
              ADMIN_KEY (សម្រាប់សិទ្ធិ Admin)
            </label>
            <input
              type="password"
              value={adminKey}
              onChange={(e) => {
                setAdminKey(e.target.value);
                localStorage.setItem('kissdrama_admin_key', e.target.value);
              }}
              placeholder="បញ្ចូល ADMIN_KEY របស់បងនៅទីនេះ..."
              className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-3 text-sm text-white outline-none focus:border-[#FE2C55]"
            />
          </div>
        )}

        {message && (
          <div className="mb-3 rounded-2xl bg-[#E52E2E]/20 px-3.5 py-2.5 text-xs font-bold text-white ring-1 ring-[#E52E2E]/50">
            {message}
          </div>
        )}

        {!canManage ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-white/5 p-6 text-center">
            <p className="text-sm font-semibold text-white/80">
              សូមបញ្ចូល ADMIN_KEY ខាងលើ ដើម្បីបើកកន្លែងផុសវីដេអូ និងគ្រប់គ្រងរឿង។
            </p>
          </div>
        ) : (
          <>

            {view === 'profile' && (
              <form
                onSubmit={handleSaveAdminProfile}
                className="space-y-3 rounded-2xl bg-[#16161a] p-3.5 ring-1 ring-white/10"
              >
                <div className="flex items-center gap-3 rounded-xl bg-black/40 p-2.5">
                  <img
                    src={profPhotoUrl || '/posters/admin-avatar.jpg'}
                    alt="Admin Avatar"
                    className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-[#FE2C55]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white">រូបភាព Admin Profile</p>
                    <p className="text-[10px] text-white/55">
                      ចុច Choose Photo ដើម្បីប្ដូររូបថ្មីភ្លាមៗ
                    </p>
                    <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FE2C55] px-3 py-1 text-[11px] font-bold text-white active:scale-95">
                      <Upload className="h-3 w-3" />
                      <span>ប្ដូររូបភាព (Choose Photo)</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={busy}
                        onChange={(e) => {
                          handleR2Upload(e.target.files?.[0], 'adminPhoto');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    Admin Display Name
                  </label>
                  <input
                    value={profName}
                    onChange={(e) => setProfName(e.target.value)}
                    placeholder="e.g. Vong SaChanSida / KissDrama"
                    className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#E52E2E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    Link Admin (សម្រាប់ User ចុចឆាតផ្ទាល់)
                  </label>
                  <input
                    value={profChatUrl}
                    onChange={(e) => setProfChatUrl(e.target.value)}
                    placeholder="https://t.me/EE_LinFaa"
                    className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#E52E2E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    Admin Photo URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      value={profPhotoUrl}
                      onChange={(e) => setProfPhotoUrl(e.target.value)}
                      placeholder="https://... (Admin Profile Photo)"
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#E52E2E]"
                    />
                    {r2Configured && (
                      <label className="flex cursor-pointer items-center gap-1 rounded-xl bg-white/10 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/20">
                        <Cloud className="h-3.5 w-3.5 text-[#FFB629]" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={busy}
                          onChange={(e) => {
                            handleR2Upload(e.target.files?.[0], 'adminPhoto');
                            e.target.value = '';
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      Thought Note (ពពុះសារ)
                    </label>
                    <input
                      value={profNote}
                      onChange={(e) => setProfNote(e.target.value)}
                      placeholder="ឆាតមកអូន 😘"
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      Badge Text (ស្លាក)
                    </label>
                    <input
                      value={profBadgeText}
                      onChange={(e) => setProfBadgeText(e.target.value)}
                      placeholder="ស្គាល់គ្នា"
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    Cover Background URL (រូបភាព Cover ខាងក្រោយ)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      value={profCoverUrl}
                      onChange={(e) => setProfCoverUrl(e.target.value)}
                      placeholder="https://... (Cover Banner)"
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#E52E2E]"
                    />
                    <label className="flex cursor-pointer items-center gap-1 rounded-xl bg-white/10 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/20">
                      <Upload className="h-3.5 w-3.5 text-[#20D5EC]" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={busy}
                        onChange={(e) => {
                          handleR2Upload(e.target.files?.[0], 'adminCover');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      Following
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={profFollowing}
                      onChange={(e) => setProfFollowing(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      Followers
                    </label>
                    <input
                      type="number"
                      min={100000}
                      value={profFollowers}
                      onChange={(e) => setProfFollowers(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      Likes Base
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={profLikesBase}
                      onChange={(e) => setProfLikesBase(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    សារឆាតលើ Floating Ad (ប្រើ {'{name}'} សម្រាប់ឈ្មោះ User)
                  </label>
                  <input
                    value={profChatCta}
                    onChange={(e) => setProfChatCta(e.target.value)}
                    placeholder="សួរស្ដីបងសម្លាញ់ {name}"
                    className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/75">
                    Bio
                  </label>
                  <input
                    value={profBio}
                    onChange={(e) => setProfBio(e.target.value)}
                    placeholder="ឆាតមកបងៗ 🌹🦋🍒"
                    className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                {/* Facebook / Social Link Preview Settings */}
                <div className="space-y-2.5 rounded-2xl border border-[#1877F2]/40 bg-black/50 p-3">
                  <p className="text-xs font-extrabold text-[#60A5FA]">
                    🌐 កែ Link Preview (រូបភាព & ចំណងជើងពេលផុសលើ Facebook)
                  </p>
                  <div className="overflow-hidden rounded-xl border border-white/15 bg-[#1c1e21]">
                    <img
                      src={profShareImageUrl || profPhotoUrl || '/posters/admin-avatar.jpg'}
                      alt="Link Preview"
                      className="aspect-[16/9] w-full object-cover"
                    />
                    <div className="p-2.5">
                      <p className="text-[10px] uppercase tracking-wider text-white/50">
                        {typeof window !== 'undefined' ? window.location.hostname : 'jvpcambodia.com'}
                      </p>
                      <p className="truncate text-xs font-extrabold text-white">
                        {profShareTitle || `${profName} — ឈុតវីដេអូ និងរូបភាពពិសេសៗ`}
                      </p>
                      <p className="line-clamp-1 text-[11px] text-white/65">
                        {profShareDesc || profBio || 'ចុចមើលឈុតពិសេសៗឥឡូវនេះ!'}
                      </p>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      ចំណងជើង Link Preview (Title)
                    </label>
                    <input
                      value={profShareTitle}
                      onChange={(e) => setProfShareTitle(e.target.value)}
                      placeholder="ឧ. ឈុតពិសេសៗ 18+ ចុចមើលឥឡូវនេះ 🔥"
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#1877F2]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      អក្សរពិពណ៌នាខាងក្រោម (Description)
                    </label>
                    <input
                      value={profShareDesc}
                      onChange={(e) => setProfShareDesc(e.target.value)}
                      placeholder="ឧ. ចុចមើលវីដេអូពេញដោយឥតគិតថ្លៃ..."
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#1877F2]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/75">
                      រូបភាព Link Preview (Image URL)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        value={profShareImageUrl}
                        onChange={(e) => setProfShareImageUrl(e.target.value)}
                        placeholder="https://... (Upload រូបពីទូរសព្ទ)"
                        className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#1877F2]"
                      />
                      {r2Configured && (
                        <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-[#1877F2] px-3 py-2 text-[11px] font-bold text-white active:scale-95">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload រូប</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            disabled={busy}
                            onChange={(e) => {
                              handleR2Upload(e.target.files?.[0], 'shareImage');
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-[#FE2C55] py-2.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  Save Admin Profile
                </button>
              </form>
            )}

            {view === 'manage' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setManageFilter('all')}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                      manageFilter === 'all'
                        ? 'bg-white text-black'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    ទាំងអស់ ({manageEpisodes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setManageFilter('pin')}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                      manageFilter === 'pin'
                        ? 'bg-[#FE2C55] text-white'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    📌 កំពុង Pin ({manageEpisodes.filter((e) => Boolean(e.is_pinned)).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setManageFilter('web')}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                      manageFilter === 'web'
                        ? 'bg-[#25F4EE] text-black'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    🌐 Link វេបសាយ ({manageEpisodes.filter((e) => Boolean(e.source_domain)).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setManageFilter('ad')}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                      manageFilter === 'ad'
                        ? 'bg-[#2AABEE] text-white'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    📢 មាន AD ({manageEpisodes.filter((e) => Boolean(e.show_floating_ad)).length})
                  </button>
                </div>

                <input
                  value={manageSearch}
                  onChange={(e) => setManageSearch(e.target.value)}
                  placeholder="ស្វែងរកតាមចំណងជើង ឬឈ្មោះវេបសាយ (ឧ. erome.com)..."
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#2AABEE]"
                />

                {loadingManage ? (
                  <p className="py-8 text-center text-xs text-white/60">
                    កំពុងទាញបញ្ជីផុសទាំងអស់...
                  </p>
                ) : (
                  <div className="space-y-2">
                    {manageEpisodes
                      .filter((ep) => {
                        if (manageFilter === 'pin' && !ep.is_pinned) return false;
                        if (manageFilter === 'web' && !ep.source_domain) return false;
                        if (manageFilter === 'ad' && !ep.show_floating_ad) return false;
                        const q = manageSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          (ep.title_km || '').toLowerCase().includes(q) ||
                          (ep.title_en || '').toLowerCase().includes(q) ||
                          (ep.source_domain || '').toLowerCase().includes(q) ||
                          (ep.dramaTitle || '').toLowerCase().includes(q)
                        );
                      })
                      .map((ep) => renderEpisodeRowCard(ep))}
                  </div>
                )}
              </div>
            )}

            {view === 'list' && (
              <div className="space-y-2.5">
                {dramas.length > 0 && (
                  <div className="flex items-center justify-end pb-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClearAllCatalog}
                      onBlur={() => setConfirmClearAll(false)}
                      className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-extrabold transition-colors ${
                        confirmClearAll
                          ? 'bg-[#E52E2E] text-white'
                          : 'bg-[#E52E2E]/15 text-[#FE2C55] ring-1 ring-[#FE2C55]/35'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>
                        {confirmClearAll
                          ? 'ចុចម្ដងទៀតដើម្បីលុបទាំងអស់!'
                          : 'លុបវីដេអូទាំងអស់ (Clear All)'}
                      </span>
                    </button>
                  </div>
                )}
                {dramas.length === 0 && (
                  <div className="rounded-2xl bg-white/5 p-6 text-center text-xs text-white/60">
                    មិនមានរឿង ឬវីដេអូនៅសល់ទេ។ ចុច «🎬 ផុសថ្មី» ដើម្បីផុសវីដេអូថ្មី!
                  </div>
                )}
                {dramas.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center gap-3 rounded-2xl bg-[#16161a] p-2.5 ring-1 ring-white/10"
                  >
                    <img
                      src={d.poster_url}
                      alt={d.title_en}
                      className="aspect-[3/4] w-11 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-white">
                        {lang === 'km' ? d.title_km : d.title_en}
                      </p>
                      <p className="text-[11px] text-white/55">
                        {d.genre} • {d.total_episodes} {strings.episodes}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openDramaEpisodes(d)}
                      className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
                    >
                      <Film className="h-3 w-3 text-[#E52E2E]" />
                      Episodes
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteDrama(d.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/60 hover:bg-[#E52E2E]/20 hover:text-[#E52E2E]"
                      aria-label="Delete drama"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {view === 'newDrama' && (
              <form onSubmit={handleCreateDrama} className="space-y-3">
                <input
                  required
                  value={titleKm}
                  onChange={(e) => setTitleKm(e.target.value)}
                  placeholder="ចំណងជើងខ្មែរ (Khmer Title)"
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-white"
                />
                <input
                  required
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  placeholder="English Title (e.g. Secret Billionaire)"
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="Romance">Romance</option>
                    <option value="Revenge">Revenge</option>
                    <option value="Thriller">Thriller</option>
                    <option value="Fantasy">Fantasy</option>
                  </select>
                  <input
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="Tags (CEO, Twist)"
                    className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={posterUrl}
                    onChange={(e) => setPosterUrl(e.target.value)}
                    placeholder="Poster URL (https://... or /posters/...)"
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                  />
                  {r2Configured && (
                    <label className="flex cursor-pointer items-center gap-1 rounded-xl bg-white/10 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/20">
                      <Upload className="h-3.5 w-3.5 text-[#FFB629]" />
                      <span>R2</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/svg+xml"
                        className="hidden"
                        disabled={busy}
                        onChange={(e) => {
                          handleR2Upload(e.target.files?.[0], 'posters');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {POSTER_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPosterUrl(p)}
                      className={`h-12 w-9 shrink-0 overflow-hidden rounded-lg border ${
                        posterUrl === p ? 'border-[#E52E2E]' : 'border-white/15'
                      }`}
                    >
                      <img src={p} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={synopsisKm}
                  onChange={(e) => setSynopsisKm(e.target.value)}
                  placeholder="សាច់រឿងសង្ខេប (Khmer Synopsis)"
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                />
                <textarea
                  rows={2}
                  required
                  value={synopsisEn}
                  onChange={(e) => setSynopsisEn(e.target.value)}
                  placeholder="English Synopsis"
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                />
                <div className="flex flex-wrap items-center gap-4 text-xs text-white/80">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isHot}
                      onChange={(e) => setIsHot(e.target.checked)}
                      className="accent-[#E52E2E]"
                    />
                    Hot Badge
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isFeatured}
                      onChange={(e) => setIsFeatured(e.target.checked)}
                      className="accent-[#E52E2E]"
                    />
                    Hero Featured
                  </label>
                  <label className="flex items-center gap-1.5 text-emerald-400">
                    <input
                      type="checkbox"
                      checked={notifyUsers}
                      onChange={(e) => setNotifyUsers(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    Notify Followers ({notifiableUsers})
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-white py-2.5 text-xs font-black text-black disabled:opacity-50"
                >
                  Create Drama
                </button>
              </form>
            )}

            {(view === 'post' || (view === 'episodes' && selectedDrama)) && (
              <div className="space-y-4">
                {dramas.length > 0 && (
                  <div className="flex items-center gap-2 rounded-2xl bg-[#16161a] px-3 py-2.5 ring-1 ring-white/10">
                    <Film className="h-4 w-4 shrink-0 text-[#FE2C55]" />
                    <select
                      value={selectedDrama?.id ?? dramas[0].id}
                      onChange={(e) => {
                        const chosen = dramas.find((d) => d.id === Number(e.target.value));
                        if (chosen) selectDramaForPosting(chosen, view);
                      }}
                      className="min-w-0 flex-1 bg-transparent text-xs font-bold text-white outline-none"
                    >
                      {dramas.map((d) => (
                        <option key={d.id} value={d.id} className="bg-[#0d0d10] text-white">
                          {lang === 'km' ? d.title_km : d.title_en} ({d.total_episodes}{' '}
                          {strings.episodes})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <form onSubmit={handleAddEpisode} className="space-y-3 rounded-2xl bg-[#16161a] p-3.5 ring-1 ring-white/10">
                  {/* 1-Click Universal + Batch Collection Link Importer */}
                  <div className="space-y-2 rounded-2xl border border-[#25F4EE]/30 bg-black/60 p-2.5">
                    <p className="text-[11px] font-extrabold text-[#25F4EE]">
                      🌐 ផុសលឿនដោយបិទភ្ជាប់ Link (១ឈុត ឬ Link រួម TikTok Search / @Account / ច្រើន Link)
                    </p>
                    <textarea
                      rows={2}
                      value={tiktokLinkInput}
                      onChange={(e) => setTiktokLinkInput(e.target.value)}
                      placeholder="https://www.tiktok.com/search?q=ស្រីស្អាត ឬ @username ឬ Link ច្រើនដាក់មួយបន្ទាត់មួយ..."
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none focus:border-[#25F4EE]"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={batchCount}
                        onChange={(e) => setBatchCount(Number(e.target.value))}
                        className="rounded-xl border border-white/15 bg-black px-2 py-2 text-[11px] font-bold text-white outline-none"
                        title="ចំនួនវីដេអូទាញរួម"
                      >
                        <option value={5}>5 ឈុត</option>
                        <option value={10}>10 ឈុត</option>
                        <option value={15}>15 ឈុត</option>
                        <option value={20}>20 ឈុត</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy || !tiktokLinkInput.trim()}
                        onClick={() => handleBatchImportLinks()}
                        className="flex-1 rounded-xl bg-gradient-to-r from-[#25F4EE] to-[#FE2C55] px-3 py-2 text-[11px] font-black text-black disabled:opacity-40 active:scale-95"
                      >
                        {importingTikTok ? 'កំពុងទាញ & ផុស...' : `⚡ ផុសរួម (${batchCount} ឈុត)`}
                      </button>
                      <button
                        type="button"
                        disabled={busy || !tiktokLinkInput.trim()}
                        onClick={() => handleImportTikTokUrl()}
                        className="shrink-0 rounded-xl bg-white/15 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-40 active:scale-95"
                      >
                        {importingTikTok ? '...' : 'ទាញ១ឈុត'}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 pt-0.5 text-[11px] font-semibold text-[#38BDF8]">
                      <input
                        type="checkbox"
                        checked={epShowFloatingAd}
                        onChange={(e) => setEpShowFloatingAd(e.target.checked)}
                        className="accent-[#2AABEE]"
                      />
                      <span>📢 លោត Floating AD (Telegram ឆាតលើវីដេអូ/រូបភាព)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowBookmarkHelper((v) => !v)}
                      className="text-[11px] font-bold text-[#25F4EE] underline-offset-2 hover:underline"
                    >
                      🔖 វិធី Copy Link ទាំងអស់ពី TikTok Search (ដំណើរការ ១០០%)
                    </button>
                    {showBookmarkHelper && (
                      <div className="space-y-1.5 rounded-xl border border-white/15 bg-black/80 p-2.5 text-[11px] text-white/85">
                        <p className="font-bold text-white">
                          របៀបទាញ 10-20 វីដេអូពីផ្ទាំង TikTok Search លើ Chrome:
                        </p>
                        <p>
                          ១. ចុចប៊ូតុងខាងក្រោមដើម្បី Copy កូដ Bookmarklet ហើយរក្សាទុកជា Bookmark លើ Chrome។
                        </p>
                        <p>
                          ២. បើកផ្ទាំង TikTok Search ឬ Profile រួចចុច Bookmark នោះ → វានឹង Copy Link វីដេអូទាំងអស់អូតូ។
                        </p>
                        <p>
                          ៣. មកបិទភ្ជាប់ (Paste) ចូលប្រអប់ខាងលើ ហើយចុច <b>⚡ ផុសរួម</b> ជាការស្រេច!
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(TIKTOK_COLLECTOR_BOOKMARKLET);
                              setMessage('✅ បាន Copy កូដ Bookmarklet! យកទៅដាក់ក្នុង URL របស់ Chrome Bookmark រួចចុចលើទំព័រ TikTok Search។');
                            } catch {
                              setMessage('សូម Copy កូដដោយដៃពីប្រអប់ខាងក្រោម៖');
                            }
                          }}
                          className="w-full rounded-lg bg-[#25F4EE] py-1.5 text-[11px] font-black text-black active:scale-95"
                        >
                          📋 Copy កូដ Bookmarklet (ទាញ Link រួមពី Chrome)
                        </button>
                        <input
                          readOnly
                          onFocus={(e) => e.currentTarget.select()}
                          value={TIKTOK_COLLECTOR_BOOKMARKLET}
                          className="w-full rounded-lg border border-white/15 bg-black px-2 py-1 font-mono text-[10px] text-white/75 outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {/* Video vs Photo Carousel switcher */}
                  <div className="grid grid-cols-2 gap-2 rounded-2xl bg-black p-1.5">
                    <button
                      type="button"
                      onClick={() => setEpPostKind('video')}
                      className={`rounded-xl py-2.5 text-xs font-extrabold transition-colors ${
                        epPostKind === 'video'
                          ? 'bg-[#FE2C55] text-white'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      🎬 វីដេអូទោល (Video)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEpPostKind('photo')}
                      className={`rounded-xl py-2.5 text-xs font-extrabold transition-colors ${
                        epPostKind === 'photo'
                          ? 'bg-[#20D5EC] text-black'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      🖼️ រូប / វីដេអូលាយ (អូស)
                    </button>
                  </div>

                  {epPostKind === 'video' ? (
                    <div className="space-y-2.5">
                      {r2Configured && (
                        <label className="flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[#FE2C55]/50 bg-[#FE2C55]/10 px-4 py-4 text-center transition-colors hover:bg-[#FE2C55]/15 active:scale-[0.99]">
                          <Cloud className="h-6 w-6 text-[#FE2C55]" />
                          <span className="text-sm font-extrabold text-white">
                            📤 ចុចជ្រើសរើសវីដេអូពីទូរសព្ទ (Upload R2)
                          </span>
                          <span className="text-[11px] text-white/60">
                            គាំទ្រ MP4 / MOV — ចាប់រូប Thumbnail អូតូ
                          </span>
                          <input
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                            className="hidden"
                            disabled={busy}
                            onChange={(e) => {
                              handleR2Upload(e.target.files?.[0], 'videos');
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}
                      <input
                        required
                        value={epVideoUrl}
                        onChange={(e) => setEpVideoUrl(e.target.value)}
                        placeholder="ឬបិទភ្ជាប់ Video URL (https://... .mp4 ឬ .m3u8)"
                        className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#FE2C55]"
                      />
                      {/^https?:\/\/\S+$/i.test(epVideoUrl.trim()) &&
                        !/\.(mp4|webm|mov|m3u8)(\?.*)?$/i.test(epVideoUrl.trim()) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleImportTikTokUrl(epVideoUrl)}
                            className="w-full rounded-xl bg-[#25F4EE] py-2 text-xs font-extrabold text-black active:scale-95 disabled:opacity-50"
                          >
                            {importingTikTok
                              ? 'កំពុងទាញវីដេអូ/រូបភាពពី Link...'
                              : '✨ ទាញវីដេអូ / រូបភាពពី Link វេបសាយនេះ'}
                          </button>
                        )}

                      {/* Captured / Custom Video Thumbnail Preview */}
                      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 p-2">
                        {epThumbUrl ? (
                          <img
                            src={epThumbUrl}
                            alt="Video thumbnail"
                            className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/20"
                          />
                        ) : (
                          <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-[10px] text-white/40">
                            Thumb
                          </div>
                        )}
                        <input
                          value={epThumbUrl}
                          onChange={(e) => setEpThumbUrl(e.target.value)}
                          placeholder="រូបភាព Thumbnail (ចាប់អូតូពេល Upload វីដេអូ)"
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                        />
                        {r2Configured && epVideoUrl.trim() && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleCaptureThumbFromUrl}
                            className="shrink-0 rounded-xl bg-[#20D5EC] px-3 py-2 text-[11px] font-extrabold text-black active:scale-95 disabled:opacity-50"
                          >
                            ចាប់រូប
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 rounded-2xl border border-white/10 bg-black/50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white/85">
                          Slides អូស ({epPhotoUrls.length}/20)
                        </span>
                        {r2Configured && (
                          <label className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#20D5EC] px-3.5 py-2 text-xs font-extrabold text-black active:scale-95">
                            <Upload className="h-4 w-4" />
                            <span>ជ្រើសរូប / វីដេអូច្រើន</span>
                            <input
                              type="file"
                              multiple
                              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                              className="hidden"
                              disabled={busy}
                              onChange={(e) => {
                                handleMultiPhotoUpload(e.target.files);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          value={epPhotoUrlInput}
                          onChange={(e) => setEpPhotoUrlInput(e.target.value)}
                          placeholder="ឬដាក់ Link រូបភាព / វីដេអូ (.jpg, .mp4)"
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const url = epPhotoUrlInput.trim();
                            if (!url) return;
                            setEpPhotoUrls((prev) => [...prev, url]);
                            setEpPhotoUrlInput('');
                          }}
                          className="rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white"
                        >
                          + Add
                        </button>
                      </div>

                      {epPhotoUrls.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto pt-1 no-scrollbar">
                          {epPhotoUrls.map((url, idx) => {
                            const slideVideo = isVideoUrl(url);
                            return (
                              <div
                                key={`${url}-${idx}`}
                                className="relative h-20 w-15 shrink-0 overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/20"
                              >
                                {slideVideo ? (
                                  <video
                                    src={url}
                                    muted
                                    playsInline
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <img
                                    src={url}
                                    alt={`Slide ${idx + 1}`}
                                    className="h-full w-full object-cover"
                                  />
                                )}
                                <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 text-[10px] font-bold text-white">
                                  {slideVideo ? `▶ ${idx + 1}` : idx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEpPhotoUrls((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-xs font-bold text-white"
                                  aria-label="Remove slide"
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <input
                        value={epAudioUrl}
                        onChange={(e) => setEpAudioUrl(e.target.value)}
                        placeholder="🎵 Link ចម្រៀងផ្ទៃខាងក្រោយ (.mp3 — ទាញអូតូពី TikTok)"
                        className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none placeholder:text-white/40"
                      />
                    </div>
                  )}
                  {uploadPct !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-bold text-white/75">
                        <span>កំពុង Upload ទៅ Cloudflare R2...</span>
                        <span>{uploadPct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-[#FE2C55] transition-all"
                          style={{ width: `${uploadPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <input
                    value={epTitleKm}
                    onChange={(e) => setEpTitleKm(e.target.value)}
                    placeholder="ចំណងជើង Video (ឧ. ឈុតពិសេសថ្ងៃនេះ...)"
                    className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/40"
                  />
                  <textarea
                    rows={2}
                    value={epCaption}
                    onChange={(e) => setEpCaption(e.target.value)}
                    placeholder="Caption / សរសេរទាក់ទាញ (ទុកទទេបើមិនចង់ដាក់)"
                    className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white outline-none focus:border-white/40"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={epSearchTag}
                      onChange={(e) => setEpSearchTag(e.target.value)}
                      placeholder="Tag Search Comment"
                      className="col-span-2 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none"
                    />
                    <input
                      type="number"
                      min={1}
                      value={epNumInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEpNumInput(val);
                        setEpShowEpLabel(Boolean(val.trim()));
                      }}
                      placeholder={`EP # (ស្រេចចិត្ត)`}
                      className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white outline-none placeholder:text-white/40"
                    />
                  </div>
                  <div className="space-y-2 rounded-xl border border-white/10 bg-black/50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-white/80">
                        Tab ក្នុងផ្ទាំង រកមើល (Discover Category)
                      </span>
                      {epDiscoverTab && (
                        <button
                          type="button"
                          onClick={() => setEpDiscoverTab('')}
                          className="text-[10px] font-semibold text-white/50 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEpDiscoverTab('')}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          epDiscoverTab === ''
                            ? 'bg-white text-black'
                            : 'bg-white/10 text-white/70'
                        }`}
                      >
                        ទូទៅ (ទាំងអស់)
                      </button>
                      {discoverTabs.map((tabName) => {
                        const selected = epDiscoverTab === tabName;
                        return (
                          <span
                            key={tabName}
                            className={`inline-flex items-center gap-1 rounded-full pl-2.5 pr-1.5 py-1 text-[11px] font-semibold ${
                              selected
                                ? 'bg-[#FE2C55] text-white'
                                : 'bg-white/10 text-white/80'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setEpDiscoverTab(tabName)}
                            >
                              {tabName}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveCustomDiscoverTab(tabName)}
                              aria-label={`Remove ${tabName}`}
                              className="rounded-full p-0.5 text-white/70 hover:bg-black/25 hover:text-white"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        value={newDiscoverTab}
                        onChange={(e) => setNewDiscoverTab(e.target.value)}
                        placeholder="បន្ថែមឈ្មោះ Tab ថ្មី (ឧ. ក្ដៅសាច់, VIP...)"
                        className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-[11px] text-white outline-none placeholder:text-white/40"
                      />
                      <button
                        type="button"
                        disabled={busy || !newDiscoverTab.trim()}
                        onClick={handleAddCustomDiscoverTab}
                        className="shrink-0 rounded-lg bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/25 disabled:opacity-40"
                      >
                        + Add Tab
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#20D5EC]">
                      <input
                        type="checkbox"
                        checked={epShowOnProfile}
                        onChange={(e) => setEpShowOnProfile(e.target.checked)}
                        className="accent-[#20D5EC]"
                      />
                      <span>Add to profile (បង្ហាញក្នុង Profile Admin)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                      <input
                        type="checkbox"
                        checked={epShowOnDiscover}
                        onChange={(e) => setEpShowOnDiscover(e.target.checked)}
                        className="accent-amber-400"
                      />
                      <span>Add to រកមើល (បង្ហាញក្នុង Discover)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#FE2C55]">
                      <input
                        type="checkbox"
                        checked={epIsPinned}
                        onChange={(e) => setEpIsPinned(e.target.checked)}
                        className="accent-[#FE2C55]"
                      />
                      <span>📌 Pin (1M-3M Views)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#2AABEE]">
                      <input
                        type="checkbox"
                        checked={epShowFloatingAd}
                        onChange={(e) => setEpShowFloatingAd(e.target.checked)}
                        className="accent-[#2AABEE]"
                      />
                      <span>📢 លោត Floating AD (Telegram ឆាតលើវីដេអូ)</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                      <input
                        type="checkbox"
                        checked={notifyUsers}
                        onChange={(e) => setNotifyUsers(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Notify Followers ({notifiableUsers})</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-2xl bg-[#FE2C55] py-3.5 text-sm font-black text-white shadow-lg active:scale-[0.99] disabled:opacity-50"
                  >
                    🚀 ផុសឥឡូវនេះ{' '}
                    {epNumInput.trim() && epShowEpLabel
                      ? `(EP ${epNumInput.trim()})`
                      : `(#${epNum})`}
                  </button>
                </form>

                <div className="space-y-2">
                  {[...episodes]
                    .sort((a, b) => b.id - a.id)
                    .map((ep) => renderEpisodeRowCard(ep))}
                </div>
              </div>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  );
}
