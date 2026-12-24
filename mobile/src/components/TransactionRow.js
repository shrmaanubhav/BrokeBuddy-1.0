import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { categoryLabel, dateOf, formatINR, payeeName, relativeDay, sourceLabel } from "../lib/format";
import { colors, spacing } from "../theme";

export default function TransactionRow({ transaction, nicknames, today, onPress }) {
  const name = payeeName(transaction, nicknames);
  const received = transaction.debited === false;
  const amount = formatINR(received ? transaction.amount : -transaction.amount, { sign: received });
  const details = [categoryLabel(transaction.category), relativeDay(dateOf(transaction), today), sourceLabel(transaction.source)]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${received ? "received" : "spent"} ${formatINR(transaction.amount)}, ${details}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.main}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        <Text style={styles.details} numberOfLines={1}>{details}</Text>
      </View>
      <Text style={[styles.amount, received && styles.received]}>{amount}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: spacing.md,
    minHeight: 56,
  },
  pressed: { opacity: 0.7 },
  main: { flex: 1 },
  name: { color: colors.text, fontSize: 16, fontWeight: "500" },
  details: { color: colors.muted, fontSize: 13, marginTop: 2 },
  amount: { color: colors.text, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  received: { color: colors.success },
});
