import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import { inbox, smsSupported } from "./inbox";
import { createSmsSync } from "./sync";

// One run at a time across the app (the import screen and the automatic sync).
let running = null;
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener(!!running));

/** Starts a run, or joins the one in progress. */
export const runSmsSync = (api) => {
  if (!running) {
    running = createSmsSync({ inbox, api })
      .run()
      .finally(() => {
        running = null;
        notify();
      });
    notify();
  }
  return running;
};

export const useSmsSync = () => {
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const [syncing, setSyncing] = useState(!!running);

  useEffect(() => {
    listeners.add(setSyncing);
    return () => listeners.delete(setSyncing);
  }, []);

  const syncNow = useCallback(() => runSmsSync(api), [api]);
  return { api, syncing, syncNow };
};

export const AUTO_SYNC_EVERY_MS = 15 * 60 * 1000;

/**
 * While logged in: import new bank SMS when the app opens or comes back to
 * the foreground, at most every 15 minutes, only if the user turned SMS
 * import on and the permission is still granted. Failures wait for next time.
 */
export const useSmsAutoSync = () => {
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);

  useEffect(() => {
    if (!smsSupported()) return undefined;
    let lastRun = 0;
    const maybeSync = async () => {
      if (Date.now() - lastRun < AUTO_SYNC_EVERY_MS) return;
      try {
        const [{ enabled }, allowed] = await Promise.all([inbox.getState(), inbox.hasPermission()]);
        // Only a real run starts the 15 minutes, so turning import on isn't held back.
        if (!enabled || !allowed) return;
        lastRun = Date.now();
        await runSmsSync(api);
      } catch {
        lastRun = 0; // e.g. offline: try again on the next foreground
      }
    };
    maybeSync();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && maybeSync());
    return () => subscription.remove();
  }, [api]);
};
