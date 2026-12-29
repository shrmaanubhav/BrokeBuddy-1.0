import React, { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";

import Icon from "../components/Icon";
import PasscodePad from "../components/PasscodePad";
import { Button, Card, ErrorText } from "../components/ui";
import { biometryWords, LOCK_AFTER_MS, useAppLock } from "../security/AppLockContext";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const STEP_TITLES = {
  new: "Choose a 4-digit passcode",
  confirm: "Enter it again",
  verifyChange: "Enter your current passcode",
  verifyOff: "Enter your passcode to turn the lock off",
};

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Account → App lock: turn the passcode on or off, change it, fingerprint / face unlock. */
export default function AppLockScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const lock = useAppLock();
  const [step, setStep] = useState("overview");
  const [first, setFirst] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [biometryType, setBiometryType] = useState(undefined); // undefined while checking

  useEffect(() => {
    lock.biometryType().then(setBiometryType, () => setBiometryType(null));
  }, [lock]);

  const words = biometryWords(biometryType);
  const go = (next) => {
    setError(null);
    setStep(next);
  };
  const done = (text) => {
    setFirst(null);
    setMessage(text);
    go("overview");
  };

  const checkCurrent = async (code, onOk) => {
    setBusy(true);
    const result = await lock.check(code).catch(() => ({ ok: false, waitSeconds: 0 }));
    setBusy(false);
    if (result.ok) onOk();
    else setError(result.waitSeconds > 0 ? `Too many wrong tries. Try again in ${result.waitSeconds} s.` : "Wrong passcode. Try again.");
  };

  const onCode = async (code) => {
    setMessage(null);
    if (step === "new") {
      setFirst(code);
      go("confirm");
    } else if (step === "confirm") {
      if (code !== first) {
        setFirst(null);
        go("new");
        setError("Those didn't match. Choose a passcode again.");
        return;
      }
      setBusy(true);
      try {
        const wasOn = lock.enabled;
        await lock.setPasscode(code);
        done(wasOn ? "Passcode changed." : "App lock is on.");
      } catch {
        setError("Couldn't save the passcode. Try again.");
      }
      setBusy(false);
    } else if (step === "verifyChange") {
      await checkCurrent(code, () => go("new"));
    } else if (step === "verifyOff") {
      await checkCurrent(code, async () => {
        await lock.turnOff();
        done("App lock is off.");
      });
    }
  };

  const toggleBiometric = async (on) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await lock.setBiometric(on, { title: `Turn on ${words} unlock`, subtitle: "BrokeBuddy", cancel: "Cancel" });
      setMessage(on ? `You can now unlock with your ${words}.` : `${capitalise(words)} unlock is off.`);
    } catch {
      setError(`Couldn't turn ${words} unlock ${on ? "on" : "off"}. Try again.`);
    }
    setBusy(false);
  };

  if (step !== "overview") {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.padContent}>
        <Text style={styles.stepTitle} accessibilityRole="header">
          {STEP_TITLES[step]}
        </Text>
        {step === "new" ? <Text style={styles.stepHint}>You'll enter it each time you open BrokeBuddy.</Text> : null}
        <PasscodePad onComplete={onCode} disabled={busy} error={error} resetKey={step} />
        <Button title="Cancel" kind="ghost" onPress={() => done(null)} disabled={busy} style={styles.cancel} />
      </ScrollView>
    );
  }

  const seconds = Math.round(LOCK_AFTER_MS / 1000);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card style={styles.status}>
        <View style={[styles.statusIcon, lock.enabled && styles.statusIconOn]}>
          <Icon name="LockKeyhole" size={24} color={lock.enabled ? colors.success : colors.accent} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.statusTitle}>{lock.enabled ? "App lock is on" : "App lock is off"}</Text>
          <Text style={styles.statusText}>
            {lock.enabled
              ? `BrokeBuddy asks for your passcode when it opens, and when you come back after ${seconds} seconds away.`
              : "Ask for a passcode when BrokeBuddy opens, so no one else using your phone can see your money."}
          </Text>
        </View>
      </Card>

      <ErrorText>{error}</ErrorText>
      {message ? (
        <View style={styles.message} accessibilityLiveRegion="polite">
          <Icon name="Check" size={16} color={colors.success} />
          <Text style={styles.messageText}>{message}</Text>
        </View>
      ) : null}

      {lock.enabled ? (
        <>
          <Card style={styles.group}>
            <View style={styles.row}>
              <View style={styles.rowIcon}>
                <Icon name="Fingerprint" size={18} color={colors.accent} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>Unlock with {biometryType ? words : "fingerprint or face"}</Text>
                <Text style={styles.rowDetail}>
                  {biometryType === null
                    ? "Set up a fingerprint or face unlock in your phone's settings to use it here."
                    : "Instead of typing the passcode. The passcode still works."}
                </Text>
              </View>
              <Switch
                value={lock.biometric}
                onValueChange={toggleBiometric}
                disabled={busy || !biometryType}
                accessibilityLabel={`Unlock with ${words}`}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor={colors.primaryText}
              />
            </View>
          </Card>
          <Button title="Change passcode" kind="secondary" icon="SquarePen" onPress={() => go("verifyChange")} disabled={busy} />
          <Button title="Turn off app lock" kind="secondary" onPress={() => go("verifyOff")} disabled={busy} />
          <Text style={styles.note}>
            Forgot it? On the lock screen, tap "Forgot passcode?" to log out and log in again with a code by SMS. The lock is only on
            this phone, and logging out turns it off.
          </Text>
        </>
      ) : (
        <Button title="Set a passcode" icon="LockKeyhole" onPress={() => go("new")} />
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  padContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  flex: { flex: 1 },
  status: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", marginBottom: spacing.sm },
  statusIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  statusIconOn: { backgroundColor: colors.successSoft },
  statusTitle: { color: colors.text, fontFamily: font.bold, fontSize: 17, marginBottom: 4 },
  statusText: { color: colors.muted, fontFamily: font.regular, fontSize: 13.5, lineHeight: 19 },
  message: { flexDirection: "row", gap: 8, backgroundColor: colors.successSoft, borderRadius: radius.md, padding: 12, marginBottom: spacing.md },
  messageText: { flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 13.5, lineHeight: 19 },
  group: { padding: 0, overflow: "hidden", marginBottom: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.md, paddingVertical: 14 },
  rowIcon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  rowTitle: { color: colors.text, fontFamily: font.semibold, fontSize: 15.5 },
  rowDetail: { color: colors.muted, fontFamily: font.regular, fontSize: 12.5, marginTop: 1, lineHeight: 17 },
  note: { color: colors.muted, fontFamily: font.regular, fontSize: 13, lineHeight: 19, marginTop: spacing.md },
  stepTitle: { color: colors.text, fontFamily: font.extrabold, fontSize: 22, textAlign: "center" },
  stepHint: { color: colors.muted, fontFamily: font.regular, fontSize: 14, marginTop: 6, textAlign: "center" },
  cancel: { marginTop: spacing.md, alignSelf: "stretch" },
}));
