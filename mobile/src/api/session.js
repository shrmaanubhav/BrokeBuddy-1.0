/**
 * The app's login session with the BrokeBuddy server.
 *
 * - The access token (1 hour) lives only in memory.
 * - The refresh token lives in secure storage (Android Keystore, via
 *   tokenStore), so the app stays logged in across restarts.
 * - When the server says TOKEN_EXPIRED, the session refreshes once and the
 *   request is retried. Several requests failing at the same moment share
 *   one refresh: the server treats a reused refresh token as stolen and
 *   ends the login, so two refreshes in parallel must never happen.
 * - If the refresh is refused, the user is logged out.
 *
 * Plain JS with its dependencies passed in, so it is tested without a phone.
 */

export const REFRESH_PATH = "/api/auth/token/refresh";
export const REVOKE_PATH = "/api/auth/token/revoke";

export class LoggedOutError extends Error {
  constructor(message = "Please log in again") {
    super(message);
    this.name = "LoggedOutError";
  }
}

const isExpiredAccess = (error) =>
  error?.response?.status === 403 && error.response.data?.code === "TOKEN_EXPIRED";

/**
 * @param {object} deps
 * @param {object} deps.http - axios instance for the server (no interceptors of its own)
 * @param {object} deps.tokenStore - { get(), set(token), clear() } for the refresh token
 * @param {() => void} [deps.onLoggedOut] - called when the session ends without the user asking
 */
export const createSession = ({ http, tokenStore, onLoggedOut = () => {} }) => {
  let accessToken = null;
  let refreshing = null;

  const save = async ({ accessToken: access, refreshToken }) => {
    accessToken = access;
    await tokenStore.set(refreshToken);
  };

  const clear = async () => {
    accessToken = null;
    await tokenStore.clear();
  };

  /** Swap the stored refresh token for a new pair. One at a time. */
  const refresh = () => {
    if (!refreshing) {
      refreshing = (async () => {
        const refreshToken = await tokenStore.get();
        if (!refreshToken) throw new LoggedOutError();

        try {
          const { data } = await http.post(REFRESH_PATH, { refreshToken }, { skipAuth: true });
          await save(data);
          return data.accessToken;
        } catch (error) {
          // 401: the server refused this login (expired, revoked or reused).
          // Anything else (no network, server down) keeps the session for later.
          if (error?.response?.status === 401) {
            await clear();
            onLoggedOut();
            throw new LoggedOutError();
          }
          throw error;
        }
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  };

  // Attach the access token to every request.
  http.interceptors.request.use((config) => {
    if (!config.skipAuth && accessToken) {
      config.headers = { ...(config.headers ?? {}), Authorization: `Bearer ${accessToken}` };
    }
    return config;
  });

  // On an expired access token: refresh once, then retry the request.
  http.interceptors.response.use(undefined, async (error) => {
    const config = error?.config;
    if (!config || config.skipAuth || config._retried || !isExpiredAccess(error)) {
      throw error;
    }

    const token = await refresh();
    return http.request({
      ...config,
      _retried: true,
      headers: { ...(config.headers ?? {}), Authorization: `Bearer ${token}` },
    });
  });

  return {
    http,

    /** After phone login: the server's { accessToken, refreshToken, ... }. */
    start: save,

    /**
     * On app start: is there a saved login? Gets a fresh access token.
     * Returns true when logged in. Without network, a saved login still
     * counts: requests will refresh once the server can be reached.
     */
    async restore() {
      if (!(await tokenStore.get())) return false;
      try {
        await refresh();
        return true;
      } catch (error) {
        if (error instanceof LoggedOutError) return false;
        return true;
      }
    },

    /** The user pressed Log out: end the login on the server too. */
    async logout() {
      const refreshToken = await tokenStore.get();
      await clear();
      if (refreshToken) {
        // Best effort: the phone is logged out either way.
        await http.post(REVOKE_PATH, { refreshToken }, { skipAuth: true }).catch(() => {});
      }
    },

    hasAccessToken: () => Boolean(accessToken),
  };
};
