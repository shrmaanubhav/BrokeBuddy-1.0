/**
 * Phone login in three steps:
 *   1. sendCode(phone)        Firebase texts a 6-digit code.
 *   2. confirmCode(code)      Firebase checks it; we send its ID token to our
 *                             server, which returns our own tokens. A new
 *                             number gets { needsName: true }.
 *   3. finishSignup(name)     Same ID token again, now with a name.
 * Firebase is only used to prove the number. Once our server has answered,
 * the Firebase sign-in is ended: our server's tokens are the only session.
 *
 * `firebaseAuth` (see firebase.js) and `http` are passed in so this can be
 * tested.
 */

export const PHONE_LOGIN_PATH = "/api/auth/phone/firebase";

const FIREBASE_MESSAGES = {
  "auth/invalid-phone-number": "That phone number doesn't look right.",
  "auth/too-many-requests": "Too many attempts. Please wait a while and try again.",
  "auth/quota-exceeded": "We can't send codes right now. Please try again later.",
  "auth/invalid-verification-code": "That code isn't right. Please check it and try again.",
  "auth/code-expired": "That code has expired. Please ask for a new one.",
  "auth/session-expired": "That code has expired. Please ask for a new one.",
  "auth/network-request-failed": "No internet connection. Please check it and try again.",
};

const SERVER_MESSAGES = {
  PHONE_NOT_ALLOWED: "Only Indian (+91) mobile numbers can sign in for now.",
  PHONE_LOGIN_UNAVAILABLE: "Phone login isn't available right now. Please try again later.",
  PHONE_TOKEN_EXPIRED: "That took too long. Please ask for a new code.",
  RATE_LIMITED: "Too many attempts. Please wait a few minutes and try again.",
};

export const loginErrorMessage = (error) => {
  const serverCode = error?.response?.data?.code;
  if (serverCode && SERVER_MESSAGES[serverCode]) return SERVER_MESSAGES[serverCode];
  if (error?.code && FIREBASE_MESSAGES[error.code]) return FIREBASE_MESSAGES[error.code];
  // A build made without android/app/google-services.json.
  if (/No Firebase App/i.test(error?.message ?? "")) return "Phone login isn't set up in this version of the app.";
  if (error?.response) return "We couldn't log you in. Please try again.";
  if (error?.request || error?.message === "Network Error") return "Can't reach BrokeBuddy. Please check your internet connection.";
  return "Something went wrong. Please try again.";
};

export const createPhoneLogin = ({ firebaseAuth, http, deviceName = null }) => {
  let confirmation = null;
  let pendingIdToken = null;

  const exchange = async (idToken, name) => {
    try {
      const { data } = await http.post(PHONE_LOGIN_PATH, { idToken, name, deviceName }, { skipAuth: true });
      pendingIdToken = null;
      await firebaseAuth.signOut().catch(() => {});
      return { session: data };
    } catch (error) {
      if (error?.response?.status === 422 && error.response.data?.code === "NAME_REQUIRED") {
        pendingIdToken = idToken;
        return { needsName: true };
      }
      throw error;
    }
  };

  return {
    async sendCode(e164) {
      confirmation = await firebaseAuth.signInWithPhoneNumber(e164);
    },

    async confirmCode(code) {
      if (!confirmation) throw new Error("Ask for a code first");
      const credential = await confirmation.confirm(code);
      // Android can verify the SMS by itself, in which case confirm() can
      // resolve without a credential: the signed-in user is current.
      const user = credential?.user ?? firebaseAuth.currentUser();
      if (!user) throw Object.assign(new Error("Code not accepted"), { code: "auth/invalid-verification-code" });
      return exchange(await firebaseAuth.idToken(user), undefined);
    },

    async finishSignup(name) {
      if (!pendingIdToken) throw new Error("Confirm the code first");
      return exchange(pendingIdToken, name);
    },
  };
};
