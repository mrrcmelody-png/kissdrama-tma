import crypto from 'node:crypto';
import { putR2BinaryObject } from './r2.js';

const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  Accept: 'application/json, text/plain, */*',
};

/**
 * Extract and validate a public TikTok HTTPS URL from free text.
 */
export function extractTikTokUrl(rawInput) {
  const raw = String(rawInput || '');
  const match = raw.match(
    /(?:https?:\/\/)?(?:www\.|vt\.|vm\.|m\.)?tiktok\.com\/[^\s<>"']+/i,
  );
  if (!match) return null;

  const candidate = /^https?:\/\//i.test(match[0])
    ? match[0]
    : `https://${match[0]}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'tiktok.com' && !host.endsWith('.tiktok.com')) {
      return null;
    }
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return null;
  }
}

function resolveAbsoluteUrl(rawUrl, originBase) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://')) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `${originBase.replace(/\/+$/, '')}${s}`;
  return '';
}

async function fetchBinaryWithLimit(url, maxBytes, fetchImpl, headers = {}) {
  const res = await fetchImpl(url, {
    headers: { ...DEFAULT_HEADERS, ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Media download failed: HTTP ${res.status}`);
  }
  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`Media exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)}MB limit`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0) {
    throw new Error('Downloaded media file is empty');
  }
  if (buf.byteLength > maxBytes) {
    throw new Error(`Media exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)}MB limit`);
  }
  const contentType = String(res.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return { buffer: buf, contentType };
}

function normalizeTikWmItem(data, origin = 'https://www.tikwm.com') {
  if (!data || typeof data !== 'object') return null;
  const images = Array.isArray(data.images)
    ? data.images
        .map((u) => resolveAbsoluteUrl(u, origin))
        .filter(Boolean)
        .slice(0, 20)
    : [];
  const playUrl = resolveAbsoluteUrl(
    data.play || data.hdplay || data.wmplay || '',
    origin,
  );
  const coverUrl = resolveAbsoluteUrl(
    data.origin_cover || data.cover || '',
    origin,
  );
  const musicUrl = resolveAbsoluteUrl(
    data.music || data.music_info?.play || (images.length > 0 ? data.play : '') || '',
    origin,
  );
  const title = String(data.title || '').trim().slice(0, 220);
  const authorName = String(
    data.author?.nickname || data.author?.unique_id || '',
  )
    .trim()
    .slice(0, 60);
  const authorAvatarUrl = resolveAbsoluteUrl(
    data.author?.avatar || data.author?.avatar_thumb || '',
    origin,
  );
  const durationSec = Math.max(5, Math.round(Number(data.duration) || 30));

  if (images.length === 0 && !playUrl) return null;

  return {
    kind: images.length > 0 ? 'photo' : 'video',
    title,
    authorName,
    authorAvatarUrl,
    playUrl,
    coverUrl,
    musicUrl,
    images,
    durationSec,
    referer: 'https://www.tikwm.com/',
  };
}

/**
 * Parse a TikTok collection URL (search, hashtag, or user profile) or plain keyword/@handle.
 * Returns null when given a single video/photo post URL.
 */
export function parseTikTokCollectionTarget(rawInput, { allowPlainKeyword = false } = {}) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(
    /(?:https?:\/\/|(?:www\.|m\.|vt\.|vm\.)?tiktok\.com\/)[^\s<>"']+/i,
  );
  if (urlMatch) {
    try {
      const candidate = /^https?:\/\//i.test(urlMatch[0])
        ? urlMatch[0]
        : `https://${urlMatch[0]}`;
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'tiktok.com' && !host.endsWith('.tiktok.com')) return null;

      const path = parsed.pathname.replace(/\/+$/, '');
      // Single post URLs (/video/... or /photo/... or shortlinks like vt.tiktok.com/ZS...)
      if (/\/(?:video|photo)\/\d+/i.test(path)) return null;
      if (host !== 'tiktok.com' && host !== 'www.tiktok.com' && host !== 'm.tiktok.com') {
        return null;
      }

      // Search page: /search?q=... or /search/video?q=...
      if (path === '/search' || path.startsWith('/search/')) {
        const q = (parsed.searchParams.get('q') || '').trim();
        if (q) return { type: 'search', keywords: q };
      }

      // Hashtag page: /tag/<name>
      const tagMatch = path.match(/^\/tag\/([^/]+)/i);
      if (tagMatch) {
        const tag = decodeURIComponent(tagMatch[1]).replace(/^#/, '').trim();
        if (tag) return { type: 'search', keywords: `#${tag}` };
      }

      // Profile page: /@username
      const userMatch = path.match(/^\/@([^/]+)$/);
      if (userMatch) {
        const handle = decodeURIComponent(userMatch[1]).replace(/^@/, '').trim();
        if (handle) return { type: 'user', uniqueId: `@${handle}` };
      }
    } catch {
      return null;
    }
    return null;
  }

  if (!allowPlainKeyword) return null;
  if (/^@[A-Za-z0-9._-]{2,}$/.test(trimmed)) {
    return { type: 'user', uniqueId: trimmed };
  }
  return { type: 'search', keywords: trimmed.slice(0, 120) };
}

export async function resolveTikTokCollection(
  rawInput,
  { count = 10, cursor = 0, allowPlainKeyword = true, fetchImpl = fetch } = {},
) {
  const target = parseTikTokCollectionTarget(rawInput, { allowPlainKeyword });
  if (!target) {
    throw new Error('សូមដាក់ Link TikTok Search, Profile (@username), Hashtag ឬពាក្យស្វែងរកត្រឹមត្រូវ។');
  }

  const limit = Math.max(1, Math.min(20, Number(count) || 10));
  const form = new URLSearchParams();
  let endpoint = '';
  if (target.type === 'user') {
    endpoint = 'https://www.tikwm.com/api/user/posts';
    form.set('unique_id', target.uniqueId);
    form.set('count', String(limit));
    form.set('cursor', String(cursor || 0));
  } else {
    endpoint = 'https://www.tikwm.com/api/feed/search';
    form.set('keywords', target.keywords);
    form.set('count', String(limit));
    form.set('cursor', String(cursor || 0));
    form.set('HD', '1');
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      ...DEFAULT_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        'TikTok Search ត្រូវបាន Cloudflare បិទមិនឲ្យទាញដោយផ្ទាល់ពី Server (403)។ សូមចុច «🔖 វិធី Copy Link ទាំងអស់ពី TikTok Search» ដើម្បីទាញ Link ចូលម្ដង 10-20 ឈុត!',
      );
    }
    throw new Error(`TikTok collection HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json || json.code !== 0 || !json.data) {
    throw new Error(json?.msg || 'មិនអាចទាញបញ្ជីវីដេអូពី TikTok Link នេះបានទេ');
  }

  const rawList = Array.isArray(json.data.videos)
    ? json.data.videos
    : Array.isArray(json.data.aweme_list)
      ? json.data.aweme_list
      : Array.isArray(json.data)
        ? json.data
        : [];

  const items = rawList
    .map((entry) => normalizeTikWmItem(entry))
    .filter(Boolean)
    .slice(0, limit);

  if (items.length === 0) {
    throw new Error('រកមិនឃើញវីដេអូ ឬរូបភាពក្នុង Link រួមនេះទេ');
  }
  return items;
}

async function resolveViaTikWm(cleanUrl, fetchImpl) {
  const endpoint = `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetchImpl(endpoint, {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1300 * (attempt + 1)));
      continue;
    }
    if (!res.ok) {
      throw new Error(`TikTok resolver HTTP ${res.status}`);
    }
    const json = await res.json();
    const errMsg = String(json?.msg || '');
    if (
      (!json || json.code !== 0 || !json.data) &&
      attempt < 2 &&
      /limit|second|frequent|busy/i.test(errMsg)
    ) {
      await new Promise((r) => setTimeout(r, 1300 * (attempt + 1)));
      continue;
    }
    if (!json || json.code !== 0 || !json.data) {
      throw new Error(errMsg || 'TikTok video could not be parsed');
    }

    const normalized = normalizeTikWmItem(json.data);
    if (!normalized) {
      throw new Error('No playable TikTok video or photo found');
    }
    return normalized;
  }
  throw new Error('TikTok resolver rate limited');
}

async function resolveViaTikTokHtml(cleanUrl, fetchImpl) {
  const res = await fetchImpl(cleanUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`TikTok page HTTP ${res.status}`);
  }
  const html = await res.text();
  const match = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) {
    throw new Error('Could not extract TikTok metadata');
  }
  const parsed = JSON.parse(match[1]);
  const item =
    parsed?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
  if (!item) {
    throw new Error('TikTok post is unavailable or private');
  }

  const images = Array.isArray(item.imagePost?.images)
    ? item.imagePost.images
        .map((img) => img?.imageURL?.urlList?.[0] || '')
        .filter((u) => typeof u === 'string' && u.startsWith('http'))
        .slice(0, 20)
    : [];
  const playUrl = String(
    item.video?.playAddr || item.video?.downloadAddr || '',
  ).trim();
  const coverUrl = String(
    item.video?.originCover || item.video?.cover || '',
  ).trim();
  const musicUrl = String(item.music?.playUrl || '').trim();
  const title = String(item.desc || '').trim().slice(0, 220);
  const authorName = String(
    item.author?.nickname || item.author?.uniqueId || '',
  )
    .trim()
    .slice(0, 60);
  const authorAvatarUrl = String(
    item.author?.avatarMedium || item.author?.avatarThumb || '',
  ).trim();
  const durationSec = Math.max(5, Math.round(Number(item.video?.duration) || 30));

  if (images.length === 0 && !playUrl) {
    throw new Error('TikTok link did not contain playable video/photos');
  }

  return {
    kind: images.length > 0 ? 'photo' : 'video',
    title,
    authorName,
    authorAvatarUrl,
    playUrl,
    coverUrl,
    musicUrl,
    images,
    durationSec,
    referer: 'https://www.tiktok.com/',
  };
}

/**
 * Resolve a TikTok share URL and mirror the video/cover/photos into Cloudflare R2 when configured.
 */
export async function resolveAndImportTikTokMedia(
  rawUrl,
  r2Config = null,
  { fetchImpl = fetch } = {},
) {
  const cleanUrl = extractTikTokUrl(rawUrl);
  if (!cleanUrl) {
    throw new Error('សូមដាក់ Link TikTok ត្រឹមត្រូវ (ឧ. https://vt.tiktok.com/...)');
  }

  let resolved;
  try {
    resolved = await resolveViaTikWm(cleanUrl, fetchImpl);
  } catch (tikwmErr) {
    try {
      resolved = await resolveViaTikTokHtml(cleanUrl, fetchImpl);
    } catch {
      throw tikwmErr;
    }
  }

  return mirrorResolvedTikTokMedia(resolved, r2Config, { fetchImpl });
}

export async function mirrorResolvedTikTokMedia(
  resolved,
  r2Config = null,
  { fetchImpl = fetch } = {},
) {
  const shouldMirrorToR2 = Boolean(r2Config?.enabled && !r2Config?.skipNetworkSync);
  if (!shouldMirrorToR2) {
    return {
      kind: resolved.kind,
      title: resolved.title,
      authorName: resolved.authorName || '',
      authorAvatarUrl: resolved.authorAvatarUrl || '',
      sourceDomain: 'tiktok.com',
      videoUrl: resolved.kind === 'photo' ? resolved.images[0] : resolved.playUrl,
      thumbnailUrl:
        resolved.coverUrl ||
        (resolved.kind === 'photo' ? resolved.images[0] : ''),
      audioUrl: resolved.kind === 'photo' ? resolved.musicUrl || '' : '',
      photoUrls: resolved.images,
      durationSec: resolved.kind === 'photo' ? 15 : resolved.durationSec,
      mirroredToR2: false,
    };
  }

  const extraHeaders = resolved.referer ? { Referer: resolved.referer } : {};

  let mirroredAuthorAvatar = '';
  if (resolved.authorAvatarUrl) {
    try {
      let avRes;
      try {
        avRes = await fetchBinaryWithLimit(
          resolved.authorAvatarUrl,
          MAX_IMAGE_BYTES,
          fetchImpl,
          extraHeaders,
        );
      } catch {
        avRes = await fetchBinaryWithLimit(
          resolved.authorAvatarUrl,
          MAX_IMAGE_BYTES,
          fetchImpl,
        );
      }
      const { buffer: avBuf, contentType: avCt } = avRes;
      const avMime = avCt.startsWith('image/') ? avCt : 'image/jpeg';
      const avExt = avMime.includes('png')
        ? '.png'
        : avMime.includes('webp')
          ? '.webp'
          : '.jpg';
      const avKey = `posters/tt-avatar-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${avExt}`;
      mirroredAuthorAvatar = await putR2BinaryObject(r2Config, avKey, avBuf, avMime);
    } catch {
      // Optional avatar fallback
    }
  }

  if (resolved.kind === 'photo') {
    const mirroredPhotos = [];
    for (const imgUrl of resolved.images) {
      const { buffer, contentType } = await fetchBinaryWithLimit(
        imgUrl,
        MAX_IMAGE_BYTES,
        fetchImpl,
        extraHeaders,
      );
      const mime = contentType.startsWith('image/') ? contentType : 'image/jpeg';
      const ext = mime.includes('png')
        ? '.png'
        : mime.includes('webp')
          ? '.webp'
          : '.jpg';
      const key = `posters/tt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      const r2Url = await putR2BinaryObject(r2Config, key, buffer, mime);
      mirroredPhotos.push(r2Url);
    }

    let mirroredAudioUrl = '';
    if (resolved.musicUrl) {
      try {
        const { buffer: audioBuf, contentType: audioCt } = await fetchBinaryWithLimit(
          resolved.musicUrl,
          MAX_AUDIO_BYTES,
          fetchImpl,
          extraHeaders,
        );
        const audioMime = audioCt.startsWith('audio/') ? audioCt : 'audio/mpeg';
        const audioExt = audioMime.includes('mp4') || audioMime.includes('aac')
          ? '.m4a'
          : audioMime.includes('ogg')
            ? '.ogg'
            : '.mp3';
        const audioKey = `audio/tt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${audioExt}`;
        mirroredAudioUrl = await putR2BinaryObject(
          r2Config,
          audioKey,
          audioBuf,
          audioMime,
        );
      } catch {
        // Keep photo carousel working even if audio track is unavailable
      }
    }

    return {
      kind: 'photo',
      title: resolved.title,
      authorName: resolved.authorName || '',
      authorAvatarUrl: mirroredAuthorAvatar,
      sourceDomain: 'tiktok.com',
      videoUrl: mirroredPhotos[0],
      thumbnailUrl: mirroredPhotos[0],
      audioUrl: mirroredAudioUrl,
      photoUrls: mirroredPhotos,
      durationSec: 15,
      mirroredToR2: true,
    };
  }

  const { buffer: videoBuf, contentType: videoCt } = await fetchBinaryWithLimit(
    resolved.playUrl,
    MAX_VIDEO_BYTES,
    fetchImpl,
    extraHeaders,
  );
  const videoMime = videoCt.startsWith('video/') ? videoCt : 'video/mp4';
  const videoExt = videoMime.includes('webm') ? '.webm' : '.mp4';
  const videoKey = `videos/tt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${videoExt}`;
  const mirroredVideoUrl = await putR2BinaryObject(
    r2Config,
    videoKey,
    videoBuf,
    videoMime,
  );

  let mirroredThumbUrl = '';
  if (resolved.coverUrl) {
    try {
      const { buffer: thumbBuf, contentType: thumbCt } = await fetchBinaryWithLimit(
        resolved.coverUrl,
        MAX_IMAGE_BYTES,
        fetchImpl,
        extraHeaders,
      );
      const thumbMime = thumbCt.startsWith('image/') ? thumbCt : 'image/jpeg';
      const thumbExt = thumbMime.includes('webp') ? '.webp' : '.jpg';
      const thumbKey = `posters/tt-thumb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${thumbExt}`;
      mirroredThumbUrl = await putR2BinaryObject(
        r2Config,
        thumbKey,
        thumbBuf,
        thumbMime,
      );
    } catch {
      // Keep empty thumbnail; client/player still works cleanly
    }
  }

  return {
    kind: 'video',
    title: resolved.title,
    authorName: resolved.authorName || '',
    authorAvatarUrl: mirroredAuthorAvatar,
    sourceDomain: 'tiktok.com',
    videoUrl: mirroredVideoUrl,
    thumbnailUrl: mirroredThumbUrl,
    audioUrl: '',
    photoUrls: [],
    durationSec: resolved.durationSec,
    mirroredToR2: true,
  };
}
