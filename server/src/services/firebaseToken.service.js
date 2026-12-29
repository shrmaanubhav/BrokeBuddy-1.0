import jwt from "jsonwebtoken";

/**
 * Checks a Firebase Auth ID token (what the app gets after the user enters
 * the SMS code) and returns the phone number it proves.
 *
 * Follows Firebase's rules for verifying ID tokens without the Admin SDK:
 * RS256, signed by one of Google's published certificates (matched by `kid`),
 * audience = the Firebase project id, issuer = securetoken.google.com/<id>,
 * not expired, issued and authenticated in the past, non-empty `sub`.
 * On top of that it must be a phone sign-in with an Indian number.
 *
 * Only FIREBASE_PROJECT_ID is needed: no service-account secret.
 */

export const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

// +91 and ten digits. Firebase test numbers are ten digits too.
export const PHONE_PATTERN = /^\+91\d{10}$/;

const CLOCK_SKEW_SECONDS = 60;
const MIN_REFETCH_MS = 60 * 1000;
const DEFAULT_CACHE_MS = 60 * 60 * 1000;
const MAX_TOKEN_LENGTH = 4096;

export class FirebaseTokenError extends Error {
  constructor(message, code = "PHONE_TOKEN_INVALID") {
    super(message);
    this.name = "FirebaseTokenError";
    this.code = code;
  }
}

/** Google's certificates and how long they may be cached (Cache-Control max-age). */
export const fetchGoogleCerts = async () => {
  const res = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Google certificates: HTTP ${res.status}`);

  const maxAge = /max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "");
  return {
    certs: await res.json(),
    maxAgeMs: maxAge ? Number(maxAge[1]) * 1000 : DEFAULT_CACHE_MS,
  };
};

export const createFirebaseVerifier = ({
  projectId = process.env.FIREBASE_PROJECT_ID,
  fetchCerts = fetchGoogleCerts,
  now = () => Date.now(),
} = {}) => {
  let cache = { certs: {}, expiresAt: 0, fetchedAt: 0 };

  const certFor = async (kid) => {
    const time = now();
    const stale = time >= cache.expiresAt;
    // An unknown kid can mean Google rotated keys: refetch, but not more than
    // once a minute, so made-up kids can't make us hammer Google.
    const unknown = !cache.certs[kid] && time - cache.fetchedAt >= MIN_REFETCH_MS;

    if (stale || unknown) {
      const { certs, maxAgeMs } = await fetchCerts();
      cache = { certs, expiresAt: time + maxAgeMs, fetchedAt: time };
    }

    return cache.certs[kid] ?? null;
  };

  return {
    configured: () => Boolean(projectId),

    /** { uid, phone } or throws FirebaseTokenError. */
    async verify(idToken) {
      if (!projectId) {
        throw new FirebaseTokenError("Phone login is not set up", "PHONE_LOGIN_UNAVAILABLE");
      }
      if (typeof idToken !== "string" || !idToken || idToken.length > MAX_TOKEN_LENGTH) {
        throw new FirebaseTokenError("Missing phone login token");
      }

      const decoded = jwt.decode(idToken, { complete: true });
      if (!decoded || decoded.header?.alg !== "RS256" || typeof decoded.header.kid !== "string") {
        throw new FirebaseTokenError("Invalid phone login token");
      }

      const cert = await certFor(decoded.header.kid);
      if (!cert) {
        throw new FirebaseTokenError("Invalid phone login token");
      }

      let payload;
      try {
        payload = jwt.verify(idToken, cert, {
          algorithms: ["RS256"],
          audience: projectId,
          issuer: `https://securetoken.google.com/${projectId}`,
          clockTimestamp: Math.floor(now() / 1000),
          clockTolerance: CLOCK_SKEW_SECONDS,
        });
      } catch (error) {
        throw new FirebaseTokenError(
          error.name === "TokenExpiredError" ? "Phone login token expired" : "Invalid phone login token",
          error.name === "TokenExpiredError" ? "PHONE_TOKEN_EXPIRED" : "PHONE_TOKEN_INVALID"
        );
      }

      const nowSeconds = Math.floor(now() / 1000) + CLOCK_SKEW_SECONDS;
      const validTimes =
        Number.isFinite(payload.iat) && payload.iat <= nowSeconds &&
        Number.isFinite(payload.auth_time) && payload.auth_time <= nowSeconds;

      if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128 || !validTimes) {
        throw new FirebaseTokenError("Invalid phone login token");
      }

      if (payload.firebase?.sign_in_provider !== "phone" || !PHONE_PATTERN.test(payload.phone_number ?? "")) {
        throw new FirebaseTokenError("Only Indian phone numbers can log in", "PHONE_NOT_ALLOWED");
      }

      return { uid: payload.sub, phone: payload.phone_number };
    },
  };
};

export const firebaseVerifier = createFirebaseVerifier();
