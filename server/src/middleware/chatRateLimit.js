/**
 * Per-user limits on chat requests. Each request is a Groq call, so this caps
 * what one account (or a script using its cookie) can spend.
 *
 * Counts are kept in memory: right for the single Express container this runs
 * in. They reset when the server restarts, and would need a shared store
 * (e.g. Redis) if the server ever ran as several instances.
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const CHAT_LIMITS = [
  {
    name: "minute",
    windowMs: MINUTE_MS,
    max: 20,
    message: "You're sending messages too quickly. Please wait a moment and try again.",
  },
  {
    name: "day",
    windowMs: DAY_MS,
    max: 300,
    message: "You've reached the daily limit for BUD. Please try again tomorrow.",
  },
];

/**
 * Fixed-window counters per user and limit. A request is counted against
 * every limit only when all of them allow it, so a refused request doesn't
 * use up the daily allowance.
 */
export const createRateLimiter = ({
  limits = CHAT_LIMITS,
  now = () => Date.now(),
  keyOf = (req) => req.user?.id,
  maxKeys = 10_000,
} = {}) => {
  // key -> { [limitName]: { start, count } }
  const counters = new Map();

  const prune = (time) => {
    for (const [key, windows] of counters) {
      const active = limits.some(({ name, windowMs }) => windows[name] && time - windows[name].start < windowMs);
      if (!active) counters.delete(key);
    }
  };

  const middleware = (req, res, next) => {
    const key = keyOf(req);

    // Only authenticated routes use this; without a user there's nothing to key on.
    if (!key) {
      return next();
    }

    const time = now();

    if (!counters.has(key) && counters.size >= maxKeys) {
      prune(time);
    }

    const windows = counters.get(key) ?? {};

    for (const { name, windowMs } of limits) {
      const current = windows[name];
      if (!current || time - current.start >= windowMs) {
        windows[name] = { start: time, count: 0 };
      }
    }

    const exceeded = limits.find(({ name, max }) => windows[name].count >= max);

    if (exceeded) {
      counters.set(key, windows);

      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windows[exceeded.name].start + exceeded.windowMs - time) / 1000)
      );

      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        message: exceeded.message,
        code: "RATE_LIMITED",
        limit: exceeded.name,
        retryAfterSeconds,
      });
    }

    for (const { name } of limits) {
      windows[name].count += 1;
    }
    counters.set(key, windows);

    return next();
  };

  middleware.size = () => counters.size;

  return middleware;
};

export const chatRateLimit = createRateLimiter();
