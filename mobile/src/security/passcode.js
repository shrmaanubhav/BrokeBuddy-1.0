import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * The app lock's passcode, in plain JavaScript (@noble/hashes): 4 digits,
 * kept only as a salted PBKDF2 hash. Storage is appLockStore.js (Android's
 * keystore, through react-native-keychain).
 */

export const PASSCODE_LENGTH = 4;

const ITERATIONS = 2_000;
export const FREE_TRIES = 5;
const BASE_WAIT_MS = 30_000;
const MAX_WAIT_MS = 15 * 60_000;

export const isValidPasscode = (code) => typeof code === "string" && new RegExp(`^\\d{${PASSCODE_LENGTH}}$`).test(code);

export const newSalt = () => {
  const bytes = new Uint8Array(16);
  const random = global.crypto?.getRandomValues;
  if (typeof random === "function") {
    random.call(global.crypto, bytes);
    return bytesToHex(bytes);
  }
  const seed = `${Date.now()}:${Math.random()}:${Math.random()}:${Math.random()}`;
  return bytesToHex(sha256(utf8ToBytes(seed))).slice(0, 32);
};

const derive = async (code, saltHex, iterations) =>
  bytesToHex(await pbkdf2Async(sha256, utf8ToBytes(code), hexToBytes(saltHex), { c: iterations, dkLen: 32 }));

/** What is stored for a new passcode: { v, salt, iterations, hash }. */
export const passcodeRecord = async (code, salt = newSalt()) => {
  if (!isValidPasscode(code)) throw new Error(`The passcode must be ${PASSCODE_LENGTH} digits.`);
  return { v: 1, salt, iterations: ITERATIONS, hash: await derive(code, salt, ITERATIONS) };
};

/** Same length strings compared without stopping at the first difference. */
const sameText = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  // Bitwise on purpose: no early exit, so the time taken doesn't hint at how much matched.
  // eslint-disable-next-line no-bitwise
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export const matchesRecord = async (record, code) =>
  !!record && isValidPasscode(code) && sameText(await derive(code, record.salt, record.iterations), record.hash);

/** How long to wait after this many wrong tries in a row: none for the first five, then 30 s, 1 min, 2 min… up to 15 min. */
export const waitAfter = (failures) =>
  failures <= FREE_TRIES ? 0 : Math.min(BASE_WAIT_MS * 2 ** Math.min(failures - FREE_TRIES - 1, 10), MAX_WAIT_MS);
