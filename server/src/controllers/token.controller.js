import { SessionError, sessionService } from "../services/session.service.js";

const MAX_TOKEN_LENGTH = 200;

const refreshTokenFrom = (body) => {
  const token = body?.refreshToken;
  return typeof token === "string" && token.length > 0 && token.length <= MAX_TOKEN_LENGTH ? token : null;
};

/** POST /api/auth/token/refresh { refreshToken } -> a new token pair. */
export const createRefreshHandler = (sessions = sessionService) => async (req, res) => {
  const token = refreshTokenFrom(req.body);
  if (!token) {
    return res.status(400).json({ msg: "refreshToken is required", code: "BAD_REQUEST" });
  }

  try {
    return res.status(200).json(await sessions.refresh(token));
  } catch (err) {
    if (err instanceof SessionError) {
      // Every failure means "log in again"; the code is for the app's logs.
      return res.status(401).json({ msg: "Please log in again", code: err.code });
    }
    console.error(err);
    return res.status(500).json({ msg: "Server error" });
  }
};

/** POST /api/auth/token/revoke { refreshToken } -> 204, whether or not it existed. */
export const createRevokeHandler = (sessions = sessionService) => async (req, res) => {
  const token = refreshTokenFrom(req.body);
  if (!token) {
    return res.status(400).json({ msg: "refreshToken is required", code: "BAD_REQUEST" });
  }

  try {
    await sessions.revoke(token);
    return res.status(204).end();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ msg: "Server error" });
  }
};

export const refreshTokens = createRefreshHandler();
export const revokeTokens = createRevokeHandler();
