import React from "react";
import { Pressable, Text, View } from "react-native";

import CategoryIcon from "./CategoryIcon";
import Icon from "./Icon";
import { Card, ProgressBar } from "./ui";
import { barWidth, budgetLabel, budgetStatusText, budgetTone, categoryLabel, formatINR } from "../lib/format";
import { font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

/**
 * One budget with this period's spending (all figures from the server).
 * `showPeriod` false under a "Monthly" / "Weekly" heading.
 */
export default function BudgetCard({ budget, onPress, showPeriod = true }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const tone = budgetTone(budget);
  const label = budgetLabel(budget);
  const title = showPeriod ? label : categoryLabel(budget.category);
  const status = budgetStatusText(budget);
  const percent = Math.round(budget.percentUsed);
  const body = (
    <Card>
      <View style={styles.top}>
        {budget.category ? <CategoryIcon category={budget.category} size={36} /> : (
          <View style={styles.allIcon}>
            <Icon name="Wallet" size={17} color={colors.accent} />
          </View>
        )}
        <View style={styles.titles}>
          <Text style={styles.label} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.figures}>
            {formatINR(budget.spent)} <Text style={styles.of}>of {formatINR(budget.amount)}</Text>
          </Text>
        </View>
        <Text style={[styles.percent, tone === "warning" && styles.warning, tone === "over" && styles.over]}>{percent}%</Text>
      </View>
      <ProgressBar percent={barWidth(budget.percentUsed)} tone={tone} label={`${label}: ${percent}% used`} />
      <Text style={[styles.status, tone === "over" && styles.over, tone === "warning" && styles.warning]}>{status}</Text>
    </Card>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}. ${status}. Edit`} style={({ pressed }) => pressed && styles.pressed}>
      {body}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  top: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 2 },
  allIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  titles: { flex: 1, gap: 2 },
  label: { color: colors.text, fontSize: 15, fontFamily: font.semibold },
  figures: { color: colors.text, fontSize: 13.5, fontFamily: font.semibold, fontVariant: ["tabular-nums"] },
  of: { color: colors.muted, fontFamily: font.regular },
  percent: { color: colors.accent, fontSize: 15, fontFamily: font.bold, fontVariant: ["tabular-nums"] },
  status: { color: colors.muted, fontSize: 12.5, fontFamily: font.medium },
  warning: { color: colors.warning },
  over: { color: colors.error },
  pressed: { opacity: 0.85 },
}));
