import { getAdminPublicProfile, parsePhotoUrls } from './db.js';
import { resolveMiniAppLinkBase } from './routes/auth.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getRequestOrigin(req, config) {
  const configured = String(config?.webAppUrl || '').trim();
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .toString()
    .split(',')[0]
    .trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || 'localhost')
    .toString()
    .split(',')[0]
    .trim();
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function isPreviewRasterImage(url) {
  const raw = String(url || '').trim();
  if (!raw) return false;
  const clean = raw.toLowerCase().split('#')[0].split('?')[0];
  if (clean.endsWith('.svg')) return false;
  if (/\.(mp4|webm|mov|m4v|m3u8|mp3|aac|ogg|wav)$/i.test(clean)) return false;
  if (clean.includes('/videos/')) return false;
  // Avoid hotlink/expiry-gated TikTok CDN links in Open Graph; prefer mirrored R2 or local assets
  if (clean.includes('tiktokcdn')) return false;
  return (
    raw.startsWith('https://') ||
    raw.startsWith('http://') ||
    raw.startsWith('/posters/')
  );
}

function toAbsoluteUrl(rawUrl, origin) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://')) return s;
  if (s.startsWith('/')) return `${origin}${s}`;
  return '';
}

function pickBestEpisodePreviewImage(ep, drama, adminProfile, origin, preferSiteShareImage = false) {
  const photoUrls = parsePhotoUrls(ep?.photo_urls);
  const candidates = [
    ...(preferSiteShareImage ? [adminProfile?.share_image_url] : []),
    ep?.thumbnail_url,
    ...photoUrls,
    ep?.author_photo_url,
    drama?.poster_url,
    adminProfile?.share_image_url,
    adminProfile?.photo_url,
    '/posters/admin-avatar.jpg',
  ];
  for (const c of candidates) {
    if (isPreviewRasterImage(c)) {
      const abs = toAbsoluteUrl(c, origin);
      if (abs) return abs;
    }
  }
  return `${origin}/posters/admin-avatar.jpg`;
}

export function resolveShareMeta(
  req,
  db,
  config,
  { dramaId = null, episodeNumber = null, sharePath = null } = {},
) {
  const origin = getRequestOrigin(req, config);
  const adminProfile = getAdminPublicProfile(db, config);
  const siteName = adminProfile?.name
    ? `LinFafa VIP8 — ${adminProfile.name}`
    : 'LinFafa VIP8';

  const validDramaId =
    dramaId && Number.isInteger(Number(dramaId)) && Number(dramaId) > 0
      ? Number(dramaId)
      : null;
  const validEpNum =
    episodeNumber &&
    Number.isInteger(Number(episodeNumber)) &&
    Number(episodeNumber) > 0
      ? Number(episodeNumber)
      : null;

  let drama = null;
  let episode = null;

  if (validDramaId) {
    drama = db.prepare('SELECT * FROM dramas WHERE id = ?').get(validDramaId);
    if (drama) {
      if (validEpNum) {
        episode = db
          .prepare(
            'SELECT * FROM episodes WHERE drama_id = ? AND episode_number = ?',
          )
          .get(drama.id, validEpNum);
      }
      if (!episode) {
        episode = db
          .prepare(
            'SELECT * FROM episodes WHERE drama_id = ? ORDER BY episode_number ASC LIMIT 1',
          )
          .get(drama.id);
      }
    }
  } else {
    episode = db
      .prepare('SELECT * FROM episodes ORDER BY is_pinned DESC, id DESC LIMIT 1')
      .get();
    if (episode) {
      drama = db
        .prepare('SELECT * FROM dramas WHERE id = ?')
        .get(episode.drama_id);
    }
  }

  const hasSiteShareTitle = !validDramaId && Boolean(adminProfile?.share_title);
  const hasSiteShareDesc = !validDramaId && Boolean(adminProfile?.share_description);

  const rawTitle = hasSiteShareTitle
    ? adminProfile.share_title
    : episode
      ? (episode.title_km || episode.title_en || '').trim() ||
        (drama ? (drama.title_km || drama.title_en || '').trim() : '')
      : drama
        ? (drama.title_km || drama.title_en || '').trim()
        : '';
  const title = rawTitle || `${siteName} — ឈុតវីដេអូ និងរូបភាពពិសេសៗ`;

  const rawDesc = hasSiteShareDesc
    ? adminProfile.share_description
    : episode
      ? (episode.caption_km || episode.caption_en || '').trim() ||
        (drama ? (drama.synopsis_km || drama.synopsis_en || '').trim() : '')
      : '';
  const description =
    rawDesc ||
    (adminProfile?.bio ? `${adminProfile.bio} • ចុចមើលឈុតពិសេសៗឥឡូវនេះ!` : '') ||
    'ចុចមើលឈុតវីដេអូ និងរូបភាពពិសេសៗប្រចាំថ្ងៃលើ Telegram!';

  const image = pickBestEpisodePreviewImage(
    episode,
    drama,
    adminProfile,
    origin,
    !validDramaId,
  );
  const canonicalUrl = sharePath
    ? `${origin}${sharePath}`
    : `${origin}${req.originalUrl || '/'}`;

  const miniBase = resolveMiniAppLinkBase(config).replace(/\/+$/, '');
  const resolvedDramaId = drama?.id || validDramaId || 0;
  const resolvedEpNum = episode?.episode_number || validEpNum || 1;
  const telegramUrl =
    resolvedDramaId > 0
      ? `${miniBase}?startapp=d${resolvedDramaId}_e${resolvedEpNum}`
      : miniBase;
  const webWatchUrl =
    resolvedDramaId > 0
      ? `${origin}/?drama=${resolvedDramaId}&ep=${resolvedEpNum}`
      : `${origin}/`;

  return {
    origin,
    siteName,
    title: title.slice(0, 180),
    description: description.slice(0, 300),
    image,
    canonicalUrl,
    telegramUrl,
    webWatchUrl,
  };
}

export function buildOgMetaBlock(meta) {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeImg = escapeHtml(meta.image);
  const safeUrl = escapeHtml(meta.canonicalUrl);
  const safeSite = escapeHtml(meta.siteName);

  return [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${safeSite}" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:image" content="${safeImg}" />`,
    `<meta property="og:image:secure_url" content="${safeImg}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${safeTitle}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImg}" />`,
  ].join('\n    ');
}

export function injectOgTagsIntoHtml(html, meta) {
  const cleaned = String(html || '')
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>\s*/gi, '');
  const withTitle = cleaned.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(meta.title)}</title>`,
  );
  const metaBlock = buildOgMetaBlock(meta);
  if (withTitle.includes('</head>')) {
    return withTitle.replace('</head>', `    ${metaBlock}\n  </head>`);
  }
  return `${metaBlock}\n${withTitle}`;
}

export function renderShareLandingHtml(meta) {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeImg = escapeHtml(meta.image);
  const safeSite = escapeHtml(meta.siteName);
  const safeTgUrl = escapeHtml(meta.telegramUrl);
  const safeWebUrl = escapeHtml(meta.webWatchUrl);

  return `<!doctype html>
<html lang="km">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    ${buildOgMetaBlock(meta)}
    <style>
      body{margin:0;min-height:100vh;background:#0a0a0d;color:#fff;font-family:'Noto Sans Khmer',system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px}
      .card{width:100%;max-width:400px;background:#141418;border:1px solid rgba(255,255,255,.12);border-radius:24px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6)}
      .thumb{width:100%;aspect-ratio:16/10;object-fit:cover;display:block;background:#000}
      .body{padding:18px}
      .site{font-size:12px;font-weight:700;color:#2AABEE;margin-bottom:6px}
      h1{font-size:17px;line-height:1.4;margin:0 0 8px;font-weight:800}
      p{font-size:13px;line-height:1.5;color:rgba(255,255,255,.72);margin:0 0 16px}
      .btn{display:block;text-align:center;text-decoration:none;border-radius:14px;padding:13px 16px;font-size:14px;font-weight:800;margin-bottom:10px}
      .btn-tg{background:linear-gradient(90deg,#2AABEE,#1D8CC2);color:#fff}
      .btn-web{background:rgba(255,255,255,.1);color:#fff}
    </style>
  </head>
  <body>
    <div class="card">
      <img class="thumb" src="${safeImg}" alt="${safeTitle}" />
      <div class="body">
        <div class="site">${safeSite}</div>
        <h1>${safeTitle}</h1>
        <p>${safeDesc}</p>
        <a class="btn btn-tg" href="${safeTgUrl}">▶️ បើកមើលក្នុង Telegram</a>
        <a class="btn btn-web" href="${safeWebUrl}">🎬 មើលនៅទីនេះផ្ទាល់</a>
      </div>
    </div>
  </body>
</html>`;
}
