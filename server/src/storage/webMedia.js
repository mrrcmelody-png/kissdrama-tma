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

function isLikelyIconOrTracker(url) {
  const lower = url.toLowerCase();
  return (
    lower.endsWith('.svg') ||
    lower.endsWith('.ico') ||
    /\b(favicon|sprite|pixel|spacer|1x1|badge|emoji|icon[-_/]|avatar[-_/])\b/.test(lower)
  );
}

function extractAttr(tag, attrName) {
  const re = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  );
  const m = tag.match(re);
  return m ? decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/**
 * Extract video, thumbnail, photo gallery, title, and description from HTML.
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
  const title = decodeHtmlEntities(rawTitle).replace(/\s+/g, ' ').slice(0, 140);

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

  // JSON-LD VideoObject contentUrl / embedUrl
  const ldMatches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item?.contentUrl) pushVideo(String(item.contentUrl));
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  }

  // HTML5 <video src=...> and <source src=...>
  const videoTagMatches = html.match(/<(?:video|source)\b[^>]*>/gi) || [];
  let videoPoster = '';
  for (const tag of videoTagMatches) {
    const src =
      extractAttr(tag, 'src') ||
      extractAttr(tag, 'data-src') ||
      extractAttr(tag, 'data-video-src');
    const type = extractAttr(tag, 'type').toLowerCase();
    if (src && (!type || type.startsWith('video/') || type.includes('mpegurl'))) {
      pushVideo(src);
    }
    const poster = extractAttr(tag, 'poster');
    if (poster && !videoPoster) {
      videoPoster = resolveMaybeRelative(poster, pageUrl);
    }
  }

  // Fallback scan for direct .mp4 / .m3u8 URLs embedded in page scripts
  const directMediaUrls =
    html.match(/https?:\/\/[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?/gi) || [];
  for (const u of directMediaUrls.slice(0, 6)) {
    pushVideo(u);
  }

  const imageCandidates = [];
  const pushImage = (raw) => {
    const abs = resolveMaybeRelative(raw, pageUrl);
    if (abs && !isLikelyIconOrTracker(abs) && !imageCandidates.includes(abs)) {
      imageCandidates.push(abs);
    }
  };

  if (videoPoster) pushImage(videoPoster);
  for (const key of [
    'og:image:secure_url',
    'og:image:url',
    'og:image',
    'twitter:image:src',
    'twitter:image',
  ]) {
    for (const img of metaMap.get(key) || []) pushImage(img);
  }

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags) {
    if (imageCandidates.length >= 20) break;
    const widthAttr = Number(extractAttr(tag, 'width') || 0);
    const heightAttr = Number(extractAttr(tag, 'height') || 0);
    if ((widthAttr > 0 && widthAttr < 120) || (heightAttr > 0 && heightAttr < 120)) {
      continue;
    }
    const src =
      extractAttr(tag, 'data-src') ||
      extractAttr(tag, 'data-original') ||
      extractAttr(tag, 'src');
    if (src) pushImage(src);
  }

  return {
    title,
    description,
    videoCandidates,
    imageCandidates,
    thumbnailUrl: imageCandidates[0] || '',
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

  // Try video candidates first
  for (const vidCandidate of parsed.videoCandidates) {
    try {
      await assertPublicUrl(vidCandidate, lookupImpl);
      if (vidCandidate.toLowerCase().split('?')[0].endsWith('.m3u8')) {
        let thumbUrl = parsed.thumbnailUrl;
        if (shouldMirror && thumbUrl) {
          try {
            await assertPublicUrl(thumbUrl, lookupImpl);
            const tData = await fetchBinaryLimited(
              thumbUrl,
              MAX_IMAGE_BYTES,
              fetchImpl,
              finalPageUrl,
            );
            const tMime = tData.contentType.startsWith('image/')
              ? tData.contentType
              : 'image/jpeg';
            const tExt = tMime.includes('png') ? '.png' : tMime.includes('webp') ? '.webp' : '.jpg';
            thumbUrl = await putR2BinaryObject(
              r2Config,
              `posters/web-thumb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${tExt}`,
              tData.buffer,
              tMime,
            );
          } catch {
            // keep original URL fallback
          }
        }
        return {
          kind: 'video',
          title: parsed.title,
          description: parsed.description,
          authorName: hostAuthor,
          videoUrl: vidCandidate,
          thumbnailUrl: thumbUrl,
          audioUrl: '',
          photoUrls: [],
          durationSec: 60,
          mirroredToR2: false,
        };
      }

      let finalVideoUrl = vidCandidate;
      let finalThumbUrl = parsed.thumbnailUrl;
      if (shouldMirror) {
        const vData = await fetchBinaryLimited(
          vidCandidate,
          MAX_VIDEO_BYTES,
          fetchImpl,
          finalPageUrl,
        );
        const vMime = vData.contentType.startsWith('video/')
          ? vData.contentType
          : 'video/mp4';
        const vExt = vMime.includes('webm') ? '.webm' : '.mp4';
        finalVideoUrl = await putR2BinaryObject(
          r2Config,
          `videos/web-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${vExt}`,
          vData.buffer,
          vMime,
        );
        if (finalThumbUrl) {
          try {
            await assertPublicUrl(finalThumbUrl, lookupImpl);
            const tData = await fetchBinaryLimited(
              finalThumbUrl,
              MAX_IMAGE_BYTES,
              fetchImpl,
              finalPageUrl,
            );
            const tMime = tData.contentType.startsWith('image/')
              ? tData.contentType
              : 'image/jpeg';
            const tExt = tMime.includes('png') ? '.png' : tMime.includes('webp') ? '.webp' : '.jpg';
            finalThumbUrl = await putR2BinaryObject(
              r2Config,
              `posters/web-thumb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${tExt}`,
              tData.buffer,
              tMime,
            );
          } catch {
            finalThumbUrl = '';
          }
        }
      }

      return {
        kind: 'video',
        title: parsed.title,
        description: parsed.description,
        authorName: hostAuthor,
        videoUrl: finalVideoUrl,
        thumbnailUrl: finalThumbUrl,
        audioUrl: '',
        photoUrls: [],
        durationSec: 60,
        mirroredToR2: shouldMirror,
      };
    } catch {
      // Try next video candidate
    }
  }

  // Fall back to extracted photos
  const collectedPhotos = [];
  for (const imgUrl of parsed.imageCandidates.slice(0, 18)) {
    if (collectedPhotos.length >= 12) break;
    try {
      await assertPublicUrl(imgUrl, lookupImpl);
      if (!shouldMirror) {
        collectedPhotos.push(imgUrl);
        continue;
      }
      const imgData = await fetchBinaryLimited(
        imgUrl,
        MAX_IMAGE_BYTES,
        fetchImpl,
        finalPageUrl,
      );
      if (!imgData.contentType.startsWith('image/')) continue;
      // Skip tiny icon/button images when pulling from general HTML pages
      if (imgData.buffer.byteLength < MIN_GALLERY_IMAGE_BYTES && parsed.imageCandidates.length > 1) {
        continue;
      }
      const ext = imgData.contentType.includes('png')
        ? '.png'
        : imgData.contentType.includes('webp')
          ? '.webp'
          : '.jpg';
      const uploaded = await putR2BinaryObject(
        r2Config,
        `posters/web-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`,
        imgData.buffer,
        imgData.contentType,
      );
      collectedPhotos.push(uploaded);
    } catch {
      // Skip inaccessible image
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
    authorName: hostAuthor,
    videoUrl: collectedPhotos[0],
    thumbnailUrl: collectedPhotos[0],
    audioUrl: '',
    photoUrls: collectedPhotos,
    durationSec: 15,
    mirroredToR2: shouldMirror,
  };
}
