import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, radius, spacing } from "../theme";

export const Screen = ({ children, style, edges = ["top", "bottom"] }) => (
  <SafeAreaView style={[styles.screen, style]} edges={edges}>
    {children}
  </SafeAreaView>
);

export const Title = ({ children }) => <Text style={styles.title}>{children}</Text>;
export const Body = ({ children, style }) => <Text style={[styles.body, style]}>{children}</Text>;
export const ErrorText = ({ children }) => (children ? <Text style={styles.error} accessibilityRole="alert">{children}</Text> : null);

export const Input = (props) => <TextInput placeholderTextColor={colors.muted} {...props} style={[styles.input, props.style]} />;

export const Button = ({ title, onPress, disabled, loading, kind = "primary", style }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: disabled || loading }}
    onPress={onPress}
    disabled={disabled || loading}
    style={({ pressed }) => [
      styles.button,
      kind === "secondary" && styles.secondary,
      kind === "danger" && styles.danger,
      (disabled || loading) && styles.disabled,
      pressed && styles.pressed,
      style,
    ]}
  >
    {loading ? <ActivityIndicator color={colors.primaryText} /> : <Text style={[styles.buttonText, kind === "secondary" && styles.secondaryText, kind === "danger" && styles.dangerText]}>{title}</Text>}
  </Pressable>
);

export const Centered = ({ children }) => <View style={styles.centered}>{children}</View>;

export const Card = ({ children, style }) => <View style={[styles.card, style]}>{children}</View>;

export const SectionTitle = ({ children, action, onAction }) => (
  <View style={styles.sectionRow}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{children}</Text>
    {action ? (
      <Pressable onPress={onAction} accessibilityRole="button" hitSlop={12}>
        <Text style={styles.link}>{action}</Text>
      </Pressable>
    ) : null}
  </View>
);

export const Label = ({ children }) => <Text style={styles.label}>{children}</Text>;

/** One choice of several, e.g. a category. */
export const Chip = ({ label, selected, onPress, disabled }) => (
  <Pressable
    accessibilityRole="radio"
    accessibilityState={{ selected: !!selected, disabled: !!disabled }}
    onPress={onPress}
    disabled={disabled}
    hitSlop={4}
    style={[styles.chip, selected && styles.chipSelected, disabled && styles.disabled]}
  >
    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
  </Pressable>
);

export const ChipRow = ({ options, value, onChange, disabled }) => (
  <View style={styles.chipRow} accessibilityRole="radiogroup">
    {options.map((option) => (
      <Chip
        key={String(option.value)}
        label={option.label}
        selected={option.value === value}
        disabled={disabled}
        onPress={() => onChange(option.value)}
      />
    ))}
  </View>
);

/** A thin bar, `percent` 0–100, coloured by tone. */
export const ProgressBar = ({ percent, tone = "ok", label }) => (
  <View
    style={styles.track}
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
  >
    <View style={[styles.fill, { width: `${percent}%`, backgroundColor: toneColor[tone] ?? colors.primary }]} />
  </View>
);

export const toneColor = { ok: colors.primary, warning: colors.warning, over: colors.error };

export const EmptyState = ({ children }) => <Text style={styles.empty}>{children}</Text>;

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
  button: { backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 14, paddingHorizontal: spacing.md, alignItems: "center", marginTop: spacing.sm },
  secondary: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  buttonText: { color: colors.primaryText, fontSize: 16, fontWeight: "600" },
  secondaryText: { color: colors.text },
  danger: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.error },
  dangerText: { color: colors.error },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.sm, marginBottom: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: "600" },
  link: { color: colors.primary, fontSize: 15, fontWeight: "600" },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600", marginBottom: spacing.xs, textTransform: "uppercase", letterSpacing: 0.5 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minHeight: 36, justifyContent: "center" },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14 },
  chipTextSelected: { color: colors.primaryText, fontWeight: "600" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: "hidden", marginVertical: spacing.sm },
  fill: { height: 8, borderRadius: 4 },
  empty: { color: colors.muted, fontSize: 15, textAlign: "center", paddingVertical: spacing.lg },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
});
