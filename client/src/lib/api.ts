import type {
  AdminProfile,
  Drama,
  Episode,
  EpisodeComment,
  FeedItem,
  User,
  WatchHistoryItem,
} from '../types';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(path, { cache: 'no-store', ...init, headers });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function authenticateTelegram(initData: string): Promise<{
  token: string;
  user: User;
  mode: 'telegram' | 'dev';
  miniAppLinkBase?: string | null;
  adminProfile?: AdminProfile;
}> {
  const result = await apiFetch<{
    token: string;
    user: User;
    mode: 'telegram' | 'dev';
    miniAppLinkBase?: string | null;
    adminProfile?: AdminProfile;
  }>('/api/auth/telegram', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
  setAuthToken(result.token);
  return result;
}

export function getAppInfo() {
  return apiFetch<{
    miniAppLinkBase: string | null;
    botUsername: string | null;
    adminProfile?: AdminProfile;
  }>('/api/auth/app-info');
}

export function saveNotifyPermission(allowed: boolean) {
  return apiFetch<{ ok: boolean; can_notify: boolean }>(
    '/api/auth/notify-permission',
    {
      method: 'POST',
      body: JSON.stringify({ allowed }),
    },
  );
}

export function getDramas(params?: {
  genre?: string;
  q?: string;
  featured?: boolean;
}) {
  const qs = new URLSearchParams();
  if (params?.genre && params.genre !== 'All') qs.set('genre', params.genre);
  if (params?.q) qs.set('q', params.q);
  if (params?.featured) qs.set('featured', '1');
  const query = qs.toString();
  return apiFetch<{ dramas: Drama[]; genres: string[] }>(
    `/api/dramas${query ? `?${query}` : ''}`,
  );
}

export function getDramaDetail(dramaId: number) {
  return apiFetch<{
    drama: Drama;
    episodes: Episode[];
    lastWatched: { episode_id: number; progress_sec: number } | null;
  }>(`/api/dramas/${dramaId}`);
}

export function toggleDramaFavorite(dramaId: number) {
  return apiFetch<{ drama_id: number; is_favorite: boolean }>(
    `/api/dramas/${dramaId}/favorite`,
    { method: 'POST' },
  );
}

export function getFavorites() {
  return apiFetch<{ dramas: Drama[] }>('/api/dramas/favorites/list');
}

export function getShotsFeed(dramaId?: number) {
  const qs = dramaId ? `?dramaId=${dramaId}` : '';
  return apiFetch<{ feed: FeedItem[] }>(`/api/episodes/feed${qs}`);
}

export function toggleEpisodeLike(episodeId: number) {
  return apiFetch<{ episode_id: number; is_liked: boolean; likes_count: number }>(
    `/api/episodes/${episodeId}/like`,
    { method: 'POST' },
  );
}

export function recordEpisodeView(episodeId: number) {
  return apiFetch<{ episode_id: number; views_count: number }>(
    `/api/episodes/${episodeId}/view`,
    { method: 'POST' },
  );
}

export function saveWatchHistory(
  dramaId: number,
  episodeId: number,
  progressSec: number,
) {
  return apiFetch<{ ok: boolean }>('/api/episodes/history', {
    method: 'POST',
    body: JSON.stringify({
      drama_id: dramaId,
      episode_id: episodeId,
      progress_sec: progressSec,
    }),
  });
}

export function getWatchHistory() {
  return apiFetch<{ history: WatchHistoryItem[] }>('/api/episodes/history/list');
}

export function getEpisodeComments(
  episodeId: number,
  sort: 'top' | 'newest' = 'top',
) {
  return apiFetch<{
    comments: EpisodeComment[];
    totalCount: number;
    r2Enabled?: boolean;
  }>(`/api/episodes/${episodeId}/comments?sort=${sort}`);
}

export function postEpisodeComment(
  episodeId: number,
  payload: {
    body?: string;
    parentId?: number | null;
    mediaUrl?: string | null;
    mediaType?: 'image' | 'voice' | null;
    audioDurationSec?: number | null;
  },
) {
  return apiFetch<{ comment: EpisodeComment; totalCount: number }>(
    `/api/episodes/${episodeId}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({
        body: payload.body || '',
        parent_id: payload.parentId ?? null,
        media_url: payload.mediaUrl ?? null,
        media_type: payload.mediaType ?? null,
        audio_duration_sec: payload.audioDurationSec ?? null,
      }),
    },
  );
}

export async function uploadCommentMediaToR2(
  episodeId: number,
  file: Blob,
  filename: string,
  contentType: string,
): Promise<string> {
  const { uploadUrl, publicUrl } = await apiFetch<{
    uploadUrl: string;
    publicUrl: string;
  }>(`/api/episodes/${episodeId}/comment-upload-url`, {
    method: 'POST',
    body: JSON.stringify({ filename, contentType }),
  });

  const cleanType = contentType.split(';')[0].trim();
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': cleanType },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`Upload failed (HTTP ${putRes.status})`);
  }
  return publicUrl;
}

export function toggleCommentLike(commentId: number) {
  return apiFetch<{ comment_id: number; is_liked: boolean; likes_count: number }>(
    `/api/episodes/comments/${commentId}/like`,
    { method: 'POST' },
  );
}

export function deleteEpisodeComment(commentId: number) {
  return apiFetch<{
    ok: boolean;
    deleted_id: number;
    episode_id: number;
    totalCount: number;
  }>(`/api/episodes/comments/${commentId}`, { method: 'DELETE' });
}

export function getAdminStatus(adminKey?: string) {
  return apiFetch<{
    canManage: boolean;
    requiresKey: boolean;
    r2Configured: boolean;
    notifiableUsers: number;
    adminProfile?: AdminProfile;
  }>('/api/admin/status', {
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
  });
}

export function adminUpdateProfile(
  payload: {
    name?: string;
    username?: string;
    chat_url?: string;
    photo_url?: string;
    cover_url?: string;
    bio?: string;
    note?: string;
    badge_text?: string;
    chat_cta?: string;
    following_count?: number;
    followers_count?: number;
    likes_base?: number;
    discover_tabs?: string[];
    share_title?: string;
    share_description?: string;
    share_image_url?: string;
  },
  adminKey?: string,
) {
  return apiFetch<{ ok: boolean; adminProfile: AdminProfile }>(
    '/api/admin/profile',
    {
      method: 'PUT',
      headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
      body: JSON.stringify(payload),
    },
  );
}

export function requestR2UploadUrl(
  payload: {
    filename: string;
    contentType: string;
    folder: 'videos' | 'posters';
  },
  adminKey?: string,
) {
  return apiFetch<{
    uploadUrl: string;
    publicUrl: string;
    key: string;
    contentType: string;
  }>('/api/admin/upload-url', {
    method: 'POST',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export async function uploadFileDirectToR2(
  file: Blob,
  folder: 'videos' | 'posters',
  adminKey?: string,
  onProgress?: (pct: number) => void,
  filenameOverride?: string,
): Promise<string> {
  const fallbackType =
    folder === 'posters' ? 'image/jpeg' : 'video/mp4';
  const contentType = file.type || fallbackType;
  const filename =
    filenameOverride || (file instanceof File ? file.name : `upload-${Date.now()}.jpg`);
  const { uploadUrl, publicUrl } = await requestR2UploadUrl(
    { filename, contentType, folder },
    adminKey,
  );

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`R2 upload failed (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () =>
      reject(new Error('Network/CORS error uploading directly to R2'));
    xhr.send(file);
  });

  return publicUrl;
}

export function adminCreateDrama(
  payload: {
    title_en: string;
    title_km: string;
    synopsis_en: string;
    synopsis_km: string;
    genre: string;
    tags: string[];
    poster_url: string;
    is_featured: boolean;
    is_hot: boolean;
    notify_users?: boolean;
  },
  adminKey?: string,
) {
  return apiFetch<{ drama: Drama; notifiedUsers?: number }>('/api/admin/dramas', {
    method: 'POST',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export function adminDeleteDrama(dramaId: number, adminKey?: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/dramas/${dramaId}`, {
    method: 'DELETE',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
  });
}

export function adminUpdateDrama(
  dramaId: number,
  payload: {
    title_en?: string;
    title_km?: string;
    synopsis_en?: string;
    synopsis_km?: string;
    genre?: string;
    tags?: string[] | string;
    poster_url?: string;
    show_episodes?: boolean;
  },
  adminKey?: string,
) {
  return apiFetch<{ ok: boolean; drama: Drama }>(`/api/admin/dramas/${dramaId}`, {
    method: 'PATCH',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export function adminClearCatalog(adminKey?: string) {
  return apiFetch<{ ok: boolean }>('/api/admin/catalog', {
    method: 'DELETE',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
  });
}

export function adminImportWebUrl(url: string, adminKey?: string) {
  return apiFetch<{
    ok: boolean;
    kind: 'video' | 'photo' | 'mixed';
    title: string;
    description?: string;
    authorName?: string;
    authorAvatarUrl?: string;
    sourceDomain?: string;
    videoUrl: string;
    thumbnailUrl: string;
    audioUrl?: string;
    photoUrls: string[];
    durationSec: number;
    mirroredToR2: boolean;
  }>('/api/admin/import-url', {
    method: 'POST',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify({ url }),
  });
}

export function adminImportTikTok(url: string, adminKey?: string) {
  return adminImportWebUrl(url, adminKey);
}

export function adminAddEpisode(
  dramaId: number,
  payload: {
    episode_number?: number;
    title_en: string;
    title_km: string;
    caption_en: string;
    caption_km: string;
    video_url?: string;
    thumbnail_url?: string;
    photo_urls?: string[];
    show_on_profile?: boolean;
    show_on_discover?: boolean;
    show_ep_label?: boolean;
    is_pinned?: boolean;
    show_floating_ad?: boolean;
    discover_tab?: string;
    search_tag?: string;
    author_name?: string;
    author_photo_url?: string;
    source_domain?: string;
    audio_url?: string;
    duration_sec: number;
    notify_users?: boolean;
  },
  adminKey?: string,
) {
  return apiFetch<{ episode: Episode; notifiedUsers?: number }>(
    `/api/admin/dramas/${dramaId}/episodes`,
    {
      method: 'POST',
      headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
      body: JSON.stringify(payload),
    },
  );
}

export function adminBatchImportEpisodes(
  dramaId: number,
  payload: {
    input: string;
    count?: number;
    show_on_profile?: boolean;
    show_on_discover?: boolean;
    show_ep_label?: boolean;
    is_pinned?: boolean;
    show_floating_ad?: boolean;
    discover_tab?: string;
    search_tag?: string;
  },
  adminKey?: string,
) {
  return apiFetch<{
    ok: boolean;
    importedCount: number;
    skippedCount: number;
    failedCount: number;
    episodes: Episode[];
  }>(`/api/admin/dramas/${dramaId}/import-batch`, {
    method: 'POST',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export function adminDeleteEpisode(episodeId: number, adminKey?: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/episodes/${episodeId}`, {
    method: 'DELETE',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
  });
}

export function adminUpdateEpisodeFlags(
  episodeId: number,
  flags: {
    title_km?: string;
    title_en?: string;
    caption_km?: string;
    caption_en?: string;
    thumbnail_url?: string;
    show_on_profile?: boolean;
    show_on_discover?: boolean;
    show_ep_label?: boolean;
    is_pinned?: boolean;
    show_floating_ad?: boolean;
    discover_tab?: string;
  },
  adminKey?: string,
) {
  return apiFetch<{
    ok: boolean;
    id: number;
    title_km: string;
    title_en: string;
    caption_km: string;
    caption_en: string;
    show_on_profile: boolean;
    show_on_discover: boolean;
    show_ep_label: boolean;
    is_pinned: boolean;
    show_floating_ad: boolean;
    discover_tab: string;
  }>(`/api/admin/episodes/${episodeId}`, {
    method: 'PATCH',
    headers: adminKey ? { 'X-Admin-Key': adminKey } : undefined,
    body: JSON.stringify(flags),
  });
}
