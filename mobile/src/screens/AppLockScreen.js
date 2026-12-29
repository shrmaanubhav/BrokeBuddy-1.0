import React, { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";

import ChoosePasscode from "../components/ChoosePasscode";
import Icon from "../components/Icon";
import PasscodePad from "../components/PasscodePad";
import { Button, Card, ErrorText } from "../components/ui";
import { biometryWords, LOCK_AFTER_MS, useAppLock } from "../security/AppLockContext";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Account → App lock: change the passcode, and fingerprint / face unlock. The lock itself is always on. */
export default function AppLockScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const lock = useAppLock();
  const [step, setStep] = useState("overview"); // overview | verify | choose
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

  const verifyCurrent = async (code) => {
    setBusy(true);
    const result = await lock.check(code).catch(() => ({ ok: false, waitSeconds: 0 }));
    setBusy(false);
    if (result.ok) go("choose");
    else setError(result.waitSeconds > 0 ? `Too many wrong tries. Try again in ${result.waitSeconds} s.` : "Wrong passcode. Try again.");
  };

  const saveNew = async (code) => {
    await lock.setPasscode(code);
    setMessage("Passcode changed.");
    go("overview");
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
        {step === "verify" ? (
          <>
            <Text style={styles.stepTitle} accessibilityRole="header">
              Enter your current passcode
            </Text>
            <PasscodePad onComplete={verifyCurrent} disabled={busy} error={error} />
          </>
        ) : (
          <ChoosePasscode onChosen={saveNew} title="Choose a new passcode" />
        )}
        <Button title="Cancel" kind="ghost" onPress={() => go("overview")} disabled={busy} style={styles.cancel} />
      </ScrollView>
    );
  }

  const seconds = Math.round(LOCK_AFTER_MS / 1000);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card style={styles.status}>
        <View style={styles.statusIcon}>
          <Icon name="LockKeyhole" size={24} color={colors.success} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.statusTitle}>App lock is on</Text>
          <Text style={styles.statusText}>
            BrokeBuddy asks for your passcode when it opens, and when you come back after {seconds} seconds away. It's always on, to keep
            your money private.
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
      <Button title="Change passcode" kind="secondary" icon="SquarePen" onPress={() => go("verify")} disabled={busy} />
      <Text style={styles.note}>
        Forgot it? On the lock screen, tap "Forgot passcode?" to log out, then log in again with a code by SMS and set a new one.
      </Text>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  padContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  flex: { flex: 1 },
  status: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", marginBottom: spacing.sm },
  statusIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center" },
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
  cancel: { marginTop: spacing.md, alignSelf: "stretch" },
}));
