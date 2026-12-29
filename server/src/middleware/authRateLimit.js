import { createRateLimiter } from "./chatRateLimit.js";

/**
 * Per-IP limits on the login routes. Nobody is logged in yet, so the client's
 * address is the only key. The limits are generous because many people can
 * share one address (a college or office network). They exist to stop
 * scripts, not to slow down real logins.
 *
 * req.ip is the real client only when "trust proxy" is set (see
 * lib/trustProxy.js); production sits behind nginx.
 */
export const AUTH_LIMITS = [
  {
    name: "quarterHour",
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: "Too many login attempts. Please wait a few minutes and try again.",
  },
];

export const createAuthRateLimit = (options = {}) =>
  createRateLimiter({ limits: AUTH_LIMITS, keyOf: (req) => req.ip, ...options });

export const authRateLimit = createAuthRateLimit();

/**
 * Token refresh and revoke. Each phone refreshes about once an hour, and many
 * phones can share one mobile-network address, so this is looser than login.
 */
export const TOKEN_LIMITS = [
  {
    name: "quarterHour",
    windowMs: 15 * 60 * 1000,
    max: 300,
    message: "Too many requests. Please wait a few minutes and try again.",
  },
];

export const tokenRateLimit = createAuthRateLimit({ limits: TOKEN_LIMITS });
