import React from "react";
import { StatusBar, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "./src/auth/AuthContext";
import RootNavigator from "./src/navigation/RootNavigator";
import LockScreen from "./src/screens/LockScreen";
import SetupLockScreen from "./src/screens/SetupLockScreen";
import { AppLockProvider, lockCover, useAppLock } from "./src/security/AppLockContext";
import { ThemeProvider, useTheme } from "./src/ThemeContext";

const ThemedStatusBar = () => {
  const { scheme, colors } = useTheme();
  return <StatusBar barStyle={scheme === "light" ? "dark-content" : "light-content"} backgroundColor={colors.background} />;
};

/**
 * The app, covered while it is locked, or until the account has set its
 * (required) passcode. The screens stay mounted underneath (so nothing is
 * lost), hidden from screen readers.
 */
const LockGate = ({ children }) => {
  const { colors } = useTheme();
  const { status } = useAuth();
  const lock = useAppLock();
  const cover = lockCover({ signedIn: status === "loggedIn", ...lock });
  return (
    <View style={styles.fill}>
      <View style={styles.fill} importantForAccessibility={cover ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
      {cover === "wait" ? <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} /> : null}
      {cover === "setup" ? <SetupLockScreen /> : null}
      {cover === "lock" ? <LockScreen /> : null}
    </View>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedStatusBar />
        <AuthProvider>
          <AppLockProvider>
            <LockGate>
              <RootNavigator />
            </LockGate>
          </AppLockProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
