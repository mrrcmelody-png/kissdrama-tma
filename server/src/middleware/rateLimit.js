/**
 * Lightweight fixed-window per-IP rate limiter with bounded memory.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 120,
  maxTrackedIps = 10_000,
  message = 'Too many requests, please slow down.',
} = {}) {
  const hits = new Map(); // ip -> { count, resetAt }

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits.entries()) {
      if (entry.resetAt <= now) hits.delete(ip);
    }
  }, Math.max(15_000, windowMs));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();

    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= now) {
      if (!entry && hits.size >= maxTrackedIps) {
        const firstKey = hits.keys().next().value;
        if (firstKey !== undefined) hits.delete(firstKey);
      }
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message,
        retryAfterSec,
      });
    }

    return next();
  };
}
