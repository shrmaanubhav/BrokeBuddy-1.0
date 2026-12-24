import React from "react";
import { Pressable, Text, View } from "react-native";

import { formatINR, shortMonth } from "../lib/format";
import { font, radius } from "../theme";
import { makeStyles } from "../ThemeContext";

const PLOT_HEIGHT = 120;

/** "₹12.4k" / "₹980": short enough to sit above a bar. */
export const compactINR = (amount) =>
  amount >= 100000 ? `₹${(amount / 100000).toFixed(amount >= 1000000 ? 0 : 1)}L` : amount >= 1000 ? `₹${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1)}k` : formatINR(amount, { decimals: 0 });

/**
 * Spending per month as columns: one series, one hue. The selected month is
 * the accent and carries the only value label; the others are a lighter step.
 * Each column is a tap target the full height of the plot; tapping opens it.
 * trend: [{ month: "2026-12", spent }]
 */
export default function MonthChart({ trend, selected, current, onSelect }) {
  const styles = useStyles();
  const top = Math.max(0, ...trend.map((t) => t.spent));
  return (
    <View style={styles.chart} accessibilityRole="adjustable" accessibilityLabel="Spending by month">
      {trend.map((t) => {
        const isSelected = t.month === selected;
        const height = top ? Math.round((t.spent / top) * PLOT_HEIGHT) : 0;
        const label = `${shortMonth(t.month)} ${t.month.slice(0, 4)}${t.month === current ? " so far" : ""}`;
        return (
          <Pressable
            key={t.month}
            onPress={() => onSelect(t.month)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${label}: ${formatINR(t.spent, { decimals: 0 })} spent${isSelected ? "" : ". Show this month"}`}
            style={({ pressed }) => [styles.column, pressed && styles.pressed]}
          >
            <View style={styles.plot}>
              {isSelected ? <Text style={styles.value}>{compactINR(t.spent)}</Text> : null}
              {/* A month with no spending draws no bar. */}
              {height > 0 ? <View style={[styles.bar, { height: Math.max(height, 4) }, isSelected && styles.barSelected]} /> : null}
            </View>
            <Text style={[styles.month, isSelected && styles.monthSelected]}>{shortMonth(t.month)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  chart: { flexDirection: "row", alignItems: "flex-end", paddingTop: 4 },
  column: { flex: 1, alignItems: "center", gap: 8, borderRadius: radius.md, paddingVertical: 4 },
  pressed: { backgroundColor: colors.surfaceRaised },
  plot: {
    height: PLOT_HEIGHT + 22,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "flex-end",
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // Square at the baseline, 4px rounded at the data end.
  bar: { width: 22, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors.primarySoft },
  barSelected: { backgroundColor: colors.primary },
  value: { color: colors.text, fontFamily: font.bold, fontSize: 12, marginBottom: 4 },
  month: { color: colors.muted, fontFamily: font.medium, fontSize: 12 },
  monthSelected: { color: colors.text, fontFamily: font.bold },
}));
