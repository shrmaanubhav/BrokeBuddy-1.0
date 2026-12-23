import crypto from "node:crypto";

import prisma from "../lib/prisma.js";
import { generateUserToken } from "./auth.service.js";

/**
 * Mobile sessions: a short-lived access token (the same JWT the web cookie
 * holds) plus a long-lived refresh token kept in the phone's secure storage.
 *
 * - Refresh tokens are random, and only their SHA-256 hash is stored.
 * - Every refresh replaces the token with a new one in the same family.
 * - Presenting a token that was already replaced means someone copied it, so
 *   every token in that family is revoked and the phone has to log in again.
 */

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DEVICE_NAME = 100;

export class SessionError extends Error {
  constructor(message, code = "REFRESH_INVALID") {
    super(message);
    this.name = "SessionError";
    this.code = code;
  }
}

export const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const newRawToken = () => crypto.randomBytes(32).toString("base64url");

const cleanDeviceName = (deviceName) =>
  typeof deviceName === "string" && deviceName.trim() ? deviceName.trim().slice(0, MAX_DEVICE_NAME) : null;

export const createSessionService = ({
  db = prisma,
  now = () => new Date(),
  signAccessToken = (userId) => generateUserToken({ id: userId }),
} = {}) => {
  const storeRefreshToken = async (client, { userId, familyId, deviceName }) => {
    const raw = newRawToken();
    const expiresAt = new Date(now().getTime() + REFRESH_TOKEN_DAYS * DAY_MS);

    await client.refreshToken.create({
      data: { userId, familyId, tokenHash: hashToken(raw), deviceName, expiresAt },
    });

    return { raw, expiresAt };
  };

  const tokensFor = (userId, refresh) => ({
    accessToken: signAccessToken(userId),
    expiresIn: ACCESS_TOKEN_SECONDS,
    refreshToken: refresh.raw,
    refreshExpiresAt: refresh.expiresAt.toISOString(),
  });

  const revokeFamily = (client, familyId) =>
    client.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now() },
    });

  return {
    /** A new login (called once the user's identity is proven, e.g. phone OTP in M3). */
    async issue(userId, { deviceName } = {}) {
      // Tidy up this user's expired tokens; they can never be used again.
      await db.refreshToken.deleteMany({ where: { userId, expiresAt: { lt: now() } } });

      const refresh = await storeRefreshToken(db, {
        userId,
        familyId: crypto.randomUUID(),
        deviceName: cleanDeviceName(deviceName),
      });

      return tokensFor(userId, refresh);
    },

    /** Swap a refresh token for a new access + refresh pair. Throws SessionError. */
    async refresh(rawToken) {
      if (typeof rawToken !== "string" || !rawToken) {
        throw new SessionError("Missing refresh token");
      }

      const stored = await db.refreshToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });

      if (!stored || stored.revokedAt) {
        throw new SessionError("Invalid refresh token");
      }

      if (stored.usedAt) {
        await revokeFamily(db, stored.familyId);
        throw new SessionError("Refresh token was already used", "REFRESH_REUSED");
      }

      if (stored.expiresAt <= now()) {
        throw new SessionError("Refresh token expired", "REFRESH_EXPIRED");
      }

      const refresh = await db.$transaction(async (tx) => {
        // Only one request can mark the token used; a second concurrent one
        // is treated as reuse.
        const claimed = await tx.refreshToken.updateMany({
          where: { id: stored.id, usedAt: null, revokedAt: null },
          data: { usedAt: now() },
        });

        if (claimed.count !== 1) return null;

        return storeRefreshToken(tx, {
          userId: stored.userId,
          familyId: stored.familyId,
          deviceName: stored.deviceName,
        });
      });

      if (!refresh) {
        await revokeFamily(db, stored.familyId);
        throw new SessionError("Refresh token was already used", "REFRESH_REUSED");
      }

      return tokensFor(stored.userId, refresh);
    },

    /** Logout on a phone: ends that login. Unknown tokens are ignored. */
    async revoke(rawToken) {
      if (typeof rawToken !== "string" || !rawToken) return;

      const stored = await db.refreshToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
      if (stored) await revokeFamily(db, stored.familyId);
    },
  };
};

export const sessionService = createSessionService();
