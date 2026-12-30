export function requestLogger(req, res, next) {
  if (!req.path.startsWith('/api')) return next();
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    if (res.statusCode >= 500) {
      console.error(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
    }
  });
  return next();
}

export function createRateLimiter({
  max = 30,
  windowMs = 10 * 60 * 1000,
  keyPrefix = 'rl',
  message = 'Too many requests. Please wait a moment and try again.',
} = {}) {
  const buckets = new Map();

  return function rateLimitMiddleware(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs);

    const remaining = Math.max(0, max - timestamps.length);
    const resetEpochSec = Math.ceil((now + windowMs) / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSec));

    if (timestamps.length >= max) {
      const oldest = timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - timestamps.length)));

    if (buckets.size > 500) {
      for (const [k, list] of buckets.entries()) {
        const fresh = list.filter((t) => now - t < windowMs);
        if (fresh.length === 0) buckets.delete(k);
        else buckets.set(k, fresh);
      }
    }

    return next();
  };
}

export function createAuthMiddleware(verifyAccessToken) {
  function getAuthUser(req) {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    return verifyAccessToken(token);
  }

  function requireAuth(req, res, next) {
    const user = getAuthUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    req.user = user;
    return next();
  }

  return { getAuthUser, requireAuth };
}

export function errorHandler(err, req, res, _next) {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return;
  const status = Number(err?.status) || 500;
  return res.status(status).json({
    error: err?.message || 'Internal server error.',
  });
}
