import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";

import { AUTH_LIMITS, createAuthRateLimit } from "../src/middleware/authRateLimit.js";
import { DEFAULT_TRUST_PROXY, applyTrustProxy, trustProxySetting } from "../src/lib/trustProxy.js";

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });

const urlOf = (server, path) => `http://127.0.0.1:${server.address().port}${path}`;

describe("trustProxySetting", () => {
  test("defaults to private and loopback hops only", () => {
    assert.equal(trustProxySetting(undefined), DEFAULT_TRUST_PROXY);
    assert.equal(trustProxySetting(""), DEFAULT_TRUST_PROXY);
  });

  test("TRUST_PROXY values are passed on as Express expects them", () => {
    assert.equal(trustProxySetting("true"), true);
    assert.equal(trustProxySetting("false"), false);
    assert.equal(trustProxySetting("1"), 1);
    assert.equal(trustProxySetting("10.0.0.0/8"), "10.0.0.0/8");
  });
});

describe("req.ip behind a trusted proxy", () => {
  let server;

  before(async () => {
    const app = applyTrustProxy(express());
    app.get("/ip", (req, res) => res.json({ ip: req.ip }));
    server = await listen(app);
  });

  after(() => server.close());

  const ipFor = async (forwardedFor) => {
    const headers = forwardedFor ? { "x-forwarded-for": forwardedFor } : {};
    const res = await fetch(urlOf(server, "/ip"), { headers });
    return (await res.json()).ip;
  };

  test("nginx's X-Forwarded-For gives the real client", async () => {
    assert.equal(await ipFor("203.0.113.7"), "203.0.113.7");
  });

  test("an address a client adds itself is ignored: the last public hop wins", async () => {
    // nginx appends the address it saw; anything before it came from the client.
    assert.equal(await ipFor("198.51.100.1, 203.0.113.7"), "203.0.113.7");
  });

  test("without the header, the connecting address is used", async () => {
    assert.match(await ipFor(null), /127\.0\.0\.1$/);
  });
});

describe("authRateLimit", () => {
  test("limits per IP, so one address can't use up another's logins", () => {
    const limit = createAuthRateLimit();
    const max = AUTH_LIMITS[0].max;
    const call = (ip) => {
      let passed = false;
      const res = {
        statusCode: 200,
        set() {},
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(body) {
          this.body = body;
          return this;
        },
      };
      limit({ ip }, res, () => (passed = true));
      return { passed, res };
    };

    for (let i = 0; i < max; i += 1) assert.ok(call("203.0.113.7").passed);

    const refused = call("203.0.113.7");
    assert.equal(refused.passed, false);
    assert.equal(refused.res.statusCode, 429);
    assert.equal(refused.res.body.code, "RATE_LIMITED");

    assert.ok(call("198.51.100.1").passed);
  });
});

describe("Google login routes are rate limited", () => {
  let server;

  before(async () => {
    // passport-google-oauth20 refuses to load without these.
    process.env.GOOGLE_CLIENT_ID ??= "test-client-id";
    process.env.GOOGLE_CLIENT_SECRET ??= "test-client-secret";
    process.env.GOOGLE_CALLBACK_URL ??= "http://127.0.0.1/api/auth/google/callback";

    const { default: passport } = await import("../src/config/passport.js");
    const { default: authRoutes } = await import("../src/routes/auth.routes.js");

    const app = applyTrustProxy(express());
    app.use(passport.initialize());
    app.use("/api/auth", authRoutes);
    server = await listen(app);
  });

  after(() => server.close());

  test(`/google redirects to Google ${AUTH_LIMITS[0].max} times, then answers 429`, async () => {
    const get = () =>
      fetch(urlOf(server, "/api/auth/google"), {
        redirect: "manual",
        headers: { "x-forwarded-for": "192.0.2.50" },
      });

    for (let i = 0; i < AUTH_LIMITS[0].max; i += 1) {
      const res = await get();
      assert.equal(res.status, 302);
      assert.match(res.headers.get("location"), /^https:\/\/accounts\.google\.com\//);
    }

    const refused = await get();
    assert.equal(refused.status, 429);
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
    assert.equal((await refused.json()).code, "RATE_LIMITED");
  });

  test("a different client is still let through", async () => {
    const res = await fetch(urlOf(server, "/api/auth/google"), {
      redirect: "manual",
      headers: { "x-forwarded-for": "192.0.2.51" },
    });
    assert.equal(res.status, 302);
  });

  test("/checkAuth is not login-limited (the web calls it on every page load)", async () => {
    for (let i = 0; i < AUTH_LIMITS[0].max + 5; i += 1) {
      const res = await fetch(urlOf(server, "/api/auth/checkAuth"), {
        headers: { "x-forwarded-for": "192.0.2.52" },
      });
      assert.equal(res.status, 401);
    }
  });
});
