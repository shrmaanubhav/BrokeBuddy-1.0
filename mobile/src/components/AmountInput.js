import React from "react";
import { Text, TextInput, View } from "react-native";

import { font, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

/** A large, centred rupee amount entry. `positive` shows it in green (money in). */
export default function AmountInput({ value, onChangeText, positive, editable = true, autoFocus, label = "Amount in rupees" }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <Text style={[styles.rupee, positive && styles.positive]}>₹</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        accessibilityLabel={label}
        maxLength={13}
        editable={editable}
        autoFocus={autoFocus}
        style={[styles.input, positive && styles.positive]}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: spacing.md },
  rupee: { color: colors.muted, fontSize: 34, fontFamily: font.bold, marginRight: 4 },
  // A standalone figure: proportional digits.
  input: { color: colors.text, fontSize: 48, fontFamily: font.extrabold, minWidth: 80, padding: 0, letterSpacing: -1 },
  positive: { color: colors.success },
}));
