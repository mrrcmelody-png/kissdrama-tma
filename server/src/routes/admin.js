import crypto from 'node:crypto';
import express from 'express';
import {
  getAdminPublicProfile,
  parsePhotoUrls,
  saveAdminPublicProfile,
} from '../db.js';
import { broadcastNewRelease } from '../bot/telegramBot.js';
import { syncCatalogToR2 } from '../storage/catalogSync.js';
import {
  createR2PresignedPutUrl,
  deleteR2ObjectByUrl,
  sanitizeUploadParams,
} from '../storage/r2.js';
import {
  mirrorResolvedTikTokMedia,
  parseTikTokCollectionTarget,
  resolveAndImportTikTokMedia,
  resolveTikTokCollection,
} from '../storage/tiktok.js';
import {
  isVideoMediaUrl,
  resolveAndImportWebMedia,
} from '../storage/webMedia.js';

function isSafeMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/posters/')
  );
}

function isSafeProfilePhotoUrl(url) {
  if (isSafeMediaUrl(url)) return true;
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.length <= 200_000 &&
    /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
  );
}

function makeSlug(title) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'drama'}-${suffix}`;
}

function constantTimeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createAdminRouter(db, config, store = null) {
  const router = express.Router();

  function triggerR2Sync() {
    if (!config.r2?.enabled || config.r2?.skipNetworkSync) return;
    syncCatalogToR2(db, config.r2, config.authSecret).catch((err) => {
      console.error('[r2-sync] snapshot upload failed:', err.message);
    });
  }

  function cleanupR2Urls(urls) {
    if (!config.r2?.enabled || config.r2?.skipNetworkSync) return;
    for (const url of urls) {
      deleteR2ObjectByUrl(config.r2, url).catch((err) => {
        console.error('[r2-delete] object cleanup failed:', err.message);
      });
    }
  }

  function isAuthorized(req) {
    const providedKey = (req.headers['x-admin-key'] || '').toString().trim();
    if (config.adminKey && constantTimeMatch(providedKey, config.adminKey)) {
      return true;
    }
    if (
      req.user &&
      Array.isArray(config.adminTelegramIds) &&
      config.adminTelegramIds.includes(String(req.user.telegram_id))
    ) {
      return true;
    }
    // In local dev preview without an explicit ADMIN_KEY, allow authenticated dev user
    if (config.allowDevAuth && !config.isProd && !config.adminKey && req.user?.is_dev) {
      return true;
    }
    return false;
  }

  function requireAdmin(req, res, next) {
    if (!isAuthorized(req)) {
      return res.status(403).json({ error: 'Admin access denied' });
    }
    return next();
  }

  function triggerBroadcast(drama, episode = null) {
    if (!config.botToken || !config.webAppUrl?.startsWith('https://')) {
      return 0;
    }
    const count = db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM users WHERE can_notify = 1 AND is_dev = 0',
      )
      .get().cnt;
    if (count > 0 && !config.r2?.skipNetworkSync) {
      broadcastNewRelease({
        db,
        botToken: config.botToken,
        webAppUrl: config.webAppUrl,
        drama,
        episode,
        store,
      }).catch((err) => {
        console.error('[broadcast] error:', err.message);
      });
    }
    return count;
  }

  router.get('/status', (req, res) => {
    const canManage = isAuthorized(req);
    const notifiableUsers = canManage
      ? db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM users WHERE can_notify = 1 AND is_dev = 0',
          )
          .get().cnt
      : 0;
    res.json({
      canManage,
      requiresKey: Boolean(config.adminKey) || config.isProd,
      r2Configured: Boolean(config.r2?.enabled),
      notifiableUsers,
      adminProfile: canManage ? getAdminPublicProfile(db, config) : undefined,
    });
  });

  router.put('/profile', requireAdmin, (req, res) => {
    const body = req.body || {};
    if (body.photo_url && !isSafeProfilePhotoUrl(String(body.photo_url))) {
      return res.status(400).json({ error: 'Valid photo_url required' });
    }
    if (body.cover_url && !isSafeProfilePhotoUrl(String(body.cover_url))) {
      return res.status(400).json({ error: 'Valid cover_url required' });
    }
    if (body.share_image_url && !isSafeProfilePhotoUrl(String(body.share_image_url))) {
      return res.status(400).json({ error: 'Valid share_image_url required' });
    }
    if (
      body.chat_url &&
      String(body.chat_url).includes('://') &&
      !isSafeMediaUrl(String(body.chat_url))
    ) {
      return res.status(400).json({ error: 'Valid http(s) chat_url required' });
    }
    saveAdminPublicProfile(db, body);
    store?.markStateDirty();
    triggerR2Sync();
    return res.json({
      ok: true,
      adminProfile: getAdminPublicProfile(db, config),
    });
  });

  /**
   * POST /api/admin/upload-url
   * Body: { filename, contentType, folder: 'videos' | 'posters' }
   * Returns presigned Cloudflare R2 PUT URL for direct browser upload.
   */
  router.post('/upload-url', requireAdmin, (req, res) => {
    if (!config.r2?.enabled) {
      return res.status(503).json({
        error:
          'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_URL.',
      });
    }

    const sanitized = sanitizeUploadParams(req.body || {});
    if (!sanitized.ok) {
      return res.status(400).json({ error: sanitized.error });
    }

    const signed = createR2PresignedPutUrl({
      accountId: config.r2.accountId,
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
      bucket: config.r2.bucket,
      publicUrl: config.r2.publicUrl,
      key: sanitized.key,
    });

    return res.json({
      ...signed,
      contentType: sanitized.contentType,
    });
  });

  router.post('/import-tiktok', requireAdmin, async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'TikTok URL is required' });
    }
    try {
      const result = await resolveAndImportTikTokMedia(rawUrl, config.r2);
      return res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import TikTok link';
      const isValidation = msg.includes('Link TikTok');
      return res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  router.post('/import-url', requireAdmin, async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Website URL is required' });
    }
    try {
      const result = await resolveAndImportWebMedia(rawUrl, config.r2);
      return res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import URL media';
      const isValidation =
        msg.includes('Link') || msg.includes('Private') || msg.includes('IP');
      return res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  router.post('/dramas', requireAdmin, (req, res) => {
    const body = req.body || {};
    const titleEn = String(body.title_en || '').trim();
    const titleKm = String(body.title_km || titleEn).trim();
    const synopsisEn = String(body.synopsis_en || '').trim();
    const synopsisKm = String(body.synopsis_km || synopsisEn).trim();
    const genre = String(body.genre || 'Romance').trim();
    const posterUrl = String(body.poster_url || '/posters/ceo-bride.svg').trim();
    const tagsInput = Array.isArray(body.tags)
      ? body.tags
      : String(body.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);

    if (!titleEn || !synopsisEn) {
      return res.status(400).json({ error: 'title_en and synopsis_en are required' });
    }
    if (!isSafeMediaUrl(posterUrl)) {
      return res.status(400).json({ error: 'Invalid poster_url' });
    }

    const slug = makeSlug(titleEn);
    const info = db
      .prepare(`
        INSERT INTO dramas (
          slug, title_en, title_km, synopsis_en, synopsis_km,
          genre, tags, poster_url, backdrop_url, total_episodes,
          is_featured, is_hot, release_year
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `)
      .run(
        slug,
        titleEn,
        titleKm,
        synopsisEn,
        synopsisKm,
        genre,
        JSON.stringify(tagsInput),
        posterUrl,
        posterUrl,
        body.is_featured ? 1 : 0,
        body.is_hot ? 1 : 0,
        Number(body.release_year) || 2026,
      );

    const created = db
      .prepare('SELECT * FROM dramas WHERE id = ?')
      .get(Number(info.lastInsertRowid));
    store?.invalidateCatalog();
    triggerR2Sync();
    const notifiedUsers = body.notify_users ? triggerBroadcast(created, null) : 0;
    return res.status(201).json({
      notifiedUsers,
      drama: {
        ...created,
        tags: tagsInput,
        is_featured: Boolean(created.is_featured),
        is_hot: Boolean(created.is_hot),
        is_favorite: false,
      },
    });
  });

  router.patch('/dramas/:id', requireAdmin, (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }
    const existing = db
      .prepare('SELECT * FROM dramas WHERE id = ?')
      .get(dramaId);
    if (!existing) {
      return res.status(404).json({ error: 'Drama not found' });
    }

    const body = req.body || {};
    const titleKm =
      typeof body.title_km === 'string' && body.title_km.trim()
        ? body.title_km.trim().slice(0, 140)
        : existing.title_km;
    const titleEn =
      typeof body.title_en === 'string' && body.title_en.trim()
        ? body.title_en.trim().slice(0, 140)
        : typeof body.title_km === 'string' && body.title_km.trim()
          ? body.title_km.trim().slice(0, 140)
          : existing.title_en;
    const synopsisKm =
      typeof body.synopsis_km === 'string'
        ? body.synopsis_km.trim().slice(0, 600)
        : existing.synopsis_km;
    const synopsisEn =
      typeof body.synopsis_en === 'string'
        ? body.synopsis_en.trim().slice(0, 600)
        : typeof body.synopsis_km === 'string'
          ? body.synopsis_km.trim().slice(0, 600)
          : existing.synopsis_en;
    const genre =
      typeof body.genre === 'string' && body.genre.trim()
        ? body.genre.trim().slice(0, 40)
        : existing.genre;

    let tagsList;
    if (Array.isArray(body.tags)) {
      tagsList = body.tags.map((t) => String(t || '').trim()).filter(Boolean);
    } else if (typeof body.tags === 'string') {
      tagsList = body.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    } else {
      try {
        tagsList = JSON.parse(existing.tags || '[]');
      } catch {
        tagsList = [];
      }
    }

    let posterUrl = existing.poster_url;
    if (typeof body.poster_url === 'string' && body.poster_url.trim()) {
      const candidate = body.poster_url.trim();
      if (!isSafeProfilePhotoUrl(candidate)) {
        return res.status(400).json({ error: 'Invalid poster_url' });
      }
      posterUrl = candidate;
    }

    const showEpisodes =
      typeof body.show_episodes === 'boolean'
        ? body.show_episodes
          ? 1
          : 0
        : existing.show_episodes === undefined
          ? 1
          : existing.show_episodes;

    db.prepare(`
      UPDATE dramas
      SET title_en = ?, title_km = ?, synopsis_en = ?, synopsis_km = ?,
          genre = ?, tags = ?, poster_url = ?, backdrop_url = ?, show_episodes = ?
      WHERE id = ?
    `).run(
      titleEn,
      titleKm,
      synopsisEn,
      synopsisKm,
      genre,
      JSON.stringify(tagsList),
      posterUrl,
      posterUrl,
      showEpisodes,
      dramaId,
    );

    const updated = db.prepare('SELECT * FROM dramas WHERE id = ?').get(dramaId);
    store?.invalidateCatalog();
    store?.markStateDirty();
    triggerR2Sync();

    return res.json({
      ok: true,
      drama: {
        ...updated,
        tags: tagsList,
        is_featured: Boolean(updated.is_featured),
        is_hot: Boolean(updated.is_hot),
        show_episodes:
          updated.show_episodes === undefined ? true : Boolean(updated.show_episodes),
        is_favorite: false,
      },
    });
  });

  router.delete('/dramas/:id', requireAdmin, (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }
    const drama = db
      .prepare('SELECT poster_url FROM dramas WHERE id = ?')
      .get(dramaId);
    if (!drama) {
      return res.status(404).json({ error: 'Drama not found' });
    }
    const epRows = db
      .prepare('SELECT video_url, photo_urls, audio_url, author_photo_url FROM episodes WHERE drama_id = ?')
      .all(dramaId);
    const epUrls = epRows.flatMap((e) => [
      e.video_url,
      e.audio_url,
      e.author_photo_url,
      ...parsePhotoUrls(e.photo_urls),
    ]);

    db.prepare('DELETE FROM dramas WHERE id = ?').run(dramaId);
    db.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_initialized', '1')",
    ).run();
    store?.invalidateCatalog();
    store?.markStateDirty();
    triggerR2Sync();
    // Only delete R2 media files when admin explicitly deletes the drama
    cleanupR2Urls([drama.poster_url, ...epUrls]);
    return res.json({ ok: true, deleted_id: dramaId });
  });

  router.delete('/catalog', requireAdmin, async (_req, res) => {
    const dramaRows = db.prepare('SELECT poster_url FROM dramas').all();
    const epRows = db
      .prepare('SELECT video_url, photo_urls, audio_url, author_photo_url FROM episodes')
      .all();
    const urls = [
      ...dramaRows.map((d) => d.poster_url),
      ...epRows.flatMap((e) => [
        e.video_url,
        e.audio_url,
        e.author_photo_url,
        ...parsePhotoUrls(e.photo_urls),
      ]),
    ];

    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM episodes; DELETE FROM dramas;');
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_initialized', '1')",
      ).run();
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    store?.invalidateCatalog();
    store?.markStateDirty();
    if (config.r2?.enabled && !config.r2?.skipNetworkSync) {
      await syncCatalogToR2(db, config.r2, config.authSecret).catch((err) => {
        console.error('[r2-sync] clear catalog backup error:', err.message);
      });
    }
    cleanupR2Urls(urls);
    return res.json({ ok: true });
  });

  router.post('/dramas/:id/episodes', requireAdmin, (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }

    const drama = db
      .prepare('SELECT id, title_en, title_km, genre, poster_url FROM dramas WHERE id = ?')
      .get(dramaId);
    if (!drama) {
      return res.status(404).json({ error: 'Drama not found' });
    }

    const body = req.body || {};
    const photoUrls = Array.isArray(body.photo_urls)
      ? body.photo_urls
          .map((u) => String(u || '').trim())
          .filter((u) => isSafeMediaUrl(u))
          .slice(0, 20)
      : [];
    const isPhotoPost = photoUrls.length > 0;
    const rawVideoUrl = String(body.video_url || '').trim();
    const firstCarouselVideo = photoUrls.find((u) => isVideoMediaUrl(u));
    const firstCarouselImage = photoUrls.find((u) => !isVideoMediaUrl(u));
    const videoUrl = isPhotoPost ? firstCarouselVideo || photoUrls[0] : rawVideoUrl;
    if (!isPhotoPost && !isSafeMediaUrl(videoUrl)) {
      return res
        .status(400)
        .json({ error: 'Valid http(s) video_url or photo_urls is required' });
    }

    const hasExplicitEpNum =
      body.episode_number !== undefined &&
      body.episode_number !== null &&
      String(body.episode_number).trim() !== '';
    let episodeNumber = Number(body.episode_number);
    if (!hasExplicitEpNum) {
      const maxNum =
        db
          .prepare('SELECT COALESCE(MAX(episode_number), 0) AS max_num FROM episodes WHERE drama_id = ?')
          .get(dramaId)?.max_num || 0;
      episodeNumber = maxNum + 1;
    } else if (!Number.isInteger(episodeNumber) || episodeNumber <= 0) {
      return res.status(400).json({ error: 'Positive integer episode_number required' });
    }

    const titleEn =
      body.title_en === undefined && body.title_km === undefined
        ? `Episode ${episodeNumber}`
        : String(body.title_en || body.title_km || '').trim();
    const titleKm =
      body.title_en === undefined && body.title_km === undefined
        ? `ភាគទី ${episodeNumber}`
        : String(body.title_km || body.title_en || '').trim();
    const captionEn = String(body.caption_en || '').trim();
    const captionKm = String(body.caption_km || captionEn).trim();
    const dbStreamType =
      !isPhotoPost &&
      (body.stream_type === 'hls' || videoUrl.toLowerCase().includes('.m3u8'))
        ? 'hls'
        : 'mp4';
    const rawThumb = String(body.thumbnail_url || '').trim();
    const safeImageThumb =
      isSafeMediaUrl(rawThumb) && !isVideoMediaUrl(rawThumb) ? rawThumb : '';
    const thumbUrl = isPhotoPost
      ? safeImageThumb || firstCarouselImage || drama.poster_url
      : safeImageThumb || drama.poster_url;
    const showOnProfile =
      body.show_on_profile === false || body.show_on_profile === 0 ? 0 : 1;
    const showOnDiscover =
      body.show_on_discover === false || body.show_on_discover === 0 ? 0 : 1;
    const showEpLabel =
      body.show_ep_label === false || body.show_ep_label === 0 ? 0 : 1;
    const showFloatingAd = body.show_floating_ad ? 1 : 0;
    const isPinned = body.is_pinned ? 1 : 0;
    const discoverTab = String(body.discover_tab || '').trim().slice(0, 30);
    const searchTag = String(body.search_tag || '').trim().slice(0, 120);
    const authorName = String(body.author_name || '').trim().slice(0, 60);
    const rawAuthorPhotoUrl = String(body.author_photo_url || '').trim();
    const authorPhotoUrl = isSafeMediaUrl(rawAuthorPhotoUrl) ? rawAuthorPhotoUrl : '';
    const sourceDomain = String(body.source_domain || '')
      .trim()
      .toLowerCase()
      .slice(0, 80);
    const rawAudioUrl = String(body.audio_url || '').trim();
    const audioUrl = isSafeMediaUrl(rawAudioUrl) ? rawAudioUrl : '';
    const durationSec = Math.max(5, Number(body.duration_sec) || 60);

    try {
      db.exec('BEGIN');
      const info = db
        .prepare(`
          INSERT INTO episodes (
            drama_id, episode_number, title_en, title_km,
            caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_on_discover, show_ep_label, show_floating_ad, is_pinned, discover_tab, search_tag, author_name, author_photo_url, source_domain, audio_url,
            thumbnail_url, duration_sec
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          dramaId,
          episodeNumber,
          titleEn,
          titleKm,
          captionEn,
          captionKm,
          videoUrl,
          dbStreamType,
          JSON.stringify(photoUrls),
          showOnProfile,
          showOnDiscover,
          showEpLabel,
          showFloatingAd,
          isPinned,
          discoverTab,
          searchTag,
          authorName,
          authorPhotoUrl,
          sourceDomain,
          audioUrl,
          thumbUrl,
          durationSec,
        );

      db.prepare(
        'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
      ).run(dramaId, dramaId);
      db.exec('COMMIT');

      if (discoverTab) {
        const currentProfile = getAdminPublicProfile(db, config);
        const existingTabs = Array.isArray(currentProfile.discover_tabs)
          ? currentProfile.discover_tabs
          : [];
        if (!existingTabs.includes(discoverTab)) {
          saveAdminPublicProfile(db, {
            discover_tabs: [...existingTabs, discoverTab],
          });
        }
      }

      const rawEpisode = db
        .prepare('SELECT * FROM episodes WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      const episode = {
        ...rawEpisode,
        photo_urls: photoUrls,
        stream_type: isPhotoPost ? 'photo' : rawEpisode.stream_type,
        show_on_profile: Boolean(rawEpisode.show_on_profile),
        show_on_discover:
          rawEpisode.show_on_discover === undefined
            ? true
            : Boolean(rawEpisode.show_on_discover),
        show_ep_label:
          rawEpisode.show_ep_label === undefined
            ? true
            : Boolean(rawEpisode.show_ep_label),
        show_floating_ad: Boolean(rawEpisode.show_floating_ad),
        is_pinned: Boolean(rawEpisode.is_pinned),
        discover_tab: rawEpisode.discover_tab || '',
        real_views_count: rawEpisode.real_views_count ?? 0,
      };
      store?.invalidateCatalog();
      triggerR2Sync();
      const notifiedUsers = body.notify_users
        ? triggerBroadcast(drama, episode)
        : 0;
      return res.status(201).json({ episode, notifiedUsers });
    } catch (err) {
      db.exec('ROLLBACK');
      if (String(err.message).includes('UNIQUE')) {
        return res
          .status(409)
          .json({ error: `Episode ${episodeNumber} already exists` });
      }
      throw err;
    }
  });

  router.post('/dramas/:id/import-batch', requireAdmin, async (req, res) => {
    const dramaId = Number(req.params.id);
    if (!Number.isInteger(dramaId) || dramaId <= 0) {
      return res.status(400).json({ error: 'Invalid drama id' });
    }
    const drama = db.prepare('SELECT * FROM dramas WHERE id = ?').get(dramaId);
    if (!drama) {
      return res.status(404).json({ error: 'Drama not found' });
    }

    const body = req.body || {};
    const rawInput = String(body.input || '').trim();
    if (!rawInput) {
      return res
        .status(400)
        .json({ error: 'សូមបញ្ចូល Link រួម (TikTok Search/Profile ឬ Link ច្រើន)!' });
    }

    const count = Math.max(1, Math.min(20, Number(body.count) || 10));
    const showOnProfile =
      body.show_on_profile === false || body.show_on_profile === 0 ? 0 : 1;
    const showOnDiscover =
      body.show_on_discover === false || body.show_on_discover === 0 ? 0 : 1;
    const showEpLabel =
      body.show_ep_label === true || body.show_ep_label === 1 ? 1 : 0;
    const showFloatingAd = body.show_floating_ad ? 1 : 0;
    const isPinned = body.is_pinned ? 1 : 0;
    const discoverTab = String(body.discover_tab || '').trim().slice(0, 30);
    const searchTag = String(body.search_tag || '').trim().slice(0, 120);

    const rawUrlMatches =
      rawInput.match(
        /(?:https?:\/\/[^\s<>"']+|(?:www\.|m\.|vt\.|vm\.)?tiktok\.com\/[^\s<>"']+)/gi,
      ) || [];
    const extractedUrls = Array.from(
      new Set(
        rawUrlMatches.map((u) =>
          /^https?:\/\//i.test(u) ? u : `https://${u}`,
        ),
      ),
    ).slice(0, 20);

    const importedMediaItems = [];
    let failedCount = 0;

    async function runChunked(items, worker) {
      for (let i = 0; i < items.length; i += 3) {
        const chunk = items.slice(i, i + 3);
        const results = await Promise.allSettled(chunk.map((item) => worker(item)));
        for (const resItem of results) {
          if (resItem.status === 'fulfilled' && resItem.value) {
            importedMediaItems.push(resItem.value);
          } else {
            failedCount += 1;
          }
        }
      }
    }

    try {
      const singleCollectionTarget =
        extractedUrls.length === 0
          ? parseTikTokCollectionTarget(rawInput, { allowPlainKeyword: true })
          : extractedUrls.length === 1
            ? parseTikTokCollectionTarget(extractedUrls[0], { allowPlainKeyword: false })
            : null;

      if (singleCollectionTarget) {
        const resolvedList = await resolveTikTokCollection(
          extractedUrls[0] || rawInput,
          {
            count,
            allowPlainKeyword: true,
          },
        );
        await runChunked(resolvedList, (item) =>
          mirrorResolvedTikTokMedia(item, config.r2),
        );
      } else if (extractedUrls.length > 0) {
        const batchUrls = extractedUrls.slice(0, count);
        const tikTokBatch = batchUrls.filter((u) => /tiktok\.com\//i.test(u));
        const otherBatch = batchUrls.filter((u) => !/tiktok\.com\//i.test(u));

        // Pace TikTok URLs sequentially (TikWM enforces ~1 req/sec) so all links succeed reliably
        for (let i = 0; i < tikTokBatch.length; i += 1) {
          if (i > 0) {
            await new Promise((r) => setTimeout(r, 1150));
          }
          try {
            const imported = await resolveAndImportWebMedia(
              tikTokBatch[i],
              config.r2,
            );
            importedMediaItems.push(imported);
          } catch {
            failedCount += 1;
          }
        }

        if (otherBatch.length > 0) {
          await runChunked(otherBatch, (url) =>
            resolveAndImportWebMedia(url, config.r2),
          );
        }
      }
    } catch (err) {
      return res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'មិនអាចទាញមាតិកាពី Link រួមនេះបានទេ',
      });
    }

    if (importedMediaItems.length === 0) {
      return res.status(400).json({
        error: 'រកមិនឃើញវីដេអូ ឬរូបភាពដែលអាចផុសបានពី Link នេះទេ។',
      });
    }

    let nextEpNum =
      (db
        .prepare('SELECT COALESCE(MAX(episode_number), 0) AS max_num FROM episodes WHERE drama_id = ?')
        .get(dramaId)?.max_num || 0) + 1;

    const insertedEpisodes = [];
    let skippedCount = 0;

    db.exec('BEGIN');
    try {
      const insertStmt = db.prepare(`
        INSERT INTO episodes (
          drama_id, episode_number, title_en, title_km,
          caption_en, caption_km, video_url, stream_type, photo_urls, show_on_profile, show_on_discover, show_ep_label, show_floating_ad, is_pinned, discover_tab, search_tag, author_name, author_photo_url, source_domain, audio_url,
          thumbnail_url, duration_sec
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const dupUrlStmt = db.prepare(
        'SELECT id FROM episodes WHERE drama_id = ? AND video_url = ? LIMIT 1',
      );
      const dupTitleAuthorStmt = db.prepare(
        'SELECT id FROM episodes WHERE drama_id = ? AND title_km = ? AND author_name = ? LIMIT 1',
      );

      for (const item of importedMediaItems) {
        const photoUrls = Array.isArray(item.photoUrls) ? item.photoUrls : [];
        const isPhotoPost =
          (item.kind === 'photo' || item.kind === 'mixed') &&
          photoUrls.length > 0;
        const videoUrl = isPhotoPost ? photoUrls[0] : item.videoUrl;
        if (!isSafeMediaUrl(videoUrl)) {
          failedCount += 1;
          continue;
        }

        const titleText = String(
          item.title || item.description || item.authorName || `Video #${nextEpNum}`,
        )
          .trim()
          .slice(0, 220);
        const captionText = String(item.description || item.title || '')
          .trim()
          .slice(0, 600);
        const authorName = String(item.authorName || '').trim().slice(0, 60);
        const authorPhotoUrl = isSafeMediaUrl(item.authorAvatarUrl)
          ? item.authorAvatarUrl
          : '';
        const sourceDomain = String(item.sourceDomain || 'tiktok.com')
          .trim()
          .toLowerCase()
          .slice(0, 80);
        const audioUrl =
          isPhotoPost && isSafeMediaUrl(item.audioUrl) ? item.audioUrl : '';
        const rawThumb = String(item.thumbnailUrl || '').trim();
        const thumbUrl =
          isSafeMediaUrl(rawThumb) && !isVideoMediaUrl(rawThumb)
            ? rawThumb
            : isPhotoPost && photoUrls[0] && !isVideoMediaUrl(photoUrls[0])
              ? photoUrls[0]
              : drama.poster_url;
        const durationSec = Math.max(
          5,
          Math.round(Number(item.durationSec) || (isPhotoPost ? 15 : 30)),
        );

        if (dupUrlStmt.get(dramaId, videoUrl)) {
          skippedCount += 1;
          continue;
        }
        if (titleText && authorName && dupTitleAuthorStmt.get(dramaId, titleText, authorName)) {
          skippedCount += 1;
          continue;
        }

        const info = insertStmt.run(
          dramaId,
          nextEpNum,
          titleText,
          titleText,
          captionText,
          captionText,
          videoUrl,
          'mp4',
          JSON.stringify(isPhotoPost ? photoUrls : []),
          showOnProfile,
          showOnDiscover,
          showEpLabel,
          showFloatingAd,
          isPinned,
          discoverTab,
          searchTag,
          authorName,
          authorPhotoUrl,
          sourceDomain,
          audioUrl,
          thumbUrl,
          durationSec,
        );
        const row = db
          .prepare('SELECT * FROM episodes WHERE id = ?')
          .get(Number(info.lastInsertRowid));
        if (row) {
          insertedEpisodes.push({
            ...row,
            photo_urls: isPhotoPost ? photoUrls : [],
            stream_type: isPhotoPost ? 'photo' : row.stream_type,
            show_on_profile: Boolean(row.show_on_profile),
            show_on_discover: Boolean(row.show_on_discover),
            show_ep_label: Boolean(row.show_ep_label),
            show_floating_ad: Boolean(row.show_floating_ad),
            is_pinned: Boolean(row.is_pinned),
            discover_tab: row.discover_tab || '',
            real_views_count: row.real_views_count ?? 0,
          });
        }
        nextEpNum += 1;
      }

      db.prepare(
        'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
      ).run(dramaId, dramaId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (discoverTab) {
      const currentProfile = getAdminPublicProfile(db, config);
      const existingTabs = Array.isArray(currentProfile.discover_tabs)
        ? currentProfile.discover_tabs
        : [];
      if (!existingTabs.includes(discoverTab)) {
        saveAdminPublicProfile(db, {
          discover_tabs: [...existingTabs, discoverTab],
        });
      }
    }

    store?.invalidateCatalog();
    triggerR2Sync();

    return res.status(201).json({
      ok: true,
      importedCount: insertedEpisodes.length,
      skippedCount,
      failedCount,
      episodes: insertedEpisodes,
    });
  });

  router.patch('/episodes/:id', requireAdmin, (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }
    const ep = db
      .prepare(
        'SELECT id, title_en, title_km, caption_en, caption_km, show_on_profile, show_on_discover, show_ep_label, show_floating_ad, is_pinned, discover_tab FROM episodes WHERE id = ?',
      )
      .get(episodeId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found' });
    }
    const nextTitleKm =
      typeof req.body?.title_km === 'string'
        ? req.body.title_km.trim().slice(0, 220)
        : ep.title_km;
    const nextTitleEn =
      typeof req.body?.title_en === 'string'
        ? req.body.title_en.trim().slice(0, 220)
        : typeof req.body?.title_km === 'string'
          ? nextTitleKm
          : ep.title_en;
    const nextCaptionKm =
      typeof req.body?.caption_km === 'string'
        ? req.body.caption_km.trim().slice(0, 600)
        : ep.caption_km;
    const nextCaptionEn =
      typeof req.body?.caption_en === 'string'
        ? req.body.caption_en.trim().slice(0, 600)
        : typeof req.body?.caption_km === 'string'
          ? nextCaptionKm
          : ep.caption_en;
    const nextProfile =
      typeof req.body?.show_on_profile === 'boolean'
        ? req.body.show_on_profile
          ? 1
          : 0
        : ep.show_on_profile;
    const nextDiscover =
      typeof req.body?.show_on_discover === 'boolean'
        ? req.body.show_on_discover
          ? 1
          : 0
        : ep.show_on_discover;
    const nextEpLabel =
      typeof req.body?.show_ep_label === 'boolean'
        ? req.body.show_ep_label
          ? 1
          : 0
        : ep.show_ep_label ?? 1;
    const nextFloatingAd =
      typeof req.body?.show_floating_ad === 'boolean'
        ? req.body.show_floating_ad
          ? 1
          : 0
        : ep.show_floating_ad ?? 0;
    const nextPinned =
      typeof req.body?.is_pinned === 'boolean'
        ? req.body.is_pinned
          ? 1
          : 0
        : ep.is_pinned;
    const nextDiscoverTab =
      typeof req.body?.discover_tab === 'string'
        ? req.body.discover_tab.trim().slice(0, 30)
        : ep.discover_tab || '';
    const rawThumb =
      typeof req.body?.thumbnail_url === 'string'
        ? req.body.thumbnail_url.trim()
        : '';
    if (rawThumb && !isSafeMediaUrl(rawThumb)) {
      return res.status(400).json({ error: 'Valid thumbnail_url required' });
    }
    if (rawThumb) {
      db.prepare(
        'UPDATE episodes SET title_en = ?, title_km = ?, caption_en = ?, caption_km = ?, show_on_profile = ?, show_on_discover = ?, show_ep_label = ?, show_floating_ad = ?, is_pinned = ?, discover_tab = ?, thumbnail_url = ? WHERE id = ?',
      ).run(nextTitleEn, nextTitleKm, nextCaptionEn, nextCaptionKm, nextProfile, nextDiscover, nextEpLabel, nextFloatingAd, nextPinned, nextDiscoverTab, rawThumb, episodeId);
    } else {
      db.prepare(
        'UPDATE episodes SET title_en = ?, title_km = ?, caption_en = ?, caption_km = ?, show_on_profile = ?, show_on_discover = ?, show_ep_label = ?, show_floating_ad = ?, is_pinned = ?, discover_tab = ? WHERE id = ?',
      ).run(nextTitleEn, nextTitleKm, nextCaptionEn, nextCaptionKm, nextProfile, nextDiscover, nextEpLabel, nextFloatingAd, nextPinned, nextDiscoverTab, episodeId);
    }
    if (nextDiscoverTab) {
      const currentProfile = getAdminPublicProfile(db, config);
      const existingTabs = Array.isArray(currentProfile.discover_tabs)
        ? currentProfile.discover_tabs
        : [];
      if (!existingTabs.includes(nextDiscoverTab)) {
        saveAdminPublicProfile(db, {
          discover_tabs: [...existingTabs, nextDiscoverTab],
        });
      }
    }
    store?.invalidateCatalog();
    triggerR2Sync();
    return res.json({
      ok: true,
      id: episodeId,
      title_en: nextTitleEn,
      title_km: nextTitleKm,
      caption_en: nextCaptionEn,
      caption_km: nextCaptionKm,
      show_on_profile: Boolean(nextProfile),
      show_on_discover: Boolean(nextDiscover),
      show_ep_label: Boolean(nextEpLabel),
      show_floating_ad: Boolean(nextFloatingAd),
      is_pinned: Boolean(nextPinned),
      discover_tab: nextDiscoverTab,
    });
  });

  router.delete('/episodes/:id', requireAdmin, (req, res) => {
    const episodeId = Number(req.params.id);
    if (!Number.isInteger(episodeId) || episodeId <= 0) {
      return res.status(400).json({ error: 'Invalid episode id' });
    }
    const ep = db
      .prepare('SELECT id, drama_id, video_url, photo_urls, audio_url, author_photo_url FROM episodes WHERE id = ?')
      .get(episodeId);
    if (!ep) {
      return res.status(404).json({ error: 'Episode not found' });
    }

    const epPhotoUrls = parsePhotoUrls(ep.photo_urls);

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM episodes WHERE id = ?').run(episodeId);
      db.prepare(
        'UPDATE dramas SET total_episodes = (SELECT COUNT(*) FROM episodes WHERE drama_id = ?) WHERE id = ?',
      ).run(ep.drama_id, ep.drama_id);
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_initialized', '1')",
      ).run();
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    store?.invalidateCatalog();
    store?.markStateDirty();
    triggerR2Sync();
    // Only delete R2 media files when admin explicitly deletes the episode
    cleanupR2Urls([ep.video_url, ep.audio_url, ep.author_photo_url, ...epPhotoUrls]);
    return res.json({ ok: true, deleted_id: episodeId });
  });

  return router;
}
