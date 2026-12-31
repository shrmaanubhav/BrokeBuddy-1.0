import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";

import { API_URL } from "../config";
import { createSession } from "../api/session";
import { tokenStore } from "../api/tokenStore";
import { createPhoneLogin } from "./phoneLogin";
import { firebaseAuth } from "./firebase";
import { inbox } from "../sms/inbox";

// A different account could log in next on this phone: it must opt in to SMS import itself.
const resetSmsImport = () => inbox.setState({ enabled: false, lastSyncedAt: 0, lastCheckedAt: 0 }).catch(() => {});

/**
 * Login state for the whole app: "loading" (reading the saved login),
 * "loggedOut" or "loggedIn". Screens get the server client from here.
 */
const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [status, setStatus] = useState("loading");
  const [user, setUser] = useState(null);
  // A new account sees Bank SMS import once, so it learns the feature exists.
  const [smsIntroPending, setSmsIntroPending] = useState(false);

  const session = useMemo(
    () =>
      createSession({
        http: axios.create({ baseURL: API_URL, timeout: 20000 }),
        tokenStore,
        onLoggedOut: () => {
          resetSmsImport();
          setSmsIntroPending(false);
          setUser(null);
          setStatus("loggedOut");
        },
      }),
    []
  );

  const loadProfile = useCallback(async () => {
    try {
      const { data } = await session.http.get("/api/profile/me");
      setUser(data?.user ?? data);
    } catch {
      // Shown from the last login until the server can be reached.
    }
  }, [session]);

  useEffect(() => {
    session.restore().then((loggedIn) => {
      setStatus(loggedIn ? "loggedIn" : "loggedOut");
      if (loggedIn) loadProfile();
    });
  }, [session, loadProfile]);

  const phoneLogin = useRef(null);
  const newPhoneLogin = useCallback(() => {
    phoneLogin.current = createPhoneLogin({ firebaseAuth, http: session.http, deviceName: "Android" });
    return phoneLogin.current;
  }, [session]);

  /** After confirmCode/finishSignup returned { session }; newAccount after finishSignup. */
  const completeLogin = useCallback(
    async (data, { newAccount = false } = {}) => {
      await session.start(data);
      setUser(data.user);
      setSmsIntroPending(newAccount);
      setStatus("loggedIn");
    },
    [session]
  );
  const smsIntroShown = useCallback(() => setSmsIntroPending(false), []);

  const logout = useCallback(async () => {
    await resetSmsImport();
    await session.logout();
    setSmsIntroPending(false);
    setUser(null);
    setStatus("loggedOut");
  }, [session]);

  /*
   * Deletes the account and all its data on the server, then logs this phone
   * out.
   */
  const deleteAccount = useCallback(async () => {
    await session.http.delete("/api/profile/account");
    await logout();
  }, [session, logout]);

  const value = useMemo(
    () => ({
      status,
      user,
      api: session.http,
      newPhoneLogin,
      phoneLogin,
      completeLogin,
      logout,
      deleteAccount,
      reloadProfile: loadProfile,
      smsIntroPending,
      smsIntroShown,
    }),
    [status, user, session, newPhoneLogin, completeLogin, logout, deleteAccount, loadProfile, smsIntroPending, smsIntroShown]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
};
