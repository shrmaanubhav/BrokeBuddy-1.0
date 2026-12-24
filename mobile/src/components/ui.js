import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, radius, spacing } from "../theme";

export const Screen = ({ children, style }) => (
  <SafeAreaView style={[styles.screen, style]} edges={["top", "bottom"]}>
    {children}
  </SafeAreaView>
);

export const Title = ({ children }) => <Text style={styles.title}>{children}</Text>;
export const Body = ({ children, style }) => <Text style={[styles.body, style]}>{children}</Text>;
export const ErrorText = ({ children }) => (children ? <Text style={styles.error} accessibilityRole="alert">{children}</Text> : null);

export const Input = (props) => <TextInput placeholderTextColor={colors.muted} {...props} style={[styles.input, props.style]} />;

export const Button = ({ title, onPress, disabled, loading, kind = "primary" }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: disabled || loading }}
    onPress={onPress}
    disabled={disabled || loading}
    style={({ pressed }) => [
      styles.button,
      kind === "secondary" && styles.secondary,
      (disabled || loading) && styles.disabled,
      pressed && styles.pressed,
    ]}
  >
    {loading ? <ActivityIndicator color={colors.primaryText} /> : <Text style={[styles.buttonText, kind === "secondary" && styles.secondaryText]}>{title}</Text>}
  </Pressable>
);

export const Centered = ({ children }) => <View style={styles.centered}>{children}</View>;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: spacing.lg },
  title: { color: colors.text, fontSize: 26, fontWeight: "700", marginBottom: spacing.sm },
  body: { color: colors.muted, fontSize: 15, lineHeight: 21, marginBottom: spacing.lg },
  error: { color: colors.error, fontSize: 14, marginTop: spacing.sm, marginBottom: spacing.sm },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    color: colors.text,
    fontSize: 18,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginBottom: spacing.md,
  },
  button: { backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 14, alignItems: "center", marginTop: spacing.sm },
  secondary: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  buttonText: { color: colors.primaryText, fontSize: 16, fontWeight: "600" },
  secondaryText: { color: colors.text },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
});
