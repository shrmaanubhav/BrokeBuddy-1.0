import { shouldShowSmsIntro } from "../src/sms/smsIntro";

// `cover` is lockCover's answer: "wait" (loading), "setup" (choosing the passcode), "lock", or null.
describe("shouldShowSmsIntro", () => {
  test("shows once the new account's passcode is set and nothing covers the app", () => {
    expect(shouldShowSmsIntro({ pending: true, supported: true, cover: null })).toBe(true);
  });

  test("waits while the lock is loading, the passcode is being set, or the app is locked", () => {
    for (const cover of ["wait", "setup", "lock"]) {
      expect(shouldShowSmsIntro({ pending: true, supported: true, cover })).toBe(false);
    }
  });

  test("not for an existing account logging in, nor on phones that can't read SMS", () => {
    expect(shouldShowSmsIntro({ pending: false, supported: true, cover: null })).toBe(false);
    expect(shouldShowSmsIntro({ pending: true, supported: false, cover: null })).toBe(false);
  });
});
