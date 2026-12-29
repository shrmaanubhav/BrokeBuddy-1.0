// Login token from a cookie (web) or an Authorization header (mobile), and
// the refresh/revoke endpoints' request handling. No database: see
// test/db/sessions.db.test.js for the real token rotation.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import { createProtectRoute, tokenFrom } from "../src/middleware/auth.middleware.js";
import { createRefreshHandler, createRevokeHandler } from "../src/controllers/token.controller.js";
import { SessionError } from "../src/services/session.service.js";
import { fakeResponse } from "./helpers.js";

const sign = (payload, options = { expiresIn: "1h" }, secret = process.env.JWT_SECRET) =>
  jwt.sign(payload, secret, options);

const fakeDb = (users) => ({
  user: { findUnique: async ({ where }) => users[where.id] ?? null },
});

const run = async (middleware, req) => {
  const res = fakeResponse();
  let nextCalled = false;
  await middleware(req, res, () => (nextCalled = true));
  return { res, nextCalled, req };
};

const quietly = async (fn) => {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
};

describe("tokenFrom", () => {
  test("the web's cookie, as before", () => {
    assert.equal(tokenFrom({ headers: {}, cookies: { token: "c" } }), "c");
    assert.equal(tokenFrom({ headers: {}, cookies: { jwt: "j" } }), "j");
  });

  test("a Bearer header", () => {
    assert.equal(tokenFrom({ headers: { authorization: "Bearer abc.def.ghi" }, cookies: {} }), "abc.def.ghi");
    assert.equal(tokenFrom({ headers: { authorization: "bearer   abc" } }), "abc");
  });

  test("a Bearer header wins over a cookie", () => {
    assert.equal(tokenFrom({ headers: { authorization: "Bearer header" }, cookies: { token: "cookie" } }), "header");
  });

  test("other Authorization schemes are ignored", () => {
    assert.equal(tokenFrom({ headers: { authorization: "Basic dXNlcjpwYXNz" }, cookies: { token: "c" } }), "c");
    assert.equal(tokenFrom({ headers: { authorization: "Bearer" }, cookies: {} }), null);
    assert.equal(tokenFrom({ headers: { authorization: "Bearer a b" }, cookies: {} }), null);
  });

  test("nothing at all", () => {
    assert.equal(tokenFrom({ headers: {} }), null);
  });
});

describe("protectRoute", () => {
  const alice = { id: "u-alice", name: "Alice", email: "alice@example.test" };
  const protect = createProtectRoute({ db: fakeDb({ [alice.id]: alice }) });

  test("the web cookie still works", async () => {
    const { nextCalled, req } = await run(protect, { headers: {}, cookies: { token: sign({ id: alice.id }) } });
    assert.ok(nextCalled);
    assert.deepEqual(req.user, alice);
  });

  test("the same token as a Bearer header works", async () => {
    const { nextCalled, req } = await run(protect, {
      headers: { authorization: `Bearer ${sign({ id: alice.id })}` },
      cookies: {},
    });
    assert.ok(nextCalled);
    assert.deepEqual(req.user, alice);
  });

  test("no token -> 401", async () => {
    const { res, nextCalled } = await run(protect, { headers: {}, cookies: {} });
    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
  });

  test("expired -> 403 with TOKEN_EXPIRED, so the app knows to refresh", async () => {
    const expired = sign({ id: alice.id, exp: Math.floor(Date.now() / 1000) - 10 }, {});
    const { res, nextCalled } = await run(protect, { headers: { authorization: `Bearer ${expired}` } });
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "TOKEN_EXPIRED");
    assert.equal(nextCalled, false);
  });

  test("signed with another secret -> 403 TOKEN_INVALID", async () => {
    const forged = sign({ id: alice.id }, { expiresIn: "1h" }, "not-the-server-secret");
    const { res, nextCalled } = await quietly(() => run(protect, { headers: { authorization: `Bearer ${forged}` } }));
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "TOKEN_INVALID");
    assert.equal(nextCalled, false);
  });

  test("an unsigned (alg none) token is refused", async () => {
    const unsigned = jwt.sign({ id: alice.id }, null, { algorithm: "none" });
    const { res, nextCalled } = await quietly(() => run(protect, { headers: { authorization: `Bearer ${unsigned}` } }));
    assert.equal(res.statusCode, 403);
    assert.equal(nextCalled, false);
  });

  test("a valid token for a deleted user -> 401", async () => {
    const { res, nextCalled } = await run(protect, { headers: { authorization: `Bearer ${sign({ id: "gone" })}` } });
    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
  });

  test("a bad Bearer token doesn't fall back to a good cookie", async () => {
    const { res, nextCalled } = await quietly(() =>
      run(protect, {
        headers: { authorization: "Bearer not-a-jwt" },
        cookies: { token: sign({ id: alice.id }) },
      })
    );
    assert.equal(res.statusCode, 403);
    assert.equal(nextCalled, false);
  });
});

describe("POST /api/auth/token/refresh handler", () => {
  const call = async (sessions, body) => {
    const res = fakeResponse();
    await createRefreshHandler(sessions)({ body }, res);
    return res;
  };

  test("returns the new pair", async () => {
    const pair = { accessToken: "a", expiresIn: 3600, refreshToken: "r2", refreshExpiresAt: "2027-02-21T00:00:00.000Z" };
    const seen = [];
    const res = await call({ refresh: async (t) => (seen.push(t), pair) }, { refreshToken: "r1" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, pair);
    assert.deepEqual(seen, ["r1"]);
  });

  for (const body of [{}, null, { refreshToken: "" }, { refreshToken: 5 }, { refreshToken: ["r"] }, { refreshToken: "x".repeat(201) }]) {
    test(`unusable body -> 400: ${JSON.stringify(body)?.slice(0, 40)}`, async () => {
      const res = await call({ refresh: async () => assert.fail("should not be called") }, body);
      assert.equal(res.statusCode, 400);
    });
  }

  test("a rejected token -> 401 with the reason code", async () => {
    const res = await call({ refresh: async () => { throw new SessionError("used", "REFRESH_REUSED"); } }, { refreshToken: "r" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, "REFRESH_REUSED");
  });

  test("other failures -> 500 without details", async () => {
    const res = await quietly(() => call({ refresh: async () => { throw new Error("db password is hunter2"); } }, { refreshToken: "r" }));
    assert.equal(res.statusCode, 500);
    assert.doesNotMatch(JSON.stringify(res.body), /hunter2/);
  });
});

describe("POST /api/auth/token/revoke handler", () => {
  test("204 and the token is revoked", async () => {
    const seen = [];
    const res = fakeResponse();
    await createRevokeHandler({ revoke: async (t) => seen.push(t) })({ body: { refreshToken: "r" } }, res);
    assert.equal(res.statusCode, 204);
    assert.deepEqual(seen, ["r"]);
  });

  test("missing token -> 400", async () => {
    const res = fakeResponse();
    await createRevokeHandler({ revoke: async () => assert.fail("should not be called") })({ body: {} }, res);
    assert.equal(res.statusCode, 400);
  });
});
