// The login session against a fake server: tokens, refresh on expiry,
// one refresh at a time, logout. No phone or network needed.
import { LoggedOutError, REFRESH_PATH, REVOKE_PATH, createSession } from "../src/api/session";

/** A tiny axios stand-in with interceptors and a scripted server. */
const fakeHttp = (server) => {
  const requestHandlers = [];
  const errorHandlers = [];
  const sent = [];

  const http = {
    interceptors: {
      request: { use: (fn) => requestHandlers.push(fn) },
      response: { use: (_ok, fn) => errorHandlers.push(fn) },
    },
    async request(config) {
      let cfg = { headers: {}, ...config };
      for (const fn of requestHandlers) cfg = fn(cfg);
      sent.push(cfg);
      try {
        return await server(cfg);
      } catch (error) {
        error.config = cfg;
        let result = Promise.reject(error);
        for (const fn of errorHandlers) result = result.catch(fn);
        return result;
      }
    },
    get: (url, config = {}) => http.request({ ...config, method: "get", url }),
    post: (url, data, config = {}) => http.request({ ...config, method: "post", url, data }),
  };
  return { http, sent };
};

const httpError = (status, data) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

const memoryStore = (initial = null) => {
  let value = initial;
  return { get: async () => value, set: async (v) => (value = v), clear: async () => (value = null), peek: () => value };
};

describe("session", () => {
  test("start keeps the refresh token in secure storage and sends the access token", async () => {
    const store = memoryStore();
    const { http, sent } = fakeHttp(async () => ({ data: { ok: true } }));
    const session = createSession({ http, tokenStore: store });

    await session.start({ accessToken: "access-1", refreshToken: "refresh-1" });
    await http.get("/api/budgets");

    expect(store.peek()).toBe("refresh-1");
    expect(sent[0].headers.Authorization).toBe("Bearer access-1");
  });

  test("an expired access token is refreshed once and the request retried", async () => {
    const store = memoryStore("refresh-1");
    let calls = 0;
    const { http, sent } = fakeHttp(async (cfg) => {
      if (cfg.url === REFRESH_PATH) {
        expect(cfg.data).toEqual({ refreshToken: "refresh-1" });
        expect(cfg.headers.Authorization).toBeUndefined();
        return { data: { accessToken: "access-2", refreshToken: "refresh-2" } };
      }
      calls += 1;
      if (cfg.headers.Authorization !== "Bearer access-2") throw httpError(403, { code: "TOKEN_EXPIRED" });
      return { data: { budgets: [] } };
    });
    const session = createSession({ http, tokenStore: store });
    await session.start({ accessToken: "access-1", refreshToken: "refresh-1" });

    const res = await http.get("/api/budgets");
    expect(res.data).toEqual({ budgets: [] });
    expect(calls).toBe(2);
    expect(store.peek()).toBe("refresh-2");
    expect(sent.filter((c) => c.url === REFRESH_PATH)).toHaveLength(1);
  });

  test("several expired requests at once share one refresh (a reused refresh token would end the login)", async () => {
    const store = memoryStore("refresh-1");
    let refreshes = 0;
    const { http } = fakeHttp(async (cfg) => {
      if (cfg.url === REFRESH_PATH) {
        refreshes += 1;
        await new Promise((r) => setTimeout(r, 10));
        return { data: { accessToken: "access-2", refreshToken: "refresh-2" } };
      }
      if (cfg.headers.Authorization !== "Bearer access-2") throw httpError(403, { code: "TOKEN_EXPIRED" });
      return { data: cfg.url };
    });
    const session = createSession({ http, tokenStore: store });
    await session.start({ accessToken: "access-1", refreshToken: "refresh-1" });

    const results = await Promise.all(["/a", "/b", "/c"].map((url) => http.get(url)));
    expect(results.map((r) => r.data)).toEqual(["/a", "/b", "/c"]);
    expect(refreshes).toBe(1);
  });

  test("a refused refresh logs the user out", async () => {
    const store = memoryStore("refresh-1");
    const onLoggedOut = jest.fn();
    const { http } = fakeHttp(async (cfg) => {
      if (cfg.url === REFRESH_PATH) throw httpError(401, { code: "REFRESH_REUSED" });
      throw httpError(403, { code: "TOKEN_EXPIRED" });
    });
    const session = createSession({ http, tokenStore: store, onLoggedOut });
    await session.start({ accessToken: "a", refreshToken: "refresh-1" });

    await expect(http.get("/api/budgets")).rejects.toBeInstanceOf(LoggedOutError);
    expect(store.peek()).toBeNull();
    expect(onLoggedOut).toHaveBeenCalledTimes(1);
    expect(session.hasAccessToken()).toBe(false);
  });

  test("no network during refresh keeps the login", async () => {
    const store = memoryStore("refresh-1");
    const onLoggedOut = jest.fn();
    const { http } = fakeHttp(async (cfg) => {
      if (cfg.url === REFRESH_PATH) throw Object.assign(new Error("Network Error"), { request: {} });
      throw httpError(403, { code: "TOKEN_EXPIRED" });
    });
    createSession({ http, tokenStore: store, onLoggedOut });

    await expect(http.get("/x")).rejects.toThrow("Network Error");
    expect(store.peek()).toBe("refresh-1");
    expect(onLoggedOut).not.toHaveBeenCalled();
  });

  test("other errors are passed through without a refresh", async () => {
    const { http, sent } = fakeHttp(async () => {
      throw httpError(403, { code: "TOKEN_INVALID" });
    });
    createSession({ http, tokenStore: memoryStore("r") });
    await expect(http.get("/x")).rejects.toThrow("HTTP 403");
    expect(sent.some((c) => c.url === REFRESH_PATH)).toBe(false);
  });

  test("a retried request that is still refused doesn't loop", async () => {
    let refreshes = 0;
    const { http } = fakeHttp(async (cfg) => {
      if (cfg.url === REFRESH_PATH) {
        refreshes += 1;
        return { data: { accessToken: "a2", refreshToken: "r2" } };
      }
      throw httpError(403, { code: "TOKEN_EXPIRED" });
    });
    createSession({ http, tokenStore: memoryStore("r1") });
    await expect(http.get("/x")).rejects.toThrow("HTTP 403");
    expect(refreshes).toBe(1);
  });

  describe("restore on app start", () => {
    test("no saved login -> logged out, no request", async () => {
      const { http, sent } = fakeHttp(async () => ({ data: {} }));
      expect(await createSession({ http, tokenStore: memoryStore() }).restore()).toBe(false);
      expect(sent).toHaveLength(0);
    });

    test("saved login -> refreshed, logged in", async () => {
      const store = memoryStore("r1");
      const { http } = fakeHttp(async () => ({ data: { accessToken: "a2", refreshToken: "r2" } }));
      const session = createSession({ http, tokenStore: store });
      expect(await session.restore()).toBe(true);
      expect(session.hasAccessToken()).toBe(true);
      expect(store.peek()).toBe("r2");
    });

    test("saved login the server refuses -> logged out", async () => {
      const { http } = fakeHttp(async () => {
        throw httpError(401, { code: "REFRESH_EXPIRED" });
      });
      expect(await createSession({ http, tokenStore: memoryStore("r1") }).restore()).toBe(false);
    });

    test("saved login while offline -> still logged in", async () => {
      const { http } = fakeHttp(async () => {
        throw Object.assign(new Error("Network Error"), { request: {} });
      });
      expect(await createSession({ http, tokenStore: memoryStore("r1") }).restore()).toBe(true);
    });
  });

  test("logout clears the phone and ends the login on the server", async () => {
    const store = memoryStore();
    const { http, sent } = fakeHttp(async () => ({ data: {} }));
    const session = createSession({ http, tokenStore: store });
    await session.start({ accessToken: "a", refreshToken: "r1" });

    await session.logout();
    expect(store.peek()).toBeNull();
    expect(session.hasAccessToken()).toBe(false);
    const revoke = sent.find((c) => c.url === REVOKE_PATH);
    expect(revoke.data).toEqual({ refreshToken: "r1" });
    expect(revoke.headers.Authorization).toBeUndefined();
  });

  test("logout works offline too", async () => {
    const store = memoryStore();
    const { http } = fakeHttp(async () => {
      throw new Error("Network Error");
    });
    const session = createSession({ http, tokenStore: store });
    await session.start({ accessToken: "a", refreshToken: "r1" }).catch(() => {});
    await expect(session.logout()).resolves.toBeUndefined();
    expect(store.peek()).toBeNull();
  });
});
