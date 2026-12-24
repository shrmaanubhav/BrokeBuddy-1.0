import React from "react";
import { Pressable, Text, View } from "react-native";

import CategoryIcon from "./CategoryIcon";
import Icon from "./Icon";
import { CATEGORIES, categoryLabel } from "../lib/format";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

/**
 * The six categories as icon tiles, three to a row. `allLabel` adds a wide
 * first tile whose value is null (a budget for all spending).
 */
export default function CategoryGrid({ value, onChange, disabled, allLabel }) {
  const { colors, categoryStyle } = useTheme();
  const styles = useStyles();

  const tile = (key, label, icon, color, wide) => {
    const selected = value === key;
    return (
      <Pressable
        key={String(key)}
        onPress={() => onChange(key)}
        disabled={disabled}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled: !!disabled }}
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.tile,
          wide && styles.wide,
          selected && { borderColor: color, backgroundColor: `${color}14` },
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        {icon}
        <Text style={[styles.text, wide && styles.wideText, selected && styles.textSelected]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {allLabel
        ? tile(
            null,
            allLabel,
            <View style={styles.allIcon}>
              <Icon name="Wallet" size={18} color={colors.accent} />
            </View>,
            colors.accent,
            true,
          )
        : null}
      {CATEGORIES.map((key) => tile(key, categoryLabel(key), <CategoryIcon category={key} size={38} />, categoryStyle[key].color, false))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: spacing.sm },
  tile: {
    width: "31%",
    flexGrow: 1,
    alignItems: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  wide: { width: "100%", flexDirection: "row", justifyContent: "center", paddingVertical: 12 },
  allIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  text: { color: colors.muted, fontFamily: font.semibold, fontSize: 12.5 },
  wideText: { fontSize: 14 },
  textSelected: { color: colors.text },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
}));
