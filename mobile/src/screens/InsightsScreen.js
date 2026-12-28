import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import { Body, Card, EmptyState, ErrorText, ProgressBar, Screen, SectionTitle, Title } from "../components/ui";
import { barWidth, categoryLabel, dayLabel, formatINR, monthLabel, rangeLabel, shiftMonth, shortMonth, spendingChange, todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { spacing, font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const toneStyle = (colors) => ({ up: { color: colors.error }, down: { color: colors.success }, flat: {}, none: {} });

/** A label, a value and a bar of `percent` width: one row of a ranked list. */
const BarRow = ({ label, value, percent, detail }) => {
  const styles = useStyles();
  return (
    <View style={styles.barRow} accessible accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ""}`}>
      <View style={styles.barTop}>
        <Text style={styles.barLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.barValue}>{value}</Text>
      </View>
      <ProgressBar percent={barWidth(percent)} />
      {detail ? <Text style={styles.barDetail}>{detail}</Text> : null}
    </View>
  );
};

const Arrow = ({ label, onPress, disabled, hint }) => {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ disabled }}
      style={[styles.arrow, disabled && styles.arrowDisabled]}
    >
      <Text style={styles.arrowText}>{label}</Text>
    </Pressable>
  );
};

export default function InsightsScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const thisMonth = todayInIndia().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { data, error, loading, refreshing, refresh } = useRemote(() => api.insights(month), [api, month]);

  const shown = data?.month === month ? data : null;
  const change = shown ? spendingChange(shown) : null;
  const trendTop = shown ? Math.max(0, ...shown.trend.map((t) => t.spent)) : 0;

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <Title>Insights</Title>
      <View style={styles.monthRow}>
        <Arrow label="‹" hint="Previous month" onPress={() => setMonth(shiftMonth(month, -1))} />
        <Text style={styles.month} accessibilityRole="header">{monthLabel(month)}</Text>
        <Arrow label="›" hint="Next month" onPress={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} />
      </View>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={styles.content}
      >
        <ErrorText>{error}</ErrorText>
        {!shown && (loading || !error) ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading insights" /> : null}
        {shown ? (
          <>
            <Card>
              <Text style={styles.cardLabel}>Spent {shown.isCurrent ? `so far (${rangeLabel(shown.period)})` : ""}</Text>
              <Text style={styles.big}>{formatINR(shown.summary.spent, { decimals: 0 })}</Text>
              <Text style={[styles.change, toneStyle(colors)[change.tone]]}>{change.text}</Text>
              <View style={styles.split}>
                <View>
                  <Text style={styles.cardLabel}>Received</Text>
                  <Text style={styles.mid}>{formatINR(shown.summary.received, { decimals: 0 })}</Text>
                </View>
                <View>
                  <Text style={styles.cardLabel}>Net</Text>
                  <Text style={styles.mid}>{formatINR(shown.summary.net, { decimals: 0, sign: true })}</Text>
                </View>
              </View>
            </Card>

            <SectionTitle>Where it went</SectionTitle>
            {shown.categories.length === 0 ? <EmptyState>No spending this month.</EmptyState> : null}
            {shown.categories.map((c) => (
              <BarRow
                key={c.category}
                label={categoryLabel(c.category)}
                value={formatINR(c.amount, { decimals: 0 })}
                percent={c.share}
                detail={`${Math.round(c.share)}% · ${c.transactions} transaction${c.transactions === 1 ? "" : "s"}`}
              />
            ))}

            {shown.payees.list.length ? (
              <>
                <SectionTitle>Top payees</SectionTitle>
                {shown.payees.list.map((p) => (
                  <BarRow key={p.payee} label={p.payee} value={formatINR(p.amount, { decimals: 0 })} percent={p.share} />
                ))}
                {shown.payees.others.payees ? (
                  <Body style={styles.others}>
                    + {shown.payees.others.payees} more: {formatINR(shown.payees.others.amount, { decimals: 0 })}
                  </Body>
                ) : null}
              </>
            ) : null}

            {shown.largest.length ? (
              <>
                <SectionTitle>Largest payments</SectionTitle>
                {shown.largest.map((t) => (
                  <View key={t.id} style={styles.largest}>
                    <View style={styles.flex}>
                      <Text style={styles.barLabel} numberOfLines={1}>{t.payee}</Text>
                      <Text style={styles.barDetail}>{dayLabel(t.date)} · {categoryLabel(t.category)}</Text>
                    </View>
                    <Text style={styles.barValue}>{formatINR(t.amount)}</Text>
                  </View>
                ))}
              </>
            ) : null}

            <SectionTitle>Spending by month</SectionTitle>
            {shown.trend.map((t) => (
              <BarRow
                key={t.month}
                label={`${shortMonth(t.month)} ${t.month.slice(0, 4)}${t.month === thisMonth ? " (so far)" : ""}`}
                value={formatINR(t.spent, { decimals: 0 })}
                percent={trendTop ? (t.spent / trendTop) * 100 : 0}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0 },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  month: { color: colors.text, fontFamily: font.semibold, fontSize: 18 },
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  arrowDisabled: { opacity: 0.3 },
  arrowText: { color: colors.text, fontFamily: font.regular, fontSize: 24, lineHeight: 28 },
  content: { paddingBottom: spacing.xl },
  cardLabel: { color: colors.muted, fontFamily: font.regular, fontSize: 13 },
  big: { color: colors.text, fontFamily: font.bold, fontSize: 32, marginVertical: spacing.xs, fontVariant: ["tabular-nums"] },
  mid: { color: colors.text, fontFamily: font.semibold, fontSize: 18, fontVariant: ["tabular-nums"] },
  change: { color: colors.muted, fontFamily: font.regular, fontSize: 14, marginBottom: spacing.md },
  split: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
  barRow: { marginBottom: spacing.md },
  barTop: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  barLabel: { color: colors.text, fontFamily: font.regular, fontSize: 15, flexShrink: 1 },
  barValue: { color: colors.text, fontFamily: font.semibold, fontSize: 15, fontVariant: ["tabular-nums"] },
  barDetail: { color: colors.muted, fontFamily: font.regular, fontSize: 12 },
  others: { fontFamily: font.regular, fontSize: 13 },
  largest: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  flex: { flex: 1 },
}));
