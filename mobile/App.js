import React from "react";
import { StatusBar, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "./src/auth/AuthContext";
import RootNavigator from "./src/navigation/RootNavigator";
import LockScreen from "./src/screens/LockScreen";
import { AppLockProvider, useAppLock } from "./src/security/AppLockContext";
import { ThemeProvider, useTheme } from "./src/ThemeContext";

const ThemedStatusBar = () => {
  const { scheme, colors } = useTheme();
  return <StatusBar barStyle={scheme === "light" ? "dark-content" : "light-content"} backgroundColor={colors.background} />;
};

/**
 * The app, covered by the lock screen while the app lock is on and locked.
 * The screens stay mounted underneath (so nothing is lost), hidden from
 * screen readers until unlocked.
 */
const LockGate = ({ children }) => {
  const { colors } = useTheme();
  const { status } = useAuth();
  const lock = useAppLock();
  const signedIn = status === "loggedIn";
  // Until the lock setting is read, show nothing rather than the app.
  const pending = signedIn && !lock.ready;
  const locked = signedIn && lock.locked;
  return (
    <View style={styles.fill}>
      <View style={styles.fill} importantForAccessibility={locked || pending ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
      {pending ? <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} /> : null}
      {locked ? <LockScreen /> : null}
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
