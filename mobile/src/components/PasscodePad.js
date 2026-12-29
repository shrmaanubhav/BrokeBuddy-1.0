import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import Icon from "./Icon";
import { PASSCODE_LENGTH } from "../security/passcode";
import { font, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const Key = ({ label, onPress, children, accessibilityLabel, disabled }) => {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [styles.key, pressed && styles.keyPressed, disabled && styles.keyDisabled]}
    >
      {children ?? <Text style={styles.keyText}>{label}</Text>}
    </Pressable>
  );
};

/**
 * Passcode entry: a dot per digit and a number pad (no keyboard). Calls
 * onComplete(code) once all digits are in, then clears. `resetKey` changing
 * also clears it. `extraKey` is an optional { icon, label, onPress } for the
 * bottom-left key (e.g. fingerprint).
 */
export default function PasscodePad({ onComplete, disabled, error, extraKey, resetKey }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [code, setCode] = useState("");

  useEffect(() => setCode(""), [resetKey]);

  const press = (digit) => {
    if (disabled || code.length >= PASSCODE_LENGTH) return;
    const next = code + digit;
    setCode(next);
    if (next.length === PASSCODE_LENGTH) {
      // Let the last dot fill in before checking.
      setTimeout(() => {
        setCode("");
        onComplete(next);
      }, 120);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.dots} accessible accessibilityLabel={`${code.length} of ${PASSCODE_LENGTH} digits entered`}>
        {Array.from({ length: PASSCODE_LENGTH }, (_, i) => (
          <View key={i} style={[styles.dot, i < code.length && styles.dotFilled, error && styles.dotError]} />
        ))}
      </View>
      <Text style={styles.error} accessibilityLiveRegion="polite">
        {error || " "}
      </Text>
      <View style={styles.grid}>
        {KEYS.map((digit) => (
          <Key key={digit} label={digit} onPress={() => press(digit)} disabled={disabled} />
        ))}
        {extraKey ? (
          <Key onPress={extraKey.onPress} accessibilityLabel={extraKey.label} disabled={disabled}>
            <Icon name={extraKey.icon} size={28} color={colors.accent} />
          </Key>
        ) : (
          <View style={styles.key} />
        )}
        <Key label="0" onPress={() => press("0")} disabled={disabled} />
        <Key onPress={() => setCode((c) => c.slice(0, -1))} accessibilityLabel="Delete last digit" disabled={disabled}>
          <Icon name="Delete" size={26} color={colors.text} />
        </Key>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: "center" },
  dots: { flexDirection: "row", gap: 18, marginTop: spacing.md },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.faint },
  dotFilled: { backgroundColor: colors.primary, borderColor: colors.primary },
  dotError: { borderColor: colors.error },
  error: { color: colors.error, fontFamily: font.medium, fontSize: 13.5, textAlign: "center", marginTop: spacing.md, minHeight: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", width: 300, gap: 18, marginTop: spacing.md },
  key: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center" },
  keyPressed: { backgroundColor: colors.surfaceRaised },
  keyDisabled: { opacity: 0.4 },
  keyText: { color: colors.text, fontFamily: font.semibold, fontSize: 28 },
}));
