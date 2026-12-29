import prisma from "../lib/prisma.js";
import { firebaseVerifier } from "./firebaseToken.service.js";
import { sessionService } from "./session.service.js";

/**
 * Mobile login: Firebase proved the phone number; find or create the
 * BrokeBuddy account for it and start a session.
 *
 * Phone accounts are separate from Google (web) accounts: nothing here looks
 * at email or googleId, and no account is ever merged.
 */

export const MAX_NAME_LENGTH = 60;

export class PhoneLoginError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "PhoneLoginError";
    this.code = code;
  }
}

/** A usable display name, or null. */
export const cleanName = (name) => {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().replace(/\s+/g, " ");
  return trimmed && trimmed.length <= MAX_NAME_LENGTH ? trimmed : null;
};

const USER_FIELDS = { id: true, name: true, phone: true };

export const createPhoneAuthService = ({
  db = prisma,
  verifier = firebaseVerifier,
  sessions = sessionService,
} = {}) => ({
  /**
   * { idToken, name?, deviceName? } -> { user, isNewUser, ...tokens }.
   * A new number needs a name: without one this throws NAME_REQUIRED and the
   * app asks for it, then sends the same idToken again with the name.
   */
  async login({ idToken, name, deviceName } = {}) {
    const { phone } = await verifier.verify(idToken);

    let user = await db.user.findUnique({ where: { phone }, select: USER_FIELDS });
    let isNewUser = false;

    if (!user) {
      const displayName = cleanName(name);
      if (!displayName) {
        throw new PhoneLoginError("Please tell us your name to finish signing up", "NAME_REQUIRED");
      }

      try {
        user = await db.user.create({ data: { name: displayName, phone }, select: USER_FIELDS });
        isNewUser = true;
      } catch (error) {
        // Two signups for the same number at once: the other one won.
        if (error?.code !== "P2002") throw error;
        user = await db.user.findUnique({ where: { phone }, select: USER_FIELDS });
        if (!user) throw error;
      }
    }

    const tokens = await sessions.issue(user.id, { deviceName });
    return { user, isNewUser, ...tokens };
  },
});

export const phoneAuthService = createPhoneAuthService();
