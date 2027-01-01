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
  'image/svg+xml',
]);

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function sanitizeUploadParams({ filename, contentType, folder }) {
  const safeFolder = folder === 'posters' ? 'posters' : 'videos';
  const cleanType = String(contentType || '').trim().toLowerCase();

  const allowedSet =
    safeFolder === 'posters' ? ALLOWED_IMAGE_TYPES : ALLOWED_VIDEO_TYPES;
  if (!allowedSet.has(cleanType)) {
    return {
      ok: false,
      error: `Unsupported ${safeFolder} content type: ${cleanType || 'unknown'}`,
    };
  }

  const rawExt = path.extname(String(filename || '')).toLowerCase();
  const safeExt = /^\.[a-z0-9]{1,6}$/.test(rawExt)
    ? rawExt
    : safeFolder === 'posters'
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

  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const amzDate = iso; // YYYYMMDDTHHMMSSZ
  const dateStamp = iso.slice(0, 8); // YYYYMMDD

  const encodedPath = `/${encodeRfc3986(bucket)}/${key
    .split('/')
    .map(encodeRfc3986)
    .join('/')}`;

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

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');

  const uploadUrl = `https://${host}${encodedPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  const normalizedBase = publicUrl.replace(/\/+$/, '');
  const cdnPublicUrl = `${normalizedBase}/${key}`;

  return {
    uploadUrl,
    publicUrl: cdnPublicUrl,
    key,
    expiresInSec,
  };
}
