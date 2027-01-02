import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { putR2BinaryObject } from './r2.js';
import { extractTikTokUrl, resolveAndImportTikTokMedia } from './tiktok.js';

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MIN_GALLERY_IMAGE_BYTES = 3 * 1024;

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,km;q=0.8',
};

export function extractFirstHttpUrl(rawInput) {
  const match = String(rawInput || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
      return true;
    }
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(clean.slice(7));
    }
    return false;
  }
  return true;
}

export async function assertPublicUrl(rawUrl, lookupImpl = dns.lookup) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Private/local URLs are not allowed');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private/local IP addresses are not allowed');
    }
    return parsed.toString();
  }
  if (lookupImpl) {
    const records = await lookupImpl(host, { all: true }).catch(() => []);
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error(`Unable to resolve host: ${host}`);
    }
    for (const r of records) {
      if (isPrivateOrReservedIp(r.address)) {
        throw new Error('Resolved IP is private or reserved');
      }
    }
  }
  return parsed.toString();
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function resolveMaybeRelative(raw, baseUrl) {
  const clean = decodeHtmlEntities(raw);
  if (!clean || clean.startsWith('data:') || clean.startsWith('javascript:')) {
    return '';
  }
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return '';
    return resolved.toString();
  } catch {
    return '';
  }
}

export function isVideoMediaUrl(url) {
  const clean = String(url || '').trim().toLowerCase().split('#')[0].split('?')[0];
  return /\.(mp4|webm|mov|m4v|m3u8)$/.test(clean) || clean.includes('/videos/');
}

function isLikelyIconOrTracker(url) {
  const lower = url.toLowerCase();
  const cleanPath = lower.split('?')[0].split('#')[0];
  if (cleanPath.endsWith('.svg') || cleanPath.endsWith('.ico')) return true;
  return (
    /(?:^|[/_-])(favicon|sprite|pixel|spacer|1x1|badge|emoji|icon|avatar|logo|background|bg|banner|spinner|loader|placeholder|watermark)(?:[._/-]|$)/i.test(
      cleanPath,
    ) ||
    cleanPath.includes('/img/logo') ||
    cleanPath.includes('/assets/logo')
  );
}

function normalizeImageDedupKey(url) {
  try {
    const u = new URL(url);
    const cleanedPath = u.pathname
      .replace(/\/thumbs?\//gi, '/')
      .replace(/_thumb(\.[a-z0-9]+)$/i, '$1');
    return `${u.hostname}${cleanedPath}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function extractAttr(tag, attrName) {
  const re = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  );
  const m = tag.match(re);
  return m ? decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function extractBestVideoSrc(blockHtml, pageUrl) {
  const sources = [];
  const openTagMatch = blockHtml.match(/^<video\b[^>]*>/i);
  if (openTagMatch) {
    const openTag = openTagMatch[0];
    const directSrc =
      extractAttr(openTag, 'src') ||
      extractAttr(openTag, 'data-src') ||
      extractAttr(openTag, 'data-video-src');
    if (directSrc) {
      const abs = resolveMaybeRelative(directSrc, pageUrl);
      if (abs) sources.push({ url: abs, type: extractAttr(openTag, 'type').toLowerCase() });
    }
  }
  const srcTags = blockHtml.match(/<source\b[^>]*>/gi) || [];
  for (const st of srcTags) {
    const src = extractAttr(st, 'src') || extractAttr(st, 'data-src');
    const type = extractAttr(st, 'type').toLowerCase();
    if (src && (!type || type.startsWith('video/') || type.includes('mpegurl'))) {
      const abs = resolveMaybeRelative(src, pageUrl);
      if (abs) sources.push({ url: abs, type });
    }
  }
  if (sources.length === 0) return '';
  const mp4 = sources.find((s) => s.type.includes('mp4') || /\.mp4(?:\?|$)/i.test(s.url));
  return (mp4 || sources[0]).url;
}

/**
 * Extract video, thumbnail, ordered mixed media (videos + photos), title, and description from HTML.
 */
export function parseHtmlMedia(html, pageUrl) {
  const metaMap = new Map();
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const key = (
      extractAttr(tag, 'property') ||
      extractAttr(tag, 'name') ||
      extractAttr(tag, 'itemprop')
    ).toLowerCase();
    const content = extractAttr(tag, 'content');
    if (key && content) {
      if (!metaMap.has(key)) metaMap.set(key, []);
      metaMap.get(key).push(content);
    }
  }

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle =
    metaMap.get('og:title')?.[0] ||
    metaMap.get('twitter:title')?.[0] ||
    (titleMatch ? titleMatch[1] : '');
  const title = decodeHtmlEntities(rawTitle)
    .replace(/\s*-\s*Porn Videos.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);

  const rawDesc =
    metaMap.get('og:description')?.[0] ||
    metaMap.get('twitter:description')?.[0] ||
    metaMap.get('description')?.[0] ||
    '';
  const description = decodeHtmlEntities(rawDesc)
    .replace(/\s+/g, ' ')
    .slice(0, 220);

  const videoCandidates = [];
  const pushVideo = (raw) => {
    const abs = resolveMaybeRelative(raw, pageUrl);
    if (abs && !videoCandidates.includes(abs)) videoCandidates.push(abs);
  };

  for (const key of [
    'og:video:secure_url',
    'og:video:url',
    'og:video',
    'twitter:player:stream',
  ]) {
    for (const v of metaMap.get(key) || []) pushVideo(v);
  }

  // JSON-LD VideoObject contentUrl / author
  let ldAuthorName = '';
  const ldMatches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item?.contentUrl) pushVideo(String(item.contentUrl));
        if (!ldAuthorName && item?.author?.name) {
          ldAuthorName = decodeHtmlEntities(String(item.author.name))
            .replace(/\s+/g, ' ')
            .trim();
        }
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  }

  // Extract uploader / author profile name and avatar (supports EroMe #user_name/#user_icon & general pages)
  const userNameMatch = html.match(
    /<a\b[^>]*id=["']user_name["'][^>]*>([\s\S]*?)<\/a>/i,
  );
  const rawUserName = userNameMatch
    ? decodeHtmlEntities(userNameMatch[1].replace(/<[^>]+>/g, ''))
    : '';
  const sharedByMatch = rawDesc.match(/\bshared by\s+([A-Za-z0-9_.-]{2,40})\b/i);
  const authorName = (
    rawUserName ||
    metaMap.get('author')?.[0] ||
    ldAuthorName ||
    sharedByMatch?.[1] ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);

  let authorAvatarUrl = '';
  const userIconBlock = html.match(
    /<a\b[^>]*id=["']user_icon["'][^>]*>([\s\S]*?)<\/a>/i,
  );
  if (userIconBlock) {
    const avImg = userIconBlock[1].match(/<img\b[^>]*>/i);
    if (avImg) {
      const src =
        extractAttr(avImg[0], 'data-src') ||
        extractAttr(avImg[0], 'data-original') ||
        extractAttr(avImg[0], 'src');
      if (src) authorAvatarUrl = resolveMaybeRelative(src, pageUrl);
    }
  }
  if (!authorAvatarUrl) {
    const avTag = html.match(
      /<img\b[^>]*class=["'][^"']*(?:user-avatar|author-avatar|profile-avatar|uploader-avatar)[^"']*["'][^>]*>/i,
    );
    if (avTag) {
      const src =
        extractAttr(avTag[0], 'data-src') ||
        extractAttr(avTag[0], 'data-original') ||
        extractAttr(avTag[0], 'src');
      if (src) authorAvatarUrl = resolveMaybeRelative(src, pageUrl);
    }
  }

  const metaImages = [];
  const pushMetaImage = (raw) => {
    const abs = resolveMaybeRelative(raw, pageUrl);
    if (abs && !isLikelyIconOrTracker(abs) && !metaImages.includes(abs)) {
      metaImages.push(abs);
    }
  };
  for (const key of [
    'og:image:secure_url',
    'og:image:url',
    'og:image',
    'twitter:image:src',
    'twitter:image',
  ]) {
    for (const img of metaMap.get(key) || []) pushMetaImage(img);
  }

  // Walk <video> blocks and <img> elements in document order to preserve album sequence
  const orderedBodyMedia = [];
  const seenBodyUrls = new Set();
  const bodyImages = [];
  const videoPosters = [];

  const mediaElementRegex =
    /<video\b[^>]*>[\s\S]*?<\/video>|<video\b[^>]*>|<img\b[^>]*>/gi;
  const mediaMatches = html.match(mediaElementRegex) || [];

  for (const block of mediaMatches) {
    if (orderedBodyMedia.length >= 40) break;
    if (/^<video\b/i.test(block)) {
      const vUrl = extractBestVideoSrc(block, pageUrl);
      const posterRaw = extractAttr(block, 'poster');
      const posterUrl = posterRaw ? resolveMaybeRelative(posterRaw, pageUrl) : '';
      if (posterUrl && !isLikelyIconOrTracker(posterUrl) && !videoPosters.includes(posterUrl)) {
        videoPosters.push(posterUrl);
      }
      if (vUrl) {
        pushVideo(vUrl);
        if (!seenBodyUrls.has(vUrl)) {
          seenBodyUrls.add(vUrl);
          orderedBodyMedia.push({
            type: 'video',
            url: vUrl,
            poster: posterUrl || undefined,
          });
        }
      }
      continue;
    }

    // <img> element
    const cls = extractAttr(block, 'class').toLowerCase();
    if (/\bimg-back\b/.test(cls)) continue;
    const widthAttr = Number(extractAttr(block, 'width') || 0);
    const heightAttr = Number(extractAttr(block, 'height') || 0);
    if ((widthAttr > 0 && widthAttr < 120) || (heightAttr > 0 && heightAttr < 120)) {
      continue;
    }
    const src =
      extractAttr(block, 'data-src') ||
      extractAttr(block, 'data-original') ||
      extractAttr(block, 'data-lazy') ||
      extractAttr(block, 'src');
    if (!src) continue;
    const abs = resolveMaybeRelative(src, pageUrl);
    if (!abs || isLikelyIconOrTracker(abs) || isVideoMediaUrl(abs)) continue;
    if (authorAvatarUrl && abs === authorAvatarUrl) continue;
    if (seenBodyUrls.has(abs)) continue;
    seenBodyUrls.add(abs);
    const isAlbumStyled =
      /\b(img-front|gallery|slide|carousel|photo|album)\b/.test(cls) ||
      widthAttr >= 280 ||
      heightAttr >= 280;
    bodyImages.push(abs);
    orderedBodyMedia.push({
      type: 'photo',
      url: abs,
      isAlbumStyled,
    });
  }

  // Fallback scan for standalone <source src=...> or embedded script .mp4/.m3u8 URLs
  if (videoCandidates.length === 0) {
    const sourceTags = html.match(/<source\b[^>]*>/gi) || [];
    for (const tag of sourceTags) {
      const src = extractAttr(tag, 'src') || extractAttr(tag, 'data-src');
      const type = extractAttr(tag, 'type').toLowerCase();
      if (src && (!type || type.startsWith('video/') || type.includes('mpegurl'))) {
        pushVideo(src);
      }
    }
    const directMediaUrls =
      html.match(/https?:\/\/[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?/gi) || [];
    for (const u of directMediaUrls.slice(0, 6)) {
      pushVideo(u);
    }
  }

  // Build deduplicated imageCandidates preferring full-res body images over /thumbs/ og:image
  const bodyDedupKeys = new Set(bodyImages.map(normalizeImageDedupKey));
  const filteredMetaImages = metaImages.filter(
    (m) => !bodyDedupKeys.has(normalizeImageDedupKey(m)),
  );
  const imageCandidates =
    bodyImages.length > 0
      ? [...bodyImages]
      : [...videoPosters, ...filteredMetaImages];

  const thumbnailUrl =
    videoPosters[0] || bodyImages[0] || filteredMetaImages[0] || metaImages[0] || '';

  return {
    title,
    description,
    authorName,
    authorAvatarUrl,
    videoCandidates,
    imageCandidates,
    orderedBodyMedia,
    videoPosters,
    metaImages,
    thumbnailUrl,
  };
}

async function fetchBinaryLimited(url, maxBytes, fetchImpl, referer = '') {
  const headers = { ...DEFAULT_HEADERS };
  if (referer) headers.Referer = referer;
  const res = await fetchImpl(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching media`);
  }
  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`File exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)}MB limit`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
    throw new Error('Invalid media file size');
  }
  const ct = String(res.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return { buffer: buf, contentType: ct, finalUrl: res.url || url };
}

/**
 * Resolve any TikTok or public website URL and mirror discovered video/photos to R2.
 */
export async function resolveAndImportWebMedia(
  rawUrl,
  r2Config = null,
  { fetchImpl = fetch, lookupImpl = dns.lookup } = {},
) {
  const tiktokUrl = extractTikTokUrl(rawUrl);
  if (tiktokUrl) {
    return resolveAndImportTikTokMedia(tiktokUrl, r2Config, { fetchImpl });
  }

  const cleanUrl = extractFirstHttpUrl(rawUrl);
  if (!cleanUrl) {
    throw new Error('សូមដាក់ Link វេបសាយត្រឹមត្រូវ (https://...)');
  }
  await assertPublicUrl(cleanUrl, lookupImpl);

  const shouldMirror = Boolean(r2Config?.enabled && !r2Config?.skipNetworkSync);
  const lowerUrl = cleanUrl.toLowerCase().split('?')[0];

  if (lowerUrl.endsWith('.m3u8')) {
    return {
      kind: 'video',
      title: '',
      description: '',
      authorName: new URL(cleanUrl).hostname.replace(/^www\./, ''),
      authorAvatarUrl: '',
      sourceDomain: new URL(cleanUrl).hostname.replace(/^www\./, '').toLowerCase(),
      videoUrl: cleanUrl,
      thumbnailUrl: '',
      audioUrl: '',
      photoUrls: [],
      durationSec: 60,
      mirroredToR2: false,
    };
  }

  const initialRes = await fetchImpl(cleanUrl, {
    headers: DEFAULT_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });
  if (!initialRes.ok) {
    throw new Error(`មិនអាចបើក Link នេះបានទេ (HTTP ${initialRes.status})`);
  }

  const ct = String(initialRes.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const finalPageUrl = initialRes.url || cleanUrl;
  const hostAuthor = new URL(finalPageUrl).hostname.replace(/^www\./, '');

  // Direct video URL
  if (ct.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(lowerUrl)) {
    const buf = Buffer.from(await initialRes.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_VIDEO_BYTES) {
      throw new Error('វីដេអូធំពេក ឬមិនមានទិន្នន័យ');
    }
    const mime = ct.startsWith('video/') ? ct : 'video/mp4';
    const ext = mime.includes('webm') ? '.webm' : '.mp4';
    const videoUrl = shouldMirror
      ? await putR2BinaryObject(
          r2Config,
          `videos/web-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`,
          buf,
          mime,
        )
      : finalPageUrl;
    return {
      kind: 'video',
      title: '',
      description: '',
      authorName: hostAuthor,
      authorAvatarUrl: '',
      sourceDomain: hostAuthor.toLowerCase(),
      videoUrl,
      thumbnailUrl: '',
      audioUrl: '',
      photoUrls: [],
      durationSec: 60,
      mirroredToR2: shouldMirror,
    };
  }

  // Direct image URL
  if (ct.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(lowerUrl)) {
    const buf = Buffer.from(await initialRes.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) {
      throw new Error('រូបភាពធំពេក ឬមិនមានទិន្នន័យ');
    }
    const mime = ct.startsWith('image/') ? ct : 'image/jpeg';
    const ext = mime.includes('png') ? '.png' : mime.includes('webp') ? '.webp' : '.jpg';
    const photoUrl = shouldMirror
      ? await putR2BinaryObject(
          r2Config,
          `posters/web-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`,
          buf,
          mime,
        )
      : finalPageUrl;
    return {
      kind: 'photo',
      title: '',
      description: '',
      authorName: hostAuthor,
      authorAvatarUrl: '',
      sourceDomain: hostAuthor.toLowerCase(),
      videoUrl: photoUrl,
      thumbnailUrl: photoUrl,
      audioUrl: '',
      photoUrls: [photoUrl],
      durationSec: 15,
      mirroredToR2: shouldMirror,
    };
  }

  // HTML page extraction
  const rawBuf = Buffer.from(await initialRes.arrayBuffer());
  const html = rawBuf.subarray(0, MAX_HTML_BYTES).toString('utf8');
  const parsed = parseHtmlMedia(html, finalPageUrl);

  async function mirrorImageUrl(imgUrl, prefix = 'posters/web', filterTiny = true) {
    await assertPublicUrl(imgUrl, lookupImpl);
    if (!shouldMirror) return imgUrl;
    const imgData = await fetchBinaryLimited(
      imgUrl,
      MAX_IMAGE_BYTES,
      fetchImpl,
      finalPageUrl,
    );
    if (!imgData.contentType.startsWith('image/')) {
      throw new Error('Not an image');
    }
    if (filterTiny && imgData.buffer.byteLength < MIN_GALLERY_IMAGE_BYTES) {
      throw new Error('Tiny image skipped');
    }
    const ext = imgData.contentType.includes('png')
      ? '.png'
      : imgData.contentType.includes('webp')
        ? '.webp'
        : '.jpg';
    return putR2BinaryObject(
      r2Config,
      `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`,
      imgData.buffer,
      imgData.contentType,
    );
  }

  async function mirrorVideoUrl(vidUrl) {
    await assertPublicUrl(vidUrl, lookupImpl);
    if (vidUrl.toLowerCase().split('?')[0].endsWith('.m3u8') || !shouldMirror) {
      return vidUrl;
    }
    const vData = await fetchBinaryLimited(
      vidUrl,
      MAX_VIDEO_BYTES,
      fetchImpl,
      finalPageUrl,
    );
    const vMime = vData.contentType.startsWith('video/')
      ? vData.contentType
      : 'video/mp4';
    const vExt = vMime.includes('webm') ? '.webm' : '.mp4';
    return putR2BinaryObject(
      r2Config,
      `videos/web-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${vExt}`,
      vData.buffer,
      vMime,
    );
  }

  const resolvedAuthorName = parsed.authorName || hostAuthor;
  let finalAuthorAvatarUrl = '';
  if (parsed.authorAvatarUrl) {
    finalAuthorAvatarUrl = await mirrorImageUrl(
      parsed.authorAvatarUrl,
      'posters/web-avatar',
      false,
    ).catch(() => '');
  }

  // Check if the HTML page is an album with multiple videos and/or mixed videos + photos
  const bodyVideos = parsed.orderedBodyMedia.filter((m) => m.type === 'video');
  const bodyAlbumPhotos = parsed.orderedBodyMedia.filter(
    (m) => m.type === 'photo' && (m.isAlbumStyled || bodyVideos.length > 1),
  );
  const isMixedOrMultiVideoAlbum =
    bodyVideos.length >= 2 || (bodyVideos.length >= 1 && bodyAlbumPhotos.length >= 1);

  if (isMixedOrMultiVideoAlbum) {
    const albumItems = parsed.orderedBodyMedia.filter(
      (m) => m.type === 'video' || m.isAlbumStyled || bodyVideos.length > 1,
    );
    const mixedSlides = [];
    let firstVideo = '';
    let firstThumb = '';

    for (const item of albumItems.slice(0, 24)) {
      if (mixedSlides.length >= 20) break;
      try {
        if (item.type === 'video') {
          const finalVid = await mirrorVideoUrl(item.url);
          mixedSlides.push(finalVid);
          if (!firstVideo) firstVideo = finalVid;
          if (!firstThumb && item.poster) {
            firstThumb = await mirrorImageUrl(item.poster, 'posters/web-thumb', false).catch(
              () => item.poster || '',
            );
          }
        } else {
          const finalImg = await mirrorImageUrl(item.url, 'posters/web', true);
          mixedSlides.push(finalImg);
          if (!firstThumb) firstThumb = finalImg;
        }
      } catch {
        // Skip broken slide in mixed album
      }
    }

    if (mixedSlides.length >= 2 && firstVideo) {
      if (!firstThumb && parsed.thumbnailUrl) {
        firstThumb = await mirrorImageUrl(
          parsed.thumbnailUrl,
          'posters/web-thumb',
          false,
        ).catch(() => parsed.thumbnailUrl || '');
      }
      return {
        kind: 'mixed',
        title: parsed.title,
        description: parsed.description,
        authorName: resolvedAuthorName,
        authorAvatarUrl: finalAuthorAvatarUrl,
        sourceDomain: hostAuthor.toLowerCase(),
        videoUrl: firstVideo,
        thumbnailUrl: firstThumb,
        audioUrl: '',
        photoUrls: mixedSlides,
        durationSec: 60,
        mirroredToR2: shouldMirror,
      };
    }
  }

  // Try single video candidates
  for (const vidCandidate of parsed.videoCandidates) {
    try {
      const finalVideoUrl = await mirrorVideoUrl(vidCandidate);
      let finalThumbUrl = parsed.thumbnailUrl;
      if (shouldMirror && finalThumbUrl) {
        finalThumbUrl = await mirrorImageUrl(
          finalThumbUrl,
          'posters/web-thumb',
          false,
        ).catch(() => '');
      }
      return {
        kind: 'video',
        title: parsed.title,
        description: parsed.description,
        authorName: resolvedAuthorName,
        authorAvatarUrl: finalAuthorAvatarUrl,
        sourceDomain: hostAuthor.toLowerCase(),
        videoUrl: finalVideoUrl,
        thumbnailUrl: finalThumbUrl,
        audioUrl: '',
        photoUrls: [],
        durationSec: 60,
        mirroredToR2: shouldMirror && !finalVideoUrl.toLowerCase().split('?')[0].endsWith('.m3u8'),
      };
    } catch {
      // Try next video candidate
    }
  }

  // Fall back to extracted photo gallery (up to 20 slides)
  const collectedPhotos = [];
  const filterTiny = parsed.imageCandidates.length > 1;
  for (const imgUrl of parsed.imageCandidates.slice(0, 28)) {
    if (collectedPhotos.length >= 20) break;
    try {
      const uploaded = await mirrorImageUrl(imgUrl, 'posters/web', filterTiny);
      collectedPhotos.push(uploaded);
    } catch {
      // Skip inaccessible or tiny icon image
    }
  }

  if (collectedPhotos.length === 0) {
    throw new Error(
      'រកមិនឃើញវីដេអូ ឬរូបភាពនៅលើ Link វេបសាយនេះទេ (វេបសាយអាចបិទការទាញយក ឬប្រើ JavaScript/Login)។',
    );
  }

  return {
    kind: 'photo',
    title: parsed.title,
    description: parsed.description,
    authorName: resolvedAuthorName,
    authorAvatarUrl: finalAuthorAvatarUrl,
    sourceDomain: hostAuthor.toLowerCase(),
    videoUrl: collectedPhotos[0],
    thumbnailUrl: collectedPhotos[0],
    audioUrl: '',
    photoUrls: collectedPhotos,
    durationSec: 15,
    mirroredToR2: shouldMirror,
  };
}
