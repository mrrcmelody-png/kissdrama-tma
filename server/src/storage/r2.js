import crypto from 'node:crypto';
import path from 'node:path';

const ALLOWED_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
]);

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);

const ALLOWED_COMMENT_MEDIA_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/aac',
]);

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeBucketPath(bucket, key) {
  return `/${encodeRfc3986(bucket)}/${key
    .split('/')
    .map(encodeRfc3986)
    .join('/')}`;
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function deriveSigningKey(secretAccessKey, dateStamp, region = 'auto', service = 's3') {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

export function sanitizeUploadParams({ filename, contentType, folder }) {
  const safeFolder =
    folder === 'posters'
      ? 'posters'
      : folder === 'comments'
        ? 'comments'
        : 'videos';
  const cleanType = String(contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  const allowedSet =
    safeFolder === 'posters'
      ? ALLOWED_IMAGE_TYPES
      : safeFolder === 'comments'
        ? ALLOWED_COMMENT_MEDIA_TYPES
        : ALLOWED_VIDEO_TYPES;
  if (!allowedSet.has(cleanType)) {
    return {
      ok: false,
      error: `Unsupported ${safeFolder} content type: ${cleanType || 'unknown'}`,
    };
  }

  const rawExt = path.extname(String(filename || '')).toLowerCase();
  const safeExt = /^\.[a-z0-9]{1,6}$/.test(rawExt)
    ? rawExt
    : cleanType.startsWith('audio/')
      ? '.webm'
      : safeFolder === 'posters' || cleanType.startsWith('image/')
        ? '.webp'
        : '.mp4';

  const uniquePart = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const key = `${safeFolder}/${uniquePart}${safeExt}`;
  return { ok: true, key, contentType: cleanType };
}

/**
 * Generate an AWS SigV4 presigned PUT URL for Cloudflare R2 S3-compatible API.
 */
export function createR2PresignedPutUrl({
  accountId,
  accessKeyId,
  secretAccessKey,
  bucket,
  publicUrl,
  key,
  expiresInSec = 900,
  now = new Date(),
}) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';

  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const encodedPath = encodeBucketPath(bucket, key);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const queryParams = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresInSec)],
    ['X-Amz-SignedHeaders', 'host'],
  ].sort(([a], [b]) => a.localeCompare(b));

  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalRequest = [
    'PUT',
    encodedPath,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');

  const uploadUrl = `https://${host}${encodedPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  const normalizedBase = publicUrl.replace(/\/+$/, '');

  return {
    uploadUrl,
    publicUrl: `${normalizedBase}/${key}`,
    key,
    expiresInSec,
  };
}

/**
 * Sign server-to-R2 S3 request headers (GET / PUT / DELETE).
 */
export function signR2Request({
  method,
  accountId,
  accessKeyId,
  secretAccessKey,
  bucket,
  key,
  body = '',
  contentType,
  now = new Date(),
}) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const encodedPath = encodeBucketPath(bucket, key);
  const payloadHash = sha256Hex(body);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    encodedPath,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');

  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  return {
    url: `https://${host}${encodedPath}`,
    headers,
  };
}

export async function putR2BinaryObject(r2Config, key, buffer, contentType) {
  const { url, headers } = signR2Request({
    method: 'PUT',
    accountId: r2Config.accountId,
    accessKeyId: r2Config.accessKeyId,
    secretAccessKey: r2Config.secretAccessKey,
    bucket: r2Config.bucket,
    key,
    body: buffer,
    contentType,
  });

  const res = await fetch(url, { method: 'PUT', headers, body: buffer });
  if (!res.ok) {
    throw new Error(`R2 PUT ${key} failed: HTTP ${res.status}`);
  }
  const normalizedBase = r2Config.publicUrl.replace(/\/+$/, '');
  return `${normalizedBase}/${key}`;
}

export async function putR2JsonObject(r2Config, key, data) {
  const body = JSON.stringify(data);
  const { url, headers } = signR2Request({
    method: 'PUT',
    accountId: r2Config.accountId,
    accessKeyId: r2Config.accessKeyId,
    secretAccessKey: r2Config.secretAccessKey,
    bucket: r2Config.bucket,
    key,
    body,
    contentType: 'application/json',
  });

  const res = await fetch(url, { method: 'PUT', headers, body });
  if (!res.ok) {
    throw new Error(`R2 PUT ${key} failed: HTTP ${res.status}`);
  }
}

export async function getR2JsonObject(r2Config, key) {
  const { url, headers } = signR2Request({
    method: 'GET',
    accountId: r2Config.accountId,
    accessKeyId: r2Config.accessKeyId,
    secretAccessKey: r2Config.secretAccessKey,
    bucket: r2Config.bucket,
    key,
  });

  const res = await fetch(url, { method: 'GET', headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`R2 GET ${key} failed: HTTP ${res.status}`);
  }
  return res.json();
}

export async function deleteR2ObjectByUrl(r2Config, fileUrl) {
  if (!r2Config?.enabled || !fileUrl || !r2Config.publicUrl) return false;
  const base = r2Config.publicUrl.replace(/\/+$/, '');
  if (!fileUrl.startsWith(`${base}/`)) return false;

  const key = decodeURIComponent(fileUrl.slice(base.length + 1));
  if (!key || key.startsWith('_system/')) return false;

  const { url, headers } = signR2Request({
    method: 'DELETE',
    accountId: r2Config.accountId,
    accessKeyId: r2Config.accessKeyId,
    secretAccessKey: r2Config.secretAccessKey,
    bucket: r2Config.bucket,
    key,
  });

  const res = await fetch(url, { method: 'DELETE', headers });
  return res.ok || res.status === 404;
}
