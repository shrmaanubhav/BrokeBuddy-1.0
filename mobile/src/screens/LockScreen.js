import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Image, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthContext";
import PasscodePad from "../components/PasscodePad";
import { biometryWords, useAppLock } from "../security/AppLockContext";
import { FREE_TRIES } from "../security/passcode";
import { font, spacing } from "../theme";
import { makeStyles } from "../ThemeContext";

const LOGO = require("../assets/logo.png");

const waitText = (seconds) =>
  seconds >= 60 ? `Too many wrong tries. Try again in ${Math.ceil(seconds / 60)} min.` : `Too many wrong tries. Try again in ${seconds} s.`;

/**
 * Covers the app while it is locked: the passcode pad, and fingerprint / face
 * unlock if the user turned it on (offered straight away).
 */
export default function LockScreen() {
  const styles = useStyles();
  const { user, logout } = useAuth();
  const lock = useAppLock();
  const [error, setError] = useState(null);
  const [wait, setWait] = useState(0);
  const [checking, setChecking] = useState(false);
  const [biometryType, setBiometryType] = useState(null);
  const asked = useRef(false);

  // Back does nothing here: the app stays locked.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  // A pause started before the app was closed still counts.
  useEffect(() => {
    lock.waitSeconds().then(setWait, () => {});
  }, [lock]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const words = biometryWords(biometryType);
  const tryBiometric = useCallback(() => {
    lock.unlockWithBiometric({ title: "Unlock BrokeBuddy", cancel: "Use passcode" });
  }, [lock]);

  useEffect(() => {
    if (!lock.biometric) return;
    lock.biometryType().then(setBiometryType, () => {});
    if (!asked.current) {
      asked.current = true;
      tryBiometric();
    }
  }, [lock, tryBiometric]);

  const submit = async (code) => {
    setChecking(true);
    const result = await lock.verify(code).catch(() => ({ ok: false, waitSeconds: 0, failed: true }));
    setChecking(false);
    if (result.ok) return;
    if (result.waitSeconds > 0) {
      setWait(result.waitSeconds);
      setError(null);
    } else if (result.failed) {
      setError("Couldn't check the passcode. Try again.");
    } else {
      const left = FREE_TRIES - (result.failures ?? 0);
      setError(left > 0 && left <= 2 ? `Wrong passcode. ${left} ${left === 1 ? "try" : "tries"} left before a wait.` : "Wrong passcode. Try again.");
    }
  };

  const forgot = () =>
    Alert.alert(
      "Forgot your passcode?",
      "Log out, then log in again with a code by SMS. That also turns the app lock off, and you can set a new passcode. Your data stays in your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Log out", style: "destructive", onPress: () => logout() },
      ]
    );

  const firstName = user?.name?.split(" ")[0];

  // Someone else on this phone: log this account out, so they can log in with their own number (by SMS code).
  const notYou = () =>
    Alert.alert(
      firstName ? `Not ${firstName}?` : "Use another number?",
      `This logs ${firstName ? `${firstName}'s account` : "this account"} out on this phone, so you can log in with your own number. Nothing in the account is deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Use another number", style: "destructive", onPress: () => logout() },
      ]
    );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <View style={styles.top}>
        <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors accessible={false} />
        <Text style={styles.title} accessibilityRole="header">
          {firstName ? `Welcome back, ${firstName}` : "BrokeBuddy is locked"}
        </Text>
        <Text style={styles.subtitle}>{lock.biometric ? `Enter your passcode or use your ${words}.` : "Enter your passcode."}</Text>
      </View>

      <PasscodePad
        onComplete={submit}
        disabled={checking || wait > 0}
        error={wait > 0 ? waitText(wait) : error}
        extraKey={lock.biometric ? { icon: "Fingerprint", label: `Unlock with ${words}`, onPress: tryBiometric } : null}
      />

      <View style={styles.links}>
        <Pressable onPress={forgot} accessibilityRole="button" style={styles.link} hitSlop={12}>
          <Text style={styles.linkText}>Forgot passcode?</Text>
        </Pressable>
        <Pressable onPress={notYou} accessibilityRole="button" style={styles.link} hitSlop={12}>
          <Text style={styles.linkText}>Not you? Use another number</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  top: { alignItems: "center", marginBottom: spacing.md },
  logo: { width: 64, height: 65, borderRadius: 18, marginBottom: spacing.md },
  title: { color: colors.text, fontFamily: font.extrabold, fontSize: 24, letterSpacing: -0.4, textAlign: "center" },
  subtitle: { color: colors.muted, fontFamily: font.regular, fontSize: 15, marginTop: 6, textAlign: "center" },
  links: { marginTop: spacing.md, alignItems: "center", gap: 2 },
  link: { padding: spacing.sm },
  linkText: { color: colors.accent, fontFamily: font.semibold, fontSize: 15 },
}));
