import React from "react";
import { Pressable, Text, View } from "react-native";

import CategoryIcon from "./CategoryIcon";
import { categoryLabel, dateOf, formatINR, payeeName, relativeDay, sourceLabel } from "../lib/format";
import { font, radius, spacing } from "../theme";
import { makeStyles } from "../ThemeContext";

/** `showDate` false when the list is already grouped by day. */
export default function TransactionRow({ transaction, nicknames, today, onPress, showDate = true }) {
  const styles = useStyles();
  const name = payeeName(transaction, nicknames);
  const received = transaction.debited === false;
  const amount = formatINR(received ? transaction.amount : -transaction.amount, { sign: received });
  const day = relativeDay(dateOf(transaction), today);
  // A category the app guessed for an import is marked until the user confirms or changes it.
  const category = received ? "Received" : `${categoryLabel(transaction.category)}${transaction.categoryAuto ? " (suggested)" : ""}`;
  const details = [category, showDate ? day : null, sourceLabel(transaction.source)]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${received ? "received" : "spent"} ${formatINR(transaction.amount)}, ${details}${showDate ? "" : `, ${day}`}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <CategoryIcon category={transaction.category} received={received} />
      <View style={styles.main}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.details} numberOfLines={1}>
          {details}
        </Text>
      </View>
      <Text style={[styles.amount, received && styles.received]}>{amount}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 6, gap: 12, minHeight: 62, borderRadius: radius.md },
  pressed: { backgroundColor: colors.surfaceRaised },
  main: { flex: 1, gap: 2 },
  name: { color: colors.text, fontSize: 15.5, fontFamily: font.semibold },
  details: { color: colors.muted, fontSize: 12.5, fontFamily: font.regular },
  amount: { color: colors.text, fontSize: 15.5, fontFamily: font.bold, fontVariant: ["tabular-nums"], marginLeft: spacing.xs },
  received: { color: colors.success },
}));
