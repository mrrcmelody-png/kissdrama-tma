import crypto from 'node:crypto';

const DEFAULT_MAX_AGE_SEC = 86400; // 24 hours
const SESSION_TTL_SEC = 7 * 24 * 3600; // 7 days

/**
 * Verify Telegram WebApp initData using official HMAC-SHA256 derivation:
 * secret_key = HMAC_SHA256("WebAppData", bot_token)
 * hash = HMAC_SHA256(secret_key, data_check_string)
 *
 * @param {string} initData
 * @param {string} botToken
 * @param {number} [maxAgeSec]
 * @param {number} [nowSec]
 */
export function verifyTelegramInitData(
  initData,
  botToken,
  maxAgeSec = DEFAULT_MAX_AGE_SEC,
  nowSec = Math.floor(Date.now() / 1000),
) {
  if (!initData || typeof initData !== 'string') {
    return { ok: false, reason: 'missing_init_data' };
  }
  if (!botToken || typeof botToken !== 'string') {
    return { ok: false, reason: 'bot_token_unconfigured' };
  }

  const params = new URLSearchParams(initData);
  const providedHash = params.get('hash');
  if (!providedHash || !/^[0-9a-f]{64}$/i.test(providedHash)) {
    return { ok: false, reason: 'invalid_hash_format' };
  }

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push([key, value]);
  }
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();
  const computedHashHex = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const providedBuf = Buffer.from(providedHash.toLowerCase(), 'hex');
  const computedBuf = Buffer.from(computedHashHex, 'hex');
  if (
    providedBuf.length !== computedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, computedBuf)
  ) {
    return { ok: false, reason: 'signature_mismatch' };
  }

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, reason: 'invalid_auth_date' };
  }
  if (nowSec - authDate > maxAgeSec || authDate - nowSec > 300) {
    return { ok: false, reason: 'expired_init_data' };
  }

  let tgUser = null;
  const rawUser = params.get('user');
  if (rawUser) {
    try {
      tgUser = JSON.parse(rawUser);
    } catch {
      return { ok: false, reason: 'invalid_user_json' };
    }
  }

  if (!tgUser || !tgUser.id) {
    return { ok: false, reason: 'missing_user' };
  }

  return {
    ok: true,
    authDate,
    user: {
      telegram_id: String(tgUser.id),
      username: tgUser.username || null,
      first_name: tgUser.first_name || 'Telegram User',
      last_name: tgUser.last_name || null,
      photo_url: tgUser.photo_url || null,
      language_code: tgUser.language_code || 'km',
    },
  };
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

/**
 * Create a signed HMAC-SHA256 session token for API requests.
 */
export function signSessionToken(payload, secret, ttlSec = SESSION_TTL_SEC) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'KDT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + ttlSec,
    }),
  );
  const signingInput = `${header}.${body}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

/**
 * Verify and decode a signed session token.
 */
export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, body, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(base64UrlDecode(body));
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.exp || decoded.exp < now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}
