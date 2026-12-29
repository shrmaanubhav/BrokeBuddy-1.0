import React, { useEffect, useState } from "react";
import { BackHandler, Image, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import ChoosePasscode from "../components/ChoosePasscode";
import Icon from "../components/Icon";
import { Button, ErrorText } from "../components/ui";
import { biometryWords, useAppLock } from "../security/AppLockContext";
import { font, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const LOGO = require("../assets/logo.png");

/**
 * Shown after login until the account has a passcode on this phone: the app
 * lock is required. Choose a passcode, then (if the phone has one set up)
 * turn on fingerprint / face unlock or skip it.
 */
export default function SetupLockScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const lock = useAppLock();
  const [code, setCode] = useState(null);
  const [biometryType, setBiometryType] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    lock.biometryType().then(setBiometryType, () => setBiometryType(null));
  }, [lock]);

  const words = biometryWords(biometryType);

  // Saving the passcode turns the lock on, which closes this screen.
  const finish = async (withBiometric) => {
    setBusy(true);
    setError(null);
    try {
      if (withBiometric) {
        try {
          // Before the passcode, so that saving it keeps this setting.
          await lock.setBiometric(true, { title: `Turn on ${words} unlock`, subtitle: "BrokeBuddy", cancel: "Cancel" });
        } catch {
          // Cancelled or unavailable: carry on with the passcode alone.
        }
      }
      await lock.setPasscode(code);
    } catch {
      setError("Couldn't save the passcode. Try again.");
      setCode(null);
      setBusy(false);
    }
  };

  const chosen = async (value) => {
    if (biometryType) setCode(value);
    else await lock.setPasscode(value);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors accessible={false} />
        {code == null ? (
          <>
            <ChoosePasscode
              onChosen={chosen}
              title="Set your app passcode"
              hint="BrokeBuddy asks for it each time it opens, so no one else using your phone can see your money."
            />
            <ErrorText>{error}</ErrorText>
          </>
        ) : (
          <View style={styles.offer}>
            <View style={styles.offerIcon}>
              <Icon name="Fingerprint" size={40} color={colors.accent} />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              Unlock with your {words}?
            </Text>
            <Text style={styles.hint}>Quicker than typing the passcode, which still works. You can change this in Account → App lock.</Text>
            <ErrorText>{error}</ErrorText>
            <Button title={`Use ${words}`} icon="Fingerprint" onPress={() => finish(true)} loading={busy} disabled={busy} style={styles.button} />
            <Button title="Not now" kind="ghost" onPress={() => finish(false)} disabled={busy} style={styles.button} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  logo: { width: 56, height: 57, borderRadius: 16, marginBottom: spacing.lg },
  offer: { alignItems: "center", alignSelf: "stretch" },
  offerIcon: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  title: { color: colors.text, fontFamily: font.extrabold, fontSize: 22, textAlign: "center" },
  hint: { color: colors.muted, fontFamily: font.regular, fontSize: 14, lineHeight: 20, marginTop: 8, marginBottom: spacing.lg, textAlign: "center" },
  button: { alignSelf: "stretch", marginTop: spacing.sm },
}));
