import * as Keychain from "react-native-keychain";

import { matchesRecord, passcodeRecord, waitAfter } from "./passcode";

/**
 * Where the app lock keeps its data: react-native-keychain, i.e. encrypted
 * with a key in Android's keystore, in this app's private storage.
 *
 * - "passcode": the passcode's salted hash (passcode.js), never the digits.
 * - "state": wrong tries in a row, when tries may start again, and whether
 *   fingerprint / face unlock is on. Kept here, not in memory, so closing the
 *   app doesn't reset the count.
 * - "biometric": a random value saved behind fingerprint / face access
 *   control. Reading it shows Android's prompt, and succeeds only when the
 *   user is recognised; that read is the biometric unlock.
 */

const SERVICE = {
  passcode: "app.brokebuddy.applock.passcode",
  state: "app.brokebuddy.applock.state",
  biometric: "app.brokebuddy.applock.biometric",
};
const PLAIN = { storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH };

const readJson = async (service) => {
  try {
    const item = await Keychain.getGenericPassword({ service });
    return item ? JSON.parse(item.password) : null;
  } catch {
    return null;
  }
};
const writeJson = (service, value) => Keychain.setGenericPassword("applock", JSON.stringify(value), { service, ...PLAIN });

const readState = async () => ({ failures: 0, waitUntil: 0, biometric: false, ...(await readJson(SERVICE.state)) });

export const createAppLockStore = ({ now = () => Date.now() } = {}) => ({
  /** { enabled, biometric } */
  async load() {
    const [record, state] = await Promise.all([readJson(SERVICE.passcode), readState()]);
    return { enabled: !!record, biometric: !!record && state.biometric };
  },

  async setPasscode(code) {
    const record = await passcodeRecord(code);
    const { biometric } = await readState();
    await writeJson(SERVICE.passcode, record);
    await writeJson(SERVICE.state, { failures: 0, waitUntil: 0, biometric });
  },

  /** { ok, waitSeconds, failures }: waitSeconds > 0 while tries are paused; failures = wrong tries in a row. */
  async verify(code) {
    const [record, state] = await Promise.all([readJson(SERVICE.passcode), readState()]);
    if (!record) return { ok: false, waitSeconds: 0, failures: 0 };
    const time = now();
    if (state.waitUntil > time) return { ok: false, waitSeconds: Math.ceil((state.waitUntil - time) / 1000), failures: state.failures };

    if (await matchesRecord(record, code)) {
      await writeJson(SERVICE.state, { ...state, failures: 0, waitUntil: 0 });
      return { ok: true, waitSeconds: 0, failures: 0 };
    }
    const failures = state.failures + 1;
    const wait = waitAfter(failures);
    await writeJson(SERVICE.state, { ...state, failures, waitUntil: wait ? time + wait : 0 });
    return { ok: false, waitSeconds: Math.ceil(wait / 1000), failures };
  },

  /** Seconds until tries may start again (0 if they may now). */
  async waitSeconds() {
    const { waitUntil } = await readState();
    return Math.max(0, Math.ceil((waitUntil - now()) / 1000));
  },

  /** Turns the lock off: forgets the passcode, the tries and the fingerprint setting. */
  async clear() {
    await Promise.all(Object.values(SERVICE).map((service) => Keychain.resetGenericPassword({ service }).catch(() => false)));
  },

  /** "Fingerprint", "Face", "Iris", or null when the phone has none set up. */
  async biometryType() {
    try {
      return (await Keychain.getSupportedBiometryType()) ?? null;
    } catch {
      return null;
    }
  },

  /** Turning it on shows Android's prompt too (saving the key needs the user); `prompt` words it. */
  async setBiometric(on, prompt) {
    const state = await readState();
    if (on) {
      const secret = `${now()}:${Math.random()}`;
      await Keychain.setGenericPassword("applock", secret, {
        service: SERVICE.biometric,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
        storage: Keychain.STORAGE_TYPE.AES_GCM,
        authenticationPrompt: prompt,
      });
    } else {
      await Keychain.resetGenericPassword({ service: SERVICE.biometric }).catch(() => false);
    }
    await writeJson(SERVICE.state, { ...state, biometric: on });
  },

  /**
   * Android's fingerprint / face prompt. true once the user is recognised;
   * false if they cancel, pick the passcode instead, or it isn't available.
   */
  async unlockWithBiometric(prompt) {
    try {
      const item = await Keychain.getGenericPassword({
        service: SERVICE.biometric,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
        authenticationPrompt: prompt,
      });
      if (!item) return false;
      const state = await readState();
      await writeJson(SERVICE.state, { ...state, failures: 0, waitUntil: 0 });
      return true;
    } catch {
      return false;
    }
  },
});

export const appLockStore = createAppLockStore();
