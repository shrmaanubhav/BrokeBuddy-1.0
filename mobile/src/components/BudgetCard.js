import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Card, ProgressBar } from "./ui";
import { barWidth, budgetLabel, budgetStatusText, budgetTone, formatINR } from "../lib/format";
import { colors } from "../theme";

/** One budget with this period's spending (all figures from the server). */
export default function BudgetCard({ budget, onPress }) {
  const tone = budgetTone(budget);
  const label = budgetLabel(budget);
  const status = budgetStatusText(budget);
  const body = (
    <Card>
      <View style={styles.top}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.figures}>
          {formatINR(budget.spent)} <Text style={styles.of}>of {formatINR(budget.amount)}</Text>
        </Text>
      </View>
      <ProgressBar percent={barWidth(budget.percentUsed)} tone={tone} label={`${label}: ${Math.round(budget.percentUsed)}% used`} />
      <Text style={[styles.status, tone === "over" && styles.over, tone === "warning" && styles.warning]}>
        {tone === "over" ? "⚠ " : ""}
        {status}
      </Text>
    </Card>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}. ${status}. Edit`}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  label: { color: colors.text, fontSize: 16, fontWeight: "600", flexShrink: 1 },
  figures: { color: colors.text, fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
  of: { color: colors.muted, fontWeight: "400" },
  status: { color: colors.muted, fontSize: 13 },
  warning: { color: colors.warning },
  over: { color: colors.error, fontWeight: "600" },
});
