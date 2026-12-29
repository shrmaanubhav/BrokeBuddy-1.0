import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import Gradient from "./Gradient";
import Icon from "./Icon";
import { font, gradients, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

/*
 * The app's building blocks, styled after the web app: navy surfaces with a
 * hairline border, Plus Jakarta Sans, and the blue → violet brand gradient.
 */

export const Screen = ({ children, style, edges = ["top", "bottom"] }) => {
  const styles = useStyles();
  return (
    <SafeAreaView style={[styles.screen, style]} edges={edges}>
      {children}
    </SafeAreaView>
  );
};

export const Title = ({ children, style }) => {
  const styles = useStyles();
  return (
    <Text style={[styles.title, style]} accessibilityRole="header">
      {children}
    </Text>
  );
};
export const Body = ({ children, style }) => {
  const styles = useStyles();
  return <Text style={[styles.body, style]}>{children}</Text>;
};
export const ErrorText = ({ children }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!children) return null;
  return (
    <View style={styles.errorBox} accessibilityRole="alert">
      <Icon name="CircleAlert" size={16} color={colors.error} />
      <Text style={styles.errorText}>{children}</Text>
    </View>
  );
};

/** `style` is for the box (e.g. flex), `inputStyle` for the text. */
export const Input = ({ icon, style, inputStyle, onFocus, onBlur, ...props }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.inputWrap, focused && styles.inputFocused, props.multiline && styles.inputMultiline, style]}>
      {icon ? (
        <View style={props.multiline && styles.inputIconMultiline}>
          <Icon name={icon} size={18} color={focused ? colors.accent : colors.muted} />
        </View>
      ) : null}
      <TextInput
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        {...props}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, props.multiline && styles.inputTextMultiline, inputStyle]}
      />
    </View>
  );
};

/** kind: primary (brand gradient), secondary, ghost or danger. */
export const Button = ({ title, onPress, disabled, loading, kind = "primary", icon, style, accessibilityLabel }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  const primary = kind === "primary";
  const textColor = primary ? colors.primaryText : kind === "danger" ? colors.error : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!(disabled || loading) }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        kind === "secondary" && styles.secondary,
        kind === "ghost" && styles.ghost,
        kind === "danger" && styles.danger,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {primary ? <Gradient radius={radius.md} /> : null}
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Icon name={icon} size={18} color={textColor} /> : null}
          <Text style={[styles.buttonText, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
};

/** A round icon-only button, e.g. in a header. */
export const IconButton = ({ icon, onPress, label, size = 40, tone = "surface", disabled }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2 },
        tone === "primary" && styles.iconButtonPrimary,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {tone === "primary" ? <Gradient radius={size / 2} /> : null}
      <Icon name={icon} size={Math.round(size * 0.48)} color={tone === "primary" ? colors.primaryText : colors.text} />
    </Pressable>
  );
};

/** The user's initial on the brand gradient. */
export const Avatar = ({ name, size = 40 }) => {
  const styles = useStyles();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Gradient radius={size / 2} />
      <Text style={[styles.avatarText, { fontSize: size * 0.42 }]}>{(name || "?").trim().charAt(0).toUpperCase() || "?"}</Text>
    </View>
  );
};

export const Centered = ({ children }) => {
  const styles = useStyles();
  return <View style={styles.centered}>{children}</View>;
};

export const Card = ({ children, style, raised }) => {
  const styles = useStyles();
  return <View style={[styles.card, raised && styles.cardRaised, style]}>{children}</View>;
};

export const SectionTitle = ({ children, action, onAction }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {children}
      </Text>
      {action ? (
        <Pressable onPress={onAction} accessibilityRole="button" hitSlop={12} style={styles.linkRow}>
          <Text style={styles.link}>{action}</Text>
          <Icon name="ChevronRight" size={16} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
};

export const Label = ({ children, style }) => {
  const styles = useStyles();
  return <Text style={[styles.label, style]}>{children}</Text>;
};

/** A small coloured badge: tone ok / up / down / warning / over / neutral. */
export const Pill = ({ children, tone = "neutral", icon }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  const tones = pillTones(colors);
  const palette = tones[tone] ?? tones.neutral;
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      {icon ? <Icon name={icon} size={13} color={palette.fg} strokeWidth={2.4} /> : null}
      <Text style={[styles.pillText, { color: palette.fg }]}>{children}</Text>
    </View>
  );
};
const pillTones = (colors) => ({
  neutral: { bg: colors.surfaceRaised, fg: colors.textSoft },
  ok: { bg: colors.primarySoft, fg: colors.accent },
  down: { bg: colors.successSoft, fg: colors.success },
  up: { bg: colors.errorSoft, fg: colors.error },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  over: { bg: colors.errorSoft, fg: colors.error },
  onBrand: { bg: "rgba(255, 255, 255, 0.18)", fg: "#ffffff" },
});

/**
 * spendingChange()'s result as a pill: an arrow icon instead of ▲/▼, red when
 * spending went up, green when it went down. `onBrand` on the gradient card.
 */
export const ChangePill = ({ change, onBrand }) => {
  const icon = { up: "TrendingUp", down: "TrendingDown" }[change.tone];
  const tone = onBrand ? "onBrand" : { up: "up", down: "down" }[change.tone] ?? "neutral";
  return (
    <Pill tone={tone} icon={icon}>
      {change.text.replace(/^[▲▼]\s*/, "")}
    </Pill>
  );
};

/** One choice of several, e.g. a category. */
export const Chip = ({ label, selected, onPress, disabled, icon, color }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={[styles.chip, selected && styles.chipSelected, selected && color && { borderColor: color, backgroundColor: `${color}22` }, disabled && styles.disabled]}
    >
      {icon ? <Icon name={icon} size={15} color={selected ? color ?? colors.text : colors.muted} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
};

/** options: [{ value, label, icon?, color? }] */
export const ChipRow = ({ options, value, onChange, disabled }) => {
  const styles = useStyles();
  return (
    <View style={styles.chipRow} accessibilityRole="radiogroup">
      {options.map((option) => (
        <Chip
          key={String(option.value)}
          label={option.label}
          icon={option.icon}
          color={option.color}
          selected={option.value === value}
          disabled={disabled}
          onPress={() => onChange(option.value)}
        />
      ))}
    </View>
  );
};

/** A segmented switch, e.g. All / Spent / Received. options: [{ value, label, icon? }] */
export const Segmented = ({ options, value, onChange }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.segmented} accessibilityRole="radiogroup">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={[styles.segment, selected && styles.segmentSelected]}
          >
            {option.icon ? <Icon name={option.icon} size={16} color={selected ? colors.text : colors.muted} /> : null}
          <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
};

/** A thin bar, `percent` 0–100: brand gradient when fine, amber near the limit, red over. */
export const ProgressBar = ({ percent, tone = "ok", label, height = 8 }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View
      style={[styles.track, { height, borderRadius: height / 2 }]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
    >
      <View style={[styles.fill, { width: `${percent}%`, borderRadius: height / 2 }, tone !== "ok" && { backgroundColor: tone === "warning" ? colors.warning : colors.error }]}>
        {tone === "ok" ? <Gradient colors={gradients.bar} horizontal radius={height / 2} /> : null}
      </View>
    </View>
  );
};

/** Shown when a list is empty. */
export const EmptyState = ({ children, icon = "Sparkles", title }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      {title ? <Text style={styles.emptyTitle}>{title}</Text> : null}
      <Text style={styles.emptyText}>{children}</Text>
    </View>
  );
};

/** A pulsing placeholder while something loads. */
export const Skeleton = ({ height = 16, width = "100%", radius: r = radius.sm, style }) => {
  const { colors } = useTheme();
  const pulse = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ height, width, borderRadius: r, backgroundColor: colors.surfaceRaised, opacity: pulse }, style]} />;
};

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.background, padding: spacing.lg },
  title: { color: colors.text, fontSize: 28, fontFamily: font.extrabold, letterSpacing: -0.5, marginBottom: spacing.sm },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22, fontFamily: font.regular, marginBottom: spacing.lg },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    padding: 12,
    marginVertical: spacing.sm,
  },
  errorText: { color: colors.error, fontSize: 14, lineHeight: 20, fontFamily: font.medium, flex: 1 },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  inputFocused: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
  inputMultiline: { alignItems: "flex-start" },
  // Level with the first line of text (the text box pads 13 above, line ~22).
  inputIconMultiline: { paddingTop: 15 },
  inputTextMultiline: { minHeight: 88, textAlignVertical: "top" },
  input: { flex: 1, color: colors.text, fontSize: 17, fontFamily: font.medium, paddingVertical: 13, marginBottom: 0 },
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.sm,
    overflow: "hidden",
  },
  buttonInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, maxWidth: "100%" },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  ghost: { backgroundColor: "transparent" },
  danger: { backgroundColor: colors.errorSoft, borderWidth: 1, borderColor: `${colors.error}59` },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
  buttonText: { flexShrink: 1, fontSize: 16, fontFamily: font.bold, letterSpacing: 0.1 },
  iconButton: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  iconButtonPrimary: { borderWidth: 0 },
  avatar: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarText: { color: "#ffffff", fontFamily: font.bold },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
  cardRaised: { backgroundColor: colors.surfaceRaised },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.md, marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 18, fontFamily: font.bold, letterSpacing: -0.2 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  link: { color: colors.accent, fontSize: 14, fontFamily: font.semibold },
  label: { color: colors.muted, fontSize: 12, fontFamily: font.semibold, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.8 },
  pill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12.5, fontFamily: font.semibold },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 38,
  },
  chipSelected: { backgroundColor: colors.primarySoft, borderColor: colors.accent },
  chipText: { color: colors.textSoft, fontSize: 14, fontFamily: font.medium },
  chipTextSelected: { color: colors.text, fontFamily: font.semibold },
  segmented: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 4, marginBottom: spacing.md },
  segment: { flex: 1, minHeight: 38, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
  segmentSelected: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong },
  segmentText: { color: colors.muted, fontSize: 14, fontFamily: font.semibold },
  segmentTextSelected: { color: colors.text },
  track: { backgroundColor: colors.surfaceRaised, overflow: "hidden", marginVertical: spacing.sm },
  fill: { height: "100%", overflow: "hidden" },
  empty: { alignItems: "center", paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: 6 },
  emptyIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyTitle: { color: colors.text, fontSize: 16, fontFamily: font.bold },
  emptyText: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: font.regular, textAlign: "center" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
}));
