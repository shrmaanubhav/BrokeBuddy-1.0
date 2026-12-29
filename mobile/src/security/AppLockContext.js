import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { appLockStore } from "./appLockStore";

/** Locks again after this long away from the app (opening it always locks). */
export const LOCK_AFTER_MS = 30_000;

/** Whether coming back after `awayMs` should lock. */
export const shouldLockAfter = (awayMs) => awayMs >= LOCK_AFTER_MS;

/**
 * What covers the app for a logged-in user: null (nothing), "wait" (the lock
 * setting is still being read; show a blank screen, not the app), "setup"
 * (no passcode yet: one is required) or "lock".
 */
export const lockCover = ({ signedIn, ready, enabled, locked }) => {
  if (!signedIn) return null;
  if (!ready) return "wait";
  if (!enabled) return "setup";
  return locked ? "lock" : null;
};

/**
 * The app lock, required for every logged-in account: { ready, enabled,
 * biometric, locked, ... }. The app opens locked and locks again after
 * LOCK_AFTER_MS in the background. It belongs to this phone's login: logging
 * out (or "Forgot passcode?") removes it, and the next login sets a new one.
 */
const AppLockContext = createContext(null);

export const AppLockProvider = ({ children, store = appLockStore }) => {
  const { status } = useAuth();
  const [lock, setLock] = useState({ ready: false, enabled: false, biometric: false });
  const [locked, setLocked] = useState(true);
  const awayAt = useRef(null);

  useEffect(() => {
    store.load().then(
      (saved) => {
        setLock({ ready: true, ...saved });
        setLocked(saved.enabled);
      },
      () => {
        setLock({ ready: true, enabled: false, biometric: false });
        setLocked(false);
      }
    );
  }, [store]);

  // A lock belongs to the logged-in account on this phone.
  useEffect(() => {
    if (status === "loggedOut" && lock.ready && lock.enabled) {
      store.clear().finally(() => {
        setLock({ ready: true, enabled: false, biometric: false });
        setLocked(false);
      });
    }
  }, [status, lock.ready, lock.enabled, store]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") awayAt.current = Date.now();
      else if (next === "active" && awayAt.current != null) {
        if (lock.enabled && shouldLockAfter(Date.now() - awayAt.current)) setLocked(true);
        awayAt.current = null;
      }
    });
    return () => subscription.remove();
  }, [lock.enabled]);

  const verify = useCallback(
    async (code) => {
      const result = await store.verify(code);
      if (result.ok) setLocked(false);
      return result;
    },
    [store]
  );

  const unlockWithBiometric = useCallback(
    async (prompt) => {
      const ok = await store.unlockWithBiometric(prompt);
      if (ok) setLocked(false);
      return ok;
    },
    [store]
  );

  /** Checks a passcode without changing whether the app is locked (for settings). */
  const check = useCallback((code) => store.verify(code), [store]);

  const setPasscode = useCallback(
    async (code) => {
      await store.setPasscode(code);
      setLock((current) => ({ ...current, enabled: true }));
      setLocked(false);
    },
    [store]
  );

  const setBiometric = useCallback(
    async (on, prompt) => {
      await store.setBiometric(on, prompt);
      setLock((current) => ({ ...current, biometric: on }));
    },
    [store]
  );

  const value = useMemo(
    () => ({
      ...lock,
      locked: lock.enabled && locked,
      verify,
      check,
      unlockWithBiometric,
      setPasscode,
      setBiometric,
      waitSeconds: () => store.waitSeconds(),
      biometryType: () => store.biometryType(),
    }),
    [lock, locked, verify, check, unlockWithBiometric, setPasscode, setBiometric, store]
  );

  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
};

export const useAppLock = () => {
  const value = useContext(AppLockContext);
  if (!value) throw new Error("useAppLock must be used inside AppLockProvider");
  return value;
};

/** "fingerprint", "face" or "fingerprint or face", for labels. */
export const biometryWords = (type) => ({ Fingerprint: "fingerprint", Face: "face", Iris: "iris" }[type] ?? "fingerprint or face");
