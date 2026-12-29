import { isValidPasscode, matchesRecord, newSalt, passcodeRecord, waitAfter, FREE_TRIES } from "../src/security/passcode";
import { createAppLockStore } from "../src/security/appLockStore";
import { shouldLockAfter, LOCK_AFTER_MS, biometryWords, lockCover } from "../src/security/AppLockContext";

jest.mock("../src/auth/AuthContext", () => ({ useAuth: () => ({ status: "loggedIn" }) }));

// An in-memory keychain: items by service; biometric items need `biometricOk`.
const mockKeychain = { items: new Map(), biometricOk: true, prompts: [] };
jest.mock("react-native-keychain", () => ({
  STORAGE_TYPE: { AES_GCM_NO_AUTH: "KeystoreAESGCM_NoAuth", AES_GCM: "KeystoreAESGCM" },
  ACCESS_CONTROL: { BIOMETRY_ANY: "BiometryAny" },
  setGenericPassword: async (username, password, options) => {
    if (options.accessControl) mockKeychain.prompts.push(options.authenticationPrompt);
    mockKeychain.items.set(options.service, { username, password, accessControl: options.accessControl, storage: options.storage });
    return { service: options.service };
  },
  getGenericPassword: async ({ service, authenticationPrompt }) => {
    const item = mockKeychain.items.get(service);
    if (!item) return false;
    if (item.accessControl) {
      mockKeychain.prompts.push(authenticationPrompt);
      if (!mockKeychain.biometricOk) throw new Error("E_AUTH_CANCELED");
    }
    return { username: item.username, password: item.password };
  },
  resetGenericPassword: async ({ service }) => mockKeychain.items.delete(service),
  getSupportedBiometryType: async () => "Fingerprint",
}));

beforeEach(() => {
  mockKeychain.items.clear();
  mockKeychain.biometricOk = true;
  mockKeychain.prompts = [];
});

describe("passcode", () => {
  it("accepts exactly 4 digits", () => {
    expect(isValidPasscode("0427")).toBe(true);
    for (const bad of ["042", "04271", "04a7", " 0427", "", null, 427]) expect(isValidPasscode(bad)).toBe(false);
  });

  it("stores a salted hash, never the digits, and matches only the same code", async () => {
    const record = await passcodeRecord("0427", "00112233445566778899aabbccddeeff");
    expect(JSON.stringify(record)).not.toContain("0427");
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(matchesRecord(record, "0427")).resolves.toBe(true);
    await expect(matchesRecord(record, "0428")).resolves.toBe(false);
    await expect(matchesRecord(record, "")).resolves.toBe(false);
    await expect(passcodeRecord("12")).rejects.toThrow("4 digits");
  });

  it("the same code with another salt gives another hash", async () => {
    const a = await passcodeRecord("1111", newSalt());
    const b = await passcodeRecord("1111", newSalt());
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });

  it("waits only after five wrong tries, then longer each time, at most 15 minutes", () => {
    expect([1, 2, 3, 4, 5].map(waitAfter)).toEqual([0, 0, 0, 0, 0]);
    expect(FREE_TRIES).toBe(5);
    expect(waitAfter(6)).toBe(30_000);
    expect(waitAfter(7)).toBe(60_000);
    expect(waitAfter(8)).toBe(120_000);
    expect(waitAfter(30)).toBe(15 * 60_000);
  });
});

describe("appLockStore", () => {
  let time;
  const store = () => createAppLockStore({ now: () => time });
  beforeEach(() => {
    time = 1_000_000;
  });

  it("is off until a passcode is set", async () => {
    await expect(store().load()).resolves.toEqual({ enabled: false, biometric: false });
    await store().setPasscode("2580");
    await expect(store().load()).resolves.toEqual({ enabled: true, biometric: false });
    expect(mockKeychain.items.get("app.brokebuddy.applock.passcode").password).not.toContain("2580");
  });

  it("counts wrong tries across restarts and pauses after five", async () => {
    await store().setPasscode("2580");
    for (let i = 1; i <= 5; i += 1) {
      await expect(store().verify("0000")).resolves.toEqual({ ok: false, waitSeconds: 0, failures: i });
    }
    await expect(store().verify("0000")).resolves.toEqual({ ok: false, waitSeconds: 30, failures: 6 });

    // Even the right code waits; a fresh store (app reopened) still knows.
    time += 10_000;
    await expect(store().verify("2580")).resolves.toEqual({ ok: false, waitSeconds: 20, failures: 6 });
    await expect(store().waitSeconds()).resolves.toBe(20);

    time += 20_000;
    await expect(store().verify("2580")).resolves.toEqual({ ok: true, waitSeconds: 0, failures: 0 });
    await expect(store().verify("1111")).resolves.toMatchObject({ failures: 1, waitSeconds: 0 });
  });

  it("fingerprint unlock reads a key behind biometric access control", async () => {
    await store().setPasscode("2580");
    await store().setBiometric(true, { title: "Turn on fingerprint unlock" });
    expect(mockKeychain.items.get("app.brokebuddy.applock.biometric").accessControl).toBe("BiometryAny");
    await expect(store().load()).resolves.toEqual({ enabled: true, biometric: true });

    await expect(store().unlockWithBiometric({ title: "Unlock BrokeBuddy" })).resolves.toBe(true);
    expect(mockKeychain.prompts).toEqual([{ title: "Turn on fingerprint unlock" }, { title: "Unlock BrokeBuddy" }]);

    mockKeychain.biometricOk = false; // cancelled, or "Use passcode"
    await expect(store().unlockWithBiometric({ title: "x" })).resolves.toBe(false);

    await store().setBiometric(false);
    expect(mockKeychain.items.has("app.brokebuddy.applock.biometric")).toBe(false);
    await expect(store().unlockWithBiometric({ title: "x" })).resolves.toBe(false);
  });

  it("changing the passcode keeps fingerprint unlock and resets the tries", async () => {
    await store().setPasscode("2580");
    await store().setBiometric(true);
    await store().verify("0000");
    await store().setPasscode("1397");
    await expect(store().load()).resolves.toEqual({ enabled: true, biometric: true });
    await expect(store().verify("2580")).resolves.toMatchObject({ ok: false, failures: 1 });
    await expect(store().verify("1397")).resolves.toMatchObject({ ok: true });
  });

  it("turning it off forgets everything", async () => {
    await store().setPasscode("2580");
    await store().setBiometric(true);
    await store().clear();
    expect(mockKeychain.items.size).toBe(0);
    await expect(store().load()).resolves.toEqual({ enabled: false, biometric: false });
  });
});

describe("when to lock", () => {
  it("locks again after 30 seconds away", () => {
    expect(LOCK_AFTER_MS).toBe(30_000);
    expect(shouldLockAfter(29_999)).toBe(false);
    expect(shouldLockAfter(30_000)).toBe(true);
  });

  it("a passcode is required once logged in", () => {
    const signedIn = true;
    expect(lockCover({ signedIn: false, ready: false, enabled: false, locked: true })).toBe(null);
    expect(lockCover({ signedIn, ready: false, enabled: false, locked: true })).toBe("wait");
    expect(lockCover({ signedIn, ready: true, enabled: false, locked: false })).toBe("setup");
    expect(lockCover({ signedIn, ready: true, enabled: true, locked: true })).toBe("lock");
    expect(lockCover({ signedIn, ready: true, enabled: true, locked: false })).toBe(null);
  });

  it("names the unlock kind", () => {
    expect(biometryWords("Fingerprint")).toBe("fingerprint");
    expect(biometryWords("Face")).toBe("face");
    expect(biometryWords(null)).toBe("fingerprint or face");
  });
});
