export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 100,
  message = "Too many requests. Please try again later.",
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || "unknown",
} = {}) {
  const buckets = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }, windowMs);
  cleanupTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = String(keyGenerator(req));
    const entry = buckets.get(key);

    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set("Retry-After", String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    entry.count += 1;
    return next();
  };
}

export const authRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many authentication attempts. Please try again later.",
});

export const apiRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: "Too many API requests. Please slow down and try again.",
});

export const runnerRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 10,
  message: "Too many reproduction runs requested. Please wait a moment.",
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : req.ip || req.socket?.remoteAddress || "unknown"),
});

export const aiRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: "Too many AI requests. Please wait a moment.",
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : req.ip || req.socket?.remoteAddress || "unknown"),
});
