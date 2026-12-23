/**
 * Which proxies Express trusts for X-Forwarded-For, so req.ip is the real
 * client and per-IP rate limits key on people, not on nginx.
 *
 * In production nginx forwards to the container from a private address (the
 * Docker bridge), so the default trusts only loopback and private ranges. A
 * client on the internet can't add hops that count: its own address is
 * public. Override with TRUST_PROXY (any value Express accepts, e.g. "1" or
 * "false") if the setup changes.
 */
export const DEFAULT_TRUST_PROXY = "loopback, linklocal, uniquelocal";

export const trustProxySetting = (value = process.env.TRUST_PROXY) => {
  if (value === undefined || value.trim() === "") return DEFAULT_TRUST_PROXY;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
};

export const applyTrustProxy = (app, value) => {
  app.set("trust proxy", trustProxySetting(value));
  return app;
};
