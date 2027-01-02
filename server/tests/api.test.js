import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createApp } from '../src/app.js';
import {
  signSessionToken,
  verifySessionToken,
  verifyTelegramInitData,
} from '../src/auth/telegramAuth.js';
import { createRuntimeStore } from '../src/cache/store.js';
import { initDatabase } from '../src/db.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';
import { seedDatabase } from '../src/seed.js';
import {
  decryptStatePayload,
  encryptStatePayload,
  exportCatalogSnapshot,
  importCatalogSnapshot,
} from '../src/storage/catalogSync.js';
import {
  createR2PresignedPutUrl,
  sanitizeUploadParams,
  signR2Request,
} from '../src/storage/r2.js';
import {
  extractTikTokUrl,
  parseTikTokCollectionTarget,
  resolveAndImportTikTokMedia,
  resolveTikTokCollection,
} from '../src/storage/tiktok.js';
import {
  assertPublicUrl,
  parseHtmlMedia,
  resolveAndImportWebMedia,
} from '../src/storage/webMedia.js';

const TEST_BOT_TOKEN = '123456789:TEST_BOT_TOKEN_FOR_UNIT_TESTS';
const TEST_AUTH_SECRET = 'test-session-secret-key-32-chars!!';

function buildSignedInitData(userObj, botToken, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify(userObj),
  });
  const pairs = [];
  for (const [k, v] of params.entries()) pairs.push([k, v]);
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const checkStr = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(checkStr).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

test('verifyTelegramInitData validates authentic signature and rejects tampering', () => {
  const now = Math.floor(Date.now() / 1000);
  const initData = buildSignedInitData(
    { id: 424242, first_name: 'Morokot', username: 'morokot', language_code: 'km' },
    TEST_BOT_TOKEN,
    now,
  );

  const valid = verifyTelegramInitData(initData, TEST_BOT_TOKEN, 3600, now + 10);
  assert.equal(valid.ok, true);
  assert.equal(valid.user.telegram_id, '424242');
  assert.equal(valid.user.username, 'morokot');

  // Tamper with user id
  const tampered = initData.replace('424242', '999999');
  const badSig = verifyTelegramInitData(tampered, TEST_BOT_TOKEN, 3600, now + 10);
  assert.equal(badSig.ok, false);
  assert.equal(badSig.reason, 'signature_mismatch');

  // Expired auth_date
  const expired = verifyTelegramInitData(initData, TEST_BOT_TOKEN, 60, now + 120);
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, 'expired_init_data');
});

test('signSessionToken and verifySessionToken round-trip and reject tampering', () => {
  const token = signSessionToken({ uid: 7, tid: '424242' }, TEST_AUTH_SECRET, 3600);
  const decoded = verifySessionToken(token, TEST_AUTH_SECRET);
  assert.equal(decoded.uid, 7);
  assert.equal(decoded.tid, '424242');

  const parts = token.split('.');
  const tamperedToken = `${parts[0]}.${parts[1]}.invalid_signature`;
  assert.equal(verifySessionToken(tamperedToken, TEST_AUTH_SECRET), null);
});

test('KissDrama REST API end-to-end flow', async (t) => {
  const db = initDatabase(':memory:');
  seedDatabase(db);

  const app = createApp(db, {
    botToken: TEST_BOT_TOKEN,
    botUsername: 'kissdrama_test_bot',
    miniAppShortName: 'watch',
    authSecret: TEST_AUTH_SECRET,
    botMode: 'webhook',
    botWebhookSecret: 'test-webhook-secret-token',
    webAppUrl: 'https://kissdrama.example',
    adminKey: 'test-admin-secret',
    adminTelegramIds: [],
    allowDevAuth: false,
    clientDistDir: null,
    r2: {
      accountId: 'acc123456',
      accessKeyId: 'key123',
      secretAccessKey: 'secret123',
      bucket: 'kissdrama-media',
      publicUrl: 'https://cdn.example.com',
      enabled: true,
      skipNetworkSync: true,
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  t.after(() => {
    app.locals.store?.stop();
    server.close();
    db.close();
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.telegramConfigured, true);

  // 2. Reject invalid initData
  const badAuth = await fetch(`${baseUrl}/api/auth/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData: 'user=%7B%7D&hash=deadbeef' }),
  });
  assert.equal(badAuth.status, 401);

  // 3. Authenticate with valid Telegram initData
  const initData = buildSignedInitData(
    { id: 777888, first_name: 'Pheara', username: 'pheara_dev', language_code: 'km' },
    TEST_BOT_TOKEN,
  );
  const authRes = await fetch(`${baseUrl}/api/auth/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData }),
  });
  assert.equal(authRes.status, 200);
  const { token, user, mode, miniAppLinkBase } = await authRes.json();
  assert.equal(mode, 'telegram');
  assert.equal(user.telegram_id, '777888');
  assert.equal(miniAppLinkBase, 'https://t.me/kissdrama_test_bot/watch');
  assert.ok(token);

  const appInfoRes = await fetch(`${baseUrl}/api/auth/app-info`);
  assert.equal(
    (await appInfoRes.json()).miniAppLinkBase,
    'https://t.me/kissdrama_test_bot/watch',
  );

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // 4. List dramas & filter
  const dramasRes = await fetch(`${baseUrl}/api/dramas`, { headers: authHeaders });
  assert.equal(dramasRes.status, 200);
  const dramasData = await dramasRes.json();
  assert.ok(dramasData.dramas.length >= 4);
  assert.ok(dramasData.genres.includes('Romance'));

  const firstDramaId = dramasData.dramas[0].id;

  // 5. Drama detail + episodes
  const detailRes = await fetch(`${baseUrl}/api/dramas/${firstDramaId}`, {
    headers: authHeaders,
  });
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.ok(detail.episodes.length >= 3);
  const firstEpisodeId = detail.episodes[0].id;

  // 6. Toggle favorite drama
  const favOn = await fetch(`${baseUrl}/api/dramas/${firstDramaId}/favorite`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert.equal((await favOn.json()).is_favorite, true);

  const favList = await fetch(`${baseUrl}/api/dramas/favorites/list`, {
    headers: authHeaders,
  });
  assert.equal((await favList.json()).dramas.length, 1);

  // 7. Vertical feed & toggle episode like
  const feedRes = await fetch(`${baseUrl}/api/episodes/feed?dramaId=${firstDramaId}`, {
    headers: authHeaders,
  });
  const feedData = await feedRes.json();
  assert.ok(feedData.feed.length >= detail.episodes.length);
  assert.equal(feedData.feed[0].is_favorite_drama, true);

  const initialLikes = feedData.feed[0].likes_count;
  const likeRes = await fetch(`${baseUrl}/api/episodes/${firstEpisodeId}/like`, {
    method: 'POST',
    headers: authHeaders,
  });
  const liked = await likeRes.json();
  assert.equal(liked.is_liked, true);
  assert.equal(liked.likes_count, initialLikes + 1);

  // 8. Save & fetch watch history
  const histPost = await fetch(`${baseUrl}/api/episodes/history`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      drama_id: firstDramaId,
      episode_id: firstEpisodeId,
      progress_sec: 24.5,
    }),
  });
  assert.equal(histPost.status, 200);

  const histList = await fetch(`${baseUrl}/api/episodes/history/list`, {
    headers: authHeaders,
  });
  const histData = await histList.json();
  assert.equal(histData.history.length, 1);
  assert.equal(histData.history[0].progress_sec, 24.5);

  // 8b. Unfiltered feed prioritizes unwatched episodes ahead of watched ones for that user
  const personalizedFeedRes = await fetch(`${baseUrl}/api/episodes/feed`, {
    headers: authHeaders,
  });
  assert.equal(personalizedFeedRes.status, 200);
  const personalizedFeed = (await personalizedFeedRes.json()).feed;
  assert.ok(personalizedFeed.length > 1);
  assert.equal(personalizedFeed[0].is_watched, false);
  const lastFeedItem = personalizedFeed[personalizedFeed.length - 1];
  assert.equal(lastFeedItem.id, firstEpisodeId);
  assert.equal(lastFeedItem.is_watched, true);

  // 9. Admin Studio: reject without X-Admin-Key, allow with key
  const deniedAdmin = await fetch(`${baseUrl}/api/admin/dramas`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ title_en: 'Test', synopsis_en: 'Test' }),
  });
  assert.equal(deniedAdmin.status, 403);

  const adminHeaders = {
    ...authHeaders,
    'X-Admin-Key': 'test-admin-secret',
  };
  const createdDramaRes = await fetch(`${baseUrl}/api/admin/dramas`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      title_en: 'Admin Test Drama',
      title_km: 'រឿងសាកល្បង',
      synopsis_en: 'A test synopsis',
      genre: 'Romance',
      tags: ['VIP', 'Test'],
      poster_url: '/posters/ceo-bride.svg',
      is_hot: true,
    }),
  });
  assert.equal(createdDramaRes.status, 201);
  const createdDrama = (await createdDramaRes.json()).drama;
  assert.equal(createdDrama.total_episodes, 0);

  const patchDramaRes = await fetch(
    `${baseUrl}/api/admin/dramas/${createdDrama.id}`,
    {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        title_km: 'រឿងថ្មីកែសម្រួល',
        synopsis_km: 'ព័ត៌មានថ្មីសម្រាប់អ្នកមើលទាំងអស់',
        tags: ['VIP8', 'New'],
      }),
    },
  );
  assert.equal(patchDramaRes.status, 200);
  const patchedDrama = (await patchDramaRes.json()).drama;
  assert.equal(patchedDrama.title_km, 'រឿងថ្មីកែសម្រួល');
  assert.deepEqual(patchedDrama.tags, ['VIP8', 'New']);

  const createdEpRes = await fetch(
    `${baseUrl}/api/admin/dramas/${createdDrama.id}/episodes`,
    {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        episode_number: 1,
        title_en: 'Pilot Shot',
        video_url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        show_on_discover: false,
        show_ep_label: false,
        discover_tab: 'VIP',
      }),
    },
  );
  assert.equal(createdEpRes.status, 201);
  const createdEp = (await createdEpRes.json()).episode;
  assert.equal(createdEp.stream_type, 'hls');
  assert.equal(createdEp.show_on_discover, false);
  assert.equal(createdEp.show_ep_label, false);
  assert.equal(createdEp.discover_tab, 'VIP');

  const patchEpRes = await fetch(`${baseUrl}/api/admin/episodes/${createdEp.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ show_on_discover: true, show_ep_label: true, discover_tab: 'Hot' }),
  });
  assert.equal(patchEpRes.status, 200);
  const patchedEp = await patchEpRes.json();
  assert.equal(patchedEp.show_on_discover, true);
  assert.equal(patchedEp.show_ep_label, true);
  assert.equal(patchedEp.discover_tab, 'Hot');

  const infoAfterTabRes = await fetch(`${baseUrl}/api/auth/app-info`);
  const infoAfterTab = await infoAfterTabRes.json();
  assert.ok(infoAfterTab.adminProfile.discover_tabs.includes('VIP'));
  assert.ok(infoAfterTab.adminProfile.discover_tabs.includes('Hot'));

  const delEpRes = await fetch(`${baseUrl}/api/admin/episodes/${createdEp.id}`, {
    method: 'DELETE',
    headers: adminHeaders,
  });
  assert.equal(delEpRes.status, 200);

  const delDramaRes = await fetch(`${baseUrl}/api/admin/dramas/${createdDrama.id}`, {
    method: 'DELETE',
    headers: adminHeaders,
  });
  assert.equal(delDramaRes.status, 200);

  // 9b. Admin R2 presigned upload URL endpoint
  const r2StatusRes = await fetch(`${baseUrl}/api/admin/status`, {
    headers: adminHeaders,
  });
  assert.equal((await r2StatusRes.json()).r2Configured, true);

  const uploadUrlRes = await fetch(`${baseUrl}/api/admin/upload-url`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      filename: 'ep1.mp4',
      contentType: 'video/mp4',
      folder: 'videos',
    }),
  });
  assert.equal(uploadUrlRes.status, 200);
  const uploadData = await uploadUrlRes.json();
  assert.ok(
    uploadData.uploadUrl.startsWith(
      'https://acc123456.r2.cloudflarestorage.com/kissdrama-media/videos/',
    ),
  );
  assert.ok(uploadData.uploadUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
  assert.ok(uploadData.publicUrl.startsWith('https://cdn.example.com/videos/'));

  const badMimeRes = await fetch(`${baseUrl}/api/admin/upload-url`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      filename: 'evil.exe',
      contentType: 'application/x-msdownload',
      folder: 'videos',
    }),
  });
  assert.equal(badMimeRes.status, 400);

  // 10. Buffered view counter increments fast & flushes cleanly to SQLite
  const beforeEp = db
    .prepare('SELECT views_count FROM episodes WHERE id = ?')
    .get(firstEpisodeId);
  const viewRes = await fetch(`${baseUrl}/api/episodes/${firstEpisodeId}/view`, {
    method: 'POST',
  });
  assert.equal(viewRes.status, 200);
  const viewJson = await viewRes.json();
  assert.equal(viewJson.views_count, beforeEp.views_count + 1);

  const flushRes = app.locals.store.flushViews();
  assert.equal(flushRes.episodesFlushed, 1);
  const afterEp = db
    .prepare('SELECT views_count FROM episodes WHERE id = ?')
    .get(firstEpisodeId);
  assert.equal(afterEp.views_count, beforeEp.views_count + 1);

  // 11. Telegram Bot webhook rejects wrong secret and accepts valid secret
  const badWebhook = await fetch(`${baseUrl}/api/bot/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': 'wrong-secret',
    },
    body: JSON.stringify({ update_id: 1 }),
  });
  assert.equal(badWebhook.status, 401);

  const okWebhook = await fetch(`${baseUrl}/api/bot/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': 'test-webhook-secret-token',
    },
    body: JSON.stringify({ update_id: 2 }),
  });
  assert.equal(okWebhook.status, 200);
  assert.equal((await okWebhook.json()).ok, true);

  // 12. Real episode comments, nested replies, likes, and deletion
  const postCommentRes = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comments`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ body: 'សាច់រឿងល្អមើលណាស់!' }),
    },
  );
  assert.equal(postCommentRes.status, 201);
  const postedComment = await postCommentRes.json();
  assert.equal(postedComment.comment.author_name, 'Pheara');
  assert.equal(postedComment.totalCount, 1);

  const postReplyRes = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comments`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        body: 'Agreed!',
        parent_id: postedComment.comment.id,
      }),
    },
  );
  assert.equal(postReplyRes.status, 201);
  assert.equal((await postReplyRes.json()).totalCount, 2);

  const listCommentsRes = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comments`,
    { headers: authHeaders },
  );
  const commentsPayload = await listCommentsRes.json();
  assert.equal(commentsPayload.totalCount, 2);
  assert.equal(commentsPayload.comments.length, 1);
  assert.equal(commentsPayload.comments[0].replies.length, 1);

  const likeCommentRes = await fetch(
    `${baseUrl}/api/episodes/comments/${postedComment.comment.id}/like`,
    { method: 'POST', headers: authHeaders },
  );
  assert.equal((await likeCommentRes.json()).likes_count, 1);

  const delCommentRes = await fetch(
    `${baseUrl}/api/episodes/comments/${postedComment.comment.id}`,
    { method: 'DELETE', headers: authHeaders },
  );
  assert.equal((await delCommentRes.json()).totalCount, 0);

  // 12b. Voice & Image comment upload URL + voice comment creation
  const commentUploadRes = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comment-upload-url`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        filename: 'voice.webm',
        contentType: 'audio/webm;codecs=opus',
      }),
    },
  );
  assert.equal(commentUploadRes.status, 200);
  const commentUploadJson = await commentUploadRes.json();
  assert.ok(commentUploadJson.publicUrl.startsWith('https://cdn.example.com/comments/'));

  const voiceCommentRes = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comments`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        body: '',
        media_url: commentUploadJson.publicUrl,
        media_type: 'voice',
        audio_duration_sec: 4,
      }),
    },
  );
  assert.equal(voiceCommentRes.status, 201);
  const voicePayload = await voiceCommentRes.json();
  assert.equal(voicePayload.comment.media_type, 'voice');
  assert.equal(voicePayload.comment.audio_duration_sec, 4);

  // Image comments must be rejected on both upload-url and POST comment
  const imgUploadBlocked = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comment-upload-url`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ filename: 'pic.jpg', contentType: 'image/jpeg' }),
    },
  );
  assert.equal(imgUploadBlocked.status, 400);

  const imgCommentBlocked = await fetch(
    `${baseUrl}/api/episodes/${firstEpisodeId}/comments`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        body: '',
        media_url: 'https://cdn.example.com/comments/pic.jpg',
        media_type: 'image',
      }),
    },
  );
  assert.equal(imgCommentBlocked.status, 400);

  // 13. Notification write-access permission & Admin notifiableUsers count
  const permRes = await fetch(`${baseUrl}/api/auth/notify-permission`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ allowed: true }),
  });
  assert.equal(permRes.status, 200);
  assert.equal((await permRes.json()).can_notify, true);

  const adminStatusWithFollower = await fetch(`${baseUrl}/api/admin/status`, {
    headers: adminHeaders,
  });
  assert.equal((await adminStatusWithFollower.json()).notifiableUsers, 1);

  const notifyDramaRes = await fetch(`${baseUrl}/api/admin/dramas`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      title_en: 'Notified Drama',
      synopsis_en: 'Notify test',
      notify_users: true,
    }),
  });
  assert.equal(notifyDramaRes.status, 201);
  const notifyDramaPayload = await notifyDramaRes.json();
  assert.equal(notifyDramaPayload.notifiedUsers, 1);
});

test('createRateLimiter blocks requests over limit with 429 and Retry-After', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
  const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
      get statusCode() {
        return statusCode;
      },
      get body() {
        return body;
      },
      headers,
    };
  };

  let nextCalls = 0;
  const req = { ip: '10.0.0.1' };
  limiter(req, makeRes(), () => {
    nextCalls += 1;
  });
  limiter(req, makeRes(), () => {
    nextCalls += 1;
  });
  const blockedRes = makeRes();
  limiter(req, blockedRes, () => {
    nextCalls += 1;
  });

  assert.equal(nextCalls, 2);
  assert.equal(blockedRes.statusCode, 429);
  assert.ok(Number(blockedRes.headers['Retry-After']) >= 1);
});

test('createRuntimeStore caches and invalidates catalog queries', () => {
  const db = initDatabase(':memory:');
  const store = createRuntimeStore(db, { catalogTtlMs: 5000 });
  let hits = 0;
  const first = store.getCached('k', () => {
    hits += 1;
    return [1, 2, 3];
  });
  const second = store.getCached('k', () => {
    hits += 1;
    return [4, 5, 6];
  });
  assert.deepEqual(first, [1, 2, 3]);
  assert.deepEqual(second, [1, 2, 3]);
  assert.equal(hits, 1);

  store.invalidateCatalog();
  const third = store.getCached('k', () => {
    hits += 1;
    return [7, 8];
  });
  assert.deepEqual(third, [7, 8]);
  assert.equal(hits, 2);
  store.stop();
  db.close();
});

test('createR2PresignedPutUrl generates deterministic SigV4 presigned URL', () => {
  const res = createR2PresignedPutUrl({
    accountId: 'myaccount',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETEXAMPLE',
    bucket: 'kissdrama-media',
    publicUrl: 'https://pub-123.r2.dev/',
    key: 'videos/shot1.mp4',
    expiresInSec: 900,
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  assert.ok(
    res.uploadUrl.startsWith(
      'https://myaccount.r2.cloudflarestorage.com/kissdrama-media/videos/shot1.mp4?',
    ),
  );
  assert.ok(res.uploadUrl.includes('X-Amz-Date=20260101T000000Z'));
  assert.ok(
    res.uploadUrl.includes(
      'X-Amz-Credential=AKIAEXAMPLE%2F20260101%2Fauto%2Fs3%2Faws4_request',
    ),
  );
  assert.ok(/X-Amz-Signature=[0-9a-f]{64}$/.test(res.uploadUrl));
  assert.equal(res.publicUrl, 'https://pub-123.r2.dev/videos/shot1.mp4');

  const bad = sanitizeUploadParams({
    filename: 'script.js',
    contentType: 'application/javascript',
    folder: 'posters',
  });
  assert.equal(bad.ok, false);
});

test('exportCatalogSnapshot and importCatalogSnapshot preserve uploaded dramas across fresh DB', () => {
  const sourceDb = initDatabase(':memory:');
  seedDatabase(sourceDb);

  const info = sourceDb
    .prepare(
      `INSERT INTO dramas (slug, title_en, title_km, synopsis_en, synopsis_km, genre, tags, poster_url, backdrop_url, total_episodes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    )
    .run(
      'custom-uploaded-drama',
      'My Uploaded Drama',
      'រឿងបងផុសផ្ទាល់',
      'Uploaded synopsis',
      'សាច់រឿងបងផុស',
      'Romance',
      '["R2"]',
      'https://pub-test.r2.dev/posters/p1.webp',
      'https://pub-test.r2.dev/posters/p1.webp',
    );
  const customDramaId = Number(info.lastInsertRowid);
  sourceDb
    .prepare(
      `INSERT INTO episodes (drama_id, episode_number, title_en, title_km, video_url, stream_type, thumbnail_url, duration_sec)
       VALUES (?, 1, 'Ep 1', 'ភាគ ១', 'https://pub-test.r2.dev/videos/v1.mp4', 'mp4', 'https://pub-test.r2.dev/posters/p1.webp', 45)`,
    )
    .run(customDramaId);

  const snapshot = exportCatalogSnapshot(sourceDb);

  // Also add user, favorite, watch history & comment and test encrypted full-state restore
  const userInfo = sourceDb
    .prepare(
      `INSERT INTO users (telegram_id, username, first_name) VALUES ('5551234', 'dara_user', 'Dara')`,
    )
    .run();
  const uid = Number(userInfo.lastInsertRowid);
  const epRow = sourceDb
    .prepare('SELECT id FROM episodes WHERE drama_id = ?')
    .get(customDramaId);
  sourceDb
    .prepare('INSERT INTO user_favorites (user_id, drama_id) VALUES (?, ?)')
    .run(uid, customDramaId);
  sourceDb
    .prepare(
      'INSERT INTO watch_history (user_id, drama_id, episode_id, progress_sec) VALUES (?, ?, ?, 18.5)',
    )
    .run(uid, customDramaId, epRow.id);
  sourceDb
    .prepare(
      `INSERT INTO episode_comments (episode_id, user_id, author_name, body) VALUES (?, ?, 'Dara', 'Awesome!')`,
    )
    .run(epRow.id, uid);

  const fullSnapshot = exportCatalogSnapshot(sourceDb, { includeUsers: true });
  const encrypted = encryptStatePayload(fullSnapshot, TEST_AUTH_SECRET);
  assert.equal(encrypted.alg, 'aes-256-gcm');
  assert.throws(() => decryptStatePayload(encrypted, 'wrong-secret-key'));
  const decrypted = decryptStatePayload(encrypted, TEST_AUTH_SECRET);
  sourceDb.close();

  // Simulate fresh Render container with empty SQLite DB
  const freshDb = initDatabase(':memory:');
  const restored = importCatalogSnapshot(freshDb, decrypted);
  assert.equal(restored.restored, true);
  assert.equal(restored.dramaCount, snapshot.dramas.length);
  assert.equal(restored.userCount, 1);
  assert.equal(restored.commentCount, 1);

  const restoredUser = freshDb
    .prepare('SELECT * FROM users WHERE telegram_id = ?')
    .get('5551234');
  assert.equal(restoredUser.username, 'dara_user');

  const restoredHist = freshDb
    .prepare('SELECT * FROM watch_history WHERE user_id = ?')
    .get(restoredUser.id);
  assert.equal(restoredHist.progress_sec, 18.5);

  const found = freshDb
    .prepare('SELECT * FROM dramas WHERE slug = ?')
    .get('custom-uploaded-drama');
  assert.ok(found);
  assert.equal(found.poster_url, 'https://pub-test.r2.dev/posters/p1.webp');

  const ep = freshDb
    .prepare('SELECT * FROM episodes WHERE drama_id = ?')
    .get(found.id);
  assert.equal(ep.video_url, 'https://pub-test.r2.dev/videos/v1.mp4');

  const signed = signR2Request({
    method: 'GET',
    accountId: 'acc1',
    accessKeyId: 'key1',
    secretAccessKey: 'sec1',
    bucket: 'kissdrama-media',
    key: '_system/catalog-snapshot.json',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  assert.ok(signed.headers.Authorization.startsWith('AWS4-HMAC-SHA256 '));
  const restoredSetting = freshDb
    .prepare("SELECT value FROM app_settings WHERE key = 'catalog_initialized'")
    .get();
  assert.equal(restoredSetting?.value, '1');

  // Empty catalog snapshot after admin cleared all dramas still restores cleanly (no re-seed)
  freshDb.exec('DELETE FROM episodes; DELETE FROM dramas;');
  const emptySnapshot = exportCatalogSnapshot(freshDb, { includeUsers: true });
  assert.equal(emptySnapshot.dramas.length, 0);
  const freshEmptyDb = initDatabase(':memory:');
  const emptyRestored = importCatalogSnapshot(freshEmptyDb, emptySnapshot);
  assert.equal(emptyRestored.restored, true);
  assert.equal(emptyRestored.dramaCount, 0);
  assert.equal(
    freshEmptyDb.prepare("SELECT value FROM app_settings WHERE key = 'catalog_initialized'").get()?.value,
    '1',
  );
  freshEmptyDb.close();
  freshDb.close();
});

test('extractTikTokUrl validates TikTok domains and resolves mocked video/photo metadata', async () => {
  assert.equal(
    extractTikTokUrl('Check this https://vt.tiktok.com/ZS12345/ out'),
    'https://vt.tiktok.com/ZS12345/',
  );
  assert.equal(extractTikTokUrl('https://127.0.0.1/admin'), null);
  assert.equal(extractTikTokUrl('https://evil.com/tiktok.com'), null);

  const mockVideoFetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          title: 'Trending Khmer Dance',
          author: {
            nickname: 'NeayNeeb Official',
            unique_id: 'neayneeb',
            avatar: '/video/avatar/neayneeb.jpg',
          },
          play: '/video/media/play/123.mp4',
          cover: '/video/cover/123.jpg',
          duration: 22,
          images: [],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const videoRes = await resolveAndImportTikTokMedia(
    'https://www.tiktok.com/@demo/video/7142393816136437018',
    null,
    { fetchImpl: mockVideoFetch },
  );
  assert.equal(videoRes.kind, 'video');
  assert.equal(videoRes.title, 'Trending Khmer Dance');
  assert.equal(videoRes.authorName, 'NeayNeeb Official');
  assert.equal(
    videoRes.authorAvatarUrl,
    'https://www.tikwm.com/video/avatar/neayneeb.jpg',
  );
  assert.equal(videoRes.videoUrl, 'https://www.tikwm.com/video/media/play/123.mp4');
  assert.equal(videoRes.thumbnailUrl, 'https://www.tikwm.com/video/cover/123.jpg');
  assert.equal(videoRes.durationSec, 22);

  const mockPhotoFetch = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        data: {
          title: 'Cute Photos',
          music: 'https://cdn.example.com/song.mp3',
          cover: 'https://cdn.example.com/c.jpg',
          images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const photoRes = await resolveAndImportTikTokMedia(
    'https://vt.tiktok.com/ZS99999/',
    null,
    { fetchImpl: mockPhotoFetch },
  );
  assert.equal(photoRes.kind, 'photo');
  assert.equal(photoRes.photoUrls.length, 2);
  assert.equal(photoRes.audioUrl, 'https://cdn.example.com/song.mp3');

  assert.deepEqual(
    parseTikTokCollectionTarget(
      'https://www.tiktok.com/search?q=%E1%9E%9F%E1%9F%92%E1%9E%9A%E1%9E%B8%E1%9E%9F%E1%9F%92%E1%9E%A2%E1%9E%B6%E1%9E%8F&t=1798878714266',
    ),
    { type: 'search', keywords: 'ស្រីស្អាត' },
  );
  assert.deepEqual(
    parseTikTokCollectionTarget('https://www.tiktok.com/@khmerstar'),
    { type: 'user', uniqueId: '@khmerstar' },
  );
  assert.deepEqual(
    parseTikTokCollectionTarget('https://www.tiktok.com/tag/cute'),
    { type: 'search', keywords: '#cute' },
  );
  assert.equal(
    parseTikTokCollectionTarget('https://www.tiktok.com/@demo/video/7142393816136437018'),
    null,
  );

  const mockCollectionFetch = async (url, opts) => {
    const bodyText = String(opts?.body || '');
    assert.ok(url.includes('/api/feed/search'));
    assert.ok(bodyText.includes('keywords='));
    return new Response(
      JSON.stringify({
        code: 0,
        data: {
          videos: [
            {
              title: 'Clip 1',
              duration: 14,
              play: 'https://cdn.example.com/v1.mp4',
              cover: 'https://cdn.example.com/c1.jpg',
              author: { nickname: 'Star 1', unique_id: 'star1' },
            },
            {
              title: 'Clip 2 Slides',
              images: ['https://cdn.example.com/p1.jpg'],
              music: 'https://cdn.example.com/m2.mp3',
              author: { nickname: 'Star 2', unique_id: 'star2' },
            },
          ],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const batchItems = await resolveTikTokCollection(
    'https://www.tiktok.com/search?q=ស្រីស្អាត&t=1798878714266',
    { count: 10, fetchImpl: mockCollectionFetch },
  );
  assert.equal(batchItems.length, 2);
  assert.equal(batchItems[0].kind, 'video');
  assert.equal(batchItems[1].kind, 'photo');
});

test('resolveAndImportWebMedia blocks private IPs and extracts HTML video & gallery photos', async () => {
  await assert.rejects(() => assertPublicUrl('http://127.0.0.1/admin'), /Private/);
  await assert.rejects(
    () => assertPublicUrl('http://169.254.169.254/latest/meta-data'),
    /Private/,
  );

  const mockLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  const videoHtml = `
    <html>
      <head>
        <meta property="og:title" content="Sample Story Title" />
        <meta property="og:description" content="Watch full clip now" />
        <meta property="og:video" content="https://cdn.example.com/story.mp4" />
        <meta property="og:image" content="https://cdn.example.com/thumb.jpg" />
      </head>
    </html>
  `;
  const parsedVideo = parseHtmlMedia(videoHtml, 'https://blog.example.com/post/1');
  assert.equal(parsedVideo.title, 'Sample Story Title');
  assert.equal(parsedVideo.videoCandidates[0], 'https://cdn.example.com/story.mp4');

  const webVideoRes = await resolveAndImportWebMedia(
    'https://blog.example.com/post/1',
    null,
    {
      lookupImpl: mockLookup,
      fetchImpl: async () =>
        new Response(videoHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
  );
  assert.equal(webVideoRes.kind, 'video');
  assert.equal(webVideoRes.videoUrl, 'https://cdn.example.com/story.mp4');
  assert.equal(webVideoRes.thumbnailUrl, 'https://cdn.example.com/thumb.jpg');
  assert.equal(webVideoRes.authorName, 'blog.example.com');

  const galleryHtml = `
    <html>
      <head>
        <title>Photo Album</title>
        <meta property="og:image" content="https://cdn.example.com/thumbs/p1.jpg" />
      </head>
      <body>
        <a href="https://gallery.example.com/georgy156" id="user_icon"><img src="https://cdn.example.com/u/georgy.jpg" /></a>
        <a href="https://gallery.example.com/georgy156" id="user_name">georgy156</a>
        <img src="/assets/favicon.svg" />
        <img src="/img/logo-vertical.png" />
        <img src="/img/bg.jpg" />
        <img class="img-front" src="https://cdn.example.com/p1.jpg" width="1080" height="720" />
        <img class="img-back" src="https://cdn.example.com/p1.jpg" width="1080" height="720" />
        <img class="img-front" data-src="https://cdn.example.com/p2.webp" width="844" height="1500" />
      </body>
    </html>
  `;
  const webPhotoRes = await resolveAndImportWebMedia(
    'https://gallery.example.com/album',
    null,
    {
      lookupImpl: mockLookup,
      fetchImpl: async () =>
        new Response(galleryHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
  );
  assert.equal(webPhotoRes.kind, 'photo');
  assert.equal(webPhotoRes.authorName, 'georgy156');
  assert.equal(webPhotoRes.sourceDomain, 'gallery.example.com');
  assert.equal(webPhotoRes.authorAvatarUrl, 'https://cdn.example.com/u/georgy.jpg');
  assert.deepEqual(webPhotoRes.photoUrls, [
    'https://cdn.example.com/p1.jpg',
    'https://cdn.example.com/p2.webp',
  ]);

  const mixedAlbumHtml = `
    <html>
      <head><title>Mixed Album</title></head>
      <body>
        <video poster="https://cdn.example.com/v1-poster.jpg">
          <source src="https://cdn.example.com/clip1.mp4" type="video/mp4" />
        </video>
        <img class="img-front" src="https://cdn.example.com/pic2.jpg" width="1080" height="1350" />
        <video>
          <source src="https://cdn.example.com/clip3.mp4" type="video/mp4" />
        </video>
      </body>
    </html>
  `;
  const webMixedRes = await resolveAndImportWebMedia(
    'https://gallery.example.com/mixed-album',
    null,
    {
      lookupImpl: mockLookup,
      fetchImpl: async () =>
        new Response(mixedAlbumHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
  );
  assert.equal(webMixedRes.kind, 'mixed');
  assert.equal(webMixedRes.videoUrl, 'https://cdn.example.com/clip1.mp4');
  assert.equal(webMixedRes.thumbnailUrl, 'https://cdn.example.com/v1-poster.jpg');
  assert.deepEqual(webMixedRes.photoUrls, [
    'https://cdn.example.com/clip1.mp4',
    'https://cdn.example.com/pic2.jpg',
    'https://cdn.example.com/clip3.mp4',
  ]);
});

test('Facebook social share preview routes return Open Graph title, description, and raster image', async () => {
  const db = initDatabase(':memory:');
  seedDatabase(db);
  db.prepare(`
    UPDATE episodes
    SET title_km = 'ឈុតក្តៅសាច់ពិសេស', caption_km = 'ចុចមើលឥឡូវនេះ ❤️', thumbnail_url = 'https://cdn.example.com/fb-cover.jpg'
    WHERE drama_id = 1 AND episode_number = 1
  `).run();

  const app = createApp(db, {
    nodeEnv: 'test',
    isProd: false,
    botToken: TEST_BOT_TOKEN,
    authSecret: TEST_AUTH_SECRET,
    webAppUrl: 'https://kissdrama-tma.onrender.com',
    adminTelegramIds: [],
    adminKey: '',
    allowDevAuth: true,
    rateLimitMax: 200,
    authRateLimitMax: 100,
    adminRateLimitMax: 100,
    clientDistDir: '',
    r2: { enabled: false },
  });

  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const res = await fetch(`${baseUrl}/s/1/1`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('property="og:title" content="ឈុតក្តៅសាច់ពិសេស"'));
    assert.ok(html.includes('property="og:image" content="https://cdn.example.com/fb-cover.jpg"'));
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
    assert.ok(!html.includes('.svg"'));

    const slugRes = await fetch(`${baseUrl}/s/1/1/clip-1`);
    assert.equal(slugRes.status, 200);
    const slugHtml = await slugRes.text();
    assert.ok(slugHtml.includes('property="og:title" content="ឈុតក្តៅសាច់ពិសេស"'));

    // Site-wide customizable Link Preview on /s when Admin sets share_title & share_image_url
    const { saveAdminPublicProfile } = await import('../src/db.js');
    saveAdminPublicProfile(db, {
      share_title: 'ចំណងជើងថ្មី Link Preview',
      share_description: 'ខ្លឹមសារកែសម្រួលថ្មី',
      share_image_url: 'https://cdn.example.com/custom-site-preview.jpg',
    });
    const siteShareRes = await fetch(`${baseUrl}/s`);
    assert.equal(siteShareRes.status, 200);
    const siteShareHtml = await siteShareRes.text();
    assert.ok(siteShareHtml.includes('property="og:title" content="ចំណងជើងថ្មី Link Preview"'));
    assert.ok(siteShareHtml.includes('property="og:description" content="ខ្លឹមសារកែសម្រួលថ្មី"'));
    assert.ok(siteShareHtml.includes('property="og:image" content="https://cdn.example.com/custom-site-preview.jpg"'));
  } finally {
    app.locals.store?.stop();
    await new Promise((r) => server.close(r));
    db.close();
  }
});
