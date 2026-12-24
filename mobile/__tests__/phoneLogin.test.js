// Phone login steps against fake Firebase and a fake server.
import { PHONE_LOGIN_PATH, createPhoneLogin, loginErrorMessage } from "../src/auth/phoneLogin";
import { cleanName, formatPhone, isSixDigitCode, toE164 } from "../src/auth/phone";

const httpError = (status, data) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

const fakeFirebase = ({ confirmResult } = {}) => {
  const calls = { numbers: [], codes: [], signOuts: 0 };
  const user = { uid: "firebase-uid" };
  return {
    calls,
    currentUser: () => user,
    idToken: async (u) => (u === user ? "firebase-id-token" : "wrong-user"),
    signInWithPhoneNumber: async (number) => {
      calls.numbers.push(number);
      return {
        confirm: async (code) => {
          calls.codes.push(code);
          return confirmResult === undefined ? { user } : confirmResult;
        },
      };
    },
    signOut: async () => {
      calls.signOuts += 1;
    },
  };
};

const fakeServer = (reply) => {
  const posts = [];
  return {
    posts,
    post: async (url, body, config) => {
      posts.push({ url, body, config });
      return reply(body);
    },
  };
};

const session = { user: { id: "u1", name: "Priya", phone: "+919876500001" }, accessToken: "a", refreshToken: "r" };

describe("phone login", () => {
  test("known number: code -> our server's session, Firebase signed out", async () => {
    const firebase = fakeFirebase();
    const http = fakeServer(async () => ({ data: session }));
    const login = createPhoneLogin({ firebaseAuth: firebase, http, deviceName: "Android" });

    await login.sendCode("+919876500001");
    const result = await login.confirmCode("123456");

    expect(firebase.calls.numbers).toEqual(["+919876500001"]);
    expect(firebase.calls.codes).toEqual(["123456"]);
    expect(result).toEqual({ session });
    expect(http.posts).toEqual([{ url: PHONE_LOGIN_PATH, body: { idToken: "firebase-id-token", name: undefined, deviceName: "Android" }, config: { skipAuth: true } }]);
    expect(firebase.calls.signOuts).toBe(1);
  });

  test("new number: asks for a name, then sends the same token with it", async () => {
    const firebase = fakeFirebase();
    const http = fakeServer(async (body) => {
      if (!body.name) throw httpError(422, { code: "NAME_REQUIRED" });
      return { data: session };
    });
    const login = createPhoneLogin({ firebaseAuth: firebase, http });

    await login.sendCode("+919876500001");
    expect(await login.confirmCode("123456")).toEqual({ needsName: true });
    expect(firebase.calls.signOuts).toBe(0);

    expect(await login.finishSignup("Priya")).toEqual({ session });
    expect(http.posts.map((p) => [p.body.idToken, p.body.name])).toEqual([
      ["firebase-id-token", undefined],
      ["firebase-id-token", "Priya"],
    ]);
  });

  test("Android auto-verification: confirm gives no credential, the current user is used", async () => {
    const firebase = fakeFirebase({ confirmResult: null });
    const http = fakeServer(async () => ({ data: session }));
    const login = createPhoneLogin({ firebaseAuth: firebase, http });
    await login.sendCode("+919876500001");
    expect(await login.confirmCode("123456")).toEqual({ session });
  });

  test("server errors are passed on", async () => {
    const http = fakeServer(async () => {
      throw httpError(403, { code: "PHONE_NOT_ALLOWED" });
    });
    const login = createPhoneLogin({ firebaseAuth: fakeFirebase(), http });
    await login.sendCode("+919876500001");
    await expect(login.confirmCode("123456")).rejects.toThrow("HTTP 403");
  });

  test("steps out of order are refused", async () => {
    const login = createPhoneLogin({ firebaseAuth: fakeFirebase(), http: fakeServer(async () => ({ data: session })) });
    await expect(login.confirmCode("123456")).rejects.toThrow();
    await expect(login.finishSignup("Priya")).rejects.toThrow();
  });
});

describe("loginErrorMessage", () => {
  test.each([
    [{ code: "auth/invalid-verification-code" }, /code isn't right/],
    [{ code: "auth/too-many-requests" }, /Too many attempts/],
    [{ code: "auth/network-request-failed" }, /internet/],
    [httpError(403, { code: "PHONE_NOT_ALLOWED" }), /Indian/],
    [httpError(503, { code: "PHONE_LOGIN_UNAVAILABLE" }), /isn't available/],
    [httpError(429, { code: "RATE_LIMITED" }), /Too many attempts/],
    [httpError(500, {}), /couldn't log you in/],
    [Object.assign(new Error("Network Error"), { request: {} }), /Can't reach/],
    [new Error("No Firebase App '[DEFAULT]' has been created - call firebase.initializeApp()"), /isn't set up/],
    [new Error("weird"), /Something went wrong/],
  ])("%#", (error, message) => {
    expect(loginErrorMessage(error)).toMatch(message);
  });
});

describe("phone helpers", () => {
  test.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["098765-43210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["(98765) 43210", "+919876543210"],
  ])("toE164(%s)", (input, expected) => {
    expect(toE164(input)).toBe(expected);
  });

  test.each(["", "12345", "98765432101", "+1 415 555 0100", "+44 7700 900123", "abcdefghij", null, 9876543210])("toE164 refuses %p", (input) => {
    expect(toE164(input)).toBeNull();
  });

  test("formatPhone", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
  });

  test("isSixDigitCode", () => {
    expect(isSixDigitCode("123456")).toBe(true);
    expect(isSixDigitCode("12345")).toBe(false);
    expect(isSixDigitCode("12345a")).toBe(false);
  });

  test("cleanName matches the server's rule", () => {
    expect(cleanName("  Priya   Sharma ")).toBe("Priya Sharma");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("x".repeat(61))).toBeNull();
  });
});
