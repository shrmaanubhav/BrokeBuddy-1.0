import React, { useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import CategoryIcon from "../components/CategoryIcon";
import MonthChart from "../components/MonthChart";
import { Card, ChangePill, EmptyState, ErrorText, IconButton, ProgressBar, Screen, SectionTitle, Skeleton, Title } from "../components/ui";
import { barWidth, categoryLabel, dayLabel, formatINR, monthLabel, rangeLabel, shiftMonth, spendingChange, todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * One ranked row: who or what, the amount, and a bar of its share. Every bar is
 * the same brand fill: the icon and name say which row is which, never colour.
 */
const ShareRow = ({ leading, label, value, percent, detail }) => {
  const styles = useStyles();
  return (
    <View style={styles.shareRow} accessible accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ""}`}>
      {leading}
      <View style={styles.flex}>
        <View style={styles.shareTop}>
          <Text style={styles.rowLabel} numberOfLines={1}>
            {label}
          </Text>
          <Text style={styles.rowValue}>{value}</Text>
        </View>
        <ProgressBar percent={barWidth(percent)} height={6} />
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
    </View>
  );
};

const Rank = ({ n }) => {
  const styles = useStyles();
  return (
    <View style={styles.rank}>
      <Text style={styles.rankText}>{n}</Text>
    </View>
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
  const summary = shown?.summary;

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <Title>Insights</Title>
      <View style={styles.monthRow}>
        <IconButton icon="ChevronLeft" label="Previous month" onPress={() => setMonth(shiftMonth(month, -1))} />
        <View style={styles.monthTitle}>
          <Text style={styles.month} accessibilityRole="header">
            {monthLabel(month)}
          </Text>
          {shown?.isCurrent ? <Text style={styles.monthNote}>So far · {rangeLabel(shown.period)}</Text> : null}
        </View>
        <IconButton icon="ChevronRight" label="Next month" onPress={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
        contentContainerStyle={styles.content}
      >
        <ErrorText>{error}</ErrorText>
        {!shown && (loading || !error) ? (
          <View accessibilityLabel="Loading insights">
            <Card>
              <Skeleton width="40%" height={13} />
              <Skeleton width="60%" height={36} style={styles.gapTop} />
              <Skeleton width="50%" height={22} radius={11} style={styles.gapTop} />
            </Card>
            <Card>
              <Skeleton height={150} radius={radius.md} />
            </Card>
          </View>
        ) : null}

        {shown ? (
          <>
            <Card>
              <Text style={styles.cardLabel}>Spent</Text>
              <Text style={styles.big} adjustsFontSizeToFit numberOfLines={1}>
                {formatINR(summary.spent, { decimals: 0 })}
              </Text>
              <ChangePill change={change} />
              <View style={styles.stats}>
                <View style={styles.stat}>
                  <Text style={styles.cardLabel}>Received</Text>
                  <Text style={[styles.statValue, styles.received]}>{formatINR(summary.received, { decimals: 0 })}</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.cardLabel}>Net</Text>
                  <Text style={styles.statValue}>{formatINR(summary.net, { decimals: 0, sign: true })}</Text>
                </View>
                {summary.averageSpentPerDay !== undefined ? (
                  <View style={styles.stat}>
                    <Text style={styles.cardLabel}>Per day</Text>
                    <Text style={styles.statValue}>{formatINR(summary.averageSpentPerDay, { decimals: 0 })}</Text>
                  </View>
                ) : null}
              </View>
            </Card>

            <SectionTitle>Spending by month</SectionTitle>
            <Card>
              <MonthChart trend={shown.trend} selected={month} current={thisMonth} onSelect={setMonth} />
              <Text style={styles.hint}>Tap a month to see it.</Text>
            </Card>

            <SectionTitle>Where it went</SectionTitle>
            <Card>
              {shown.categories.length === 0 ? (
                <EmptyState icon="ChartPie" title="Nothing spent">
                  No spending in {monthLabel(month)}.
                </EmptyState>
              ) : null}
              {shown.categories.map((c) => (
                <ShareRow
                  key={c.category}
                  leading={<CategoryIcon category={c.category} size={38} />}
                  label={categoryLabel(c.category)}
                  value={formatINR(c.amount, { decimals: 0 })}
                  percent={c.share}
                  detail={`${Math.round(c.share)}% · ${plural(c.transactions, "transaction")}`}
                />
              ))}
            </Card>

            {shown.payees.list.length ? (
              <>
                <SectionTitle>Top payees</SectionTitle>
                <Card>
                  {shown.payees.list.map((p, i) => (
                    <ShareRow
                      key={p.payee}
                      leading={<Rank n={i + 1} />}
                      label={p.payee}
                      value={formatINR(p.amount, { decimals: 0 })}
                      percent={p.share}
                      detail={`${Math.round(p.share)}% of spending`}
                    />
                  ))}
                  {shown.payees.others.payees ? (
                    <Text style={styles.others}>
                      + {plural(shown.payees.others.payees, "more payee")}: {formatINR(shown.payees.others.amount, { decimals: 0 })}
                    </Text>
                  ) : null}
                </Card>
              </>
            ) : null}

            {shown.largest.length ? (
              <>
                <SectionTitle>Largest payments</SectionTitle>
                <Card style={styles.listCard}>
                  {shown.largest.map((t) => (
                    <View key={t.id} style={styles.payment} accessible accessibilityLabel={`${t.payee}, ${formatINR(t.amount)}, ${dayLabel(t.date)}, ${categoryLabel(t.category)}`}>
                      <CategoryIcon category={t.category} size={38} />
                      <View style={styles.flex}>
                        <Text style={styles.rowLabel} numberOfLines={1}>
                          {t.payee}
                        </Text>
                        <Text style={styles.rowDetail}>
                          {dayLabel(t.date)} · {categoryLabel(t.category)}
                        </Text>
                      </View>
                      <Text style={styles.rowValue}>{formatINR(t.amount)}</Text>
                    </View>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0 },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  monthTitle: { alignItems: "center" },
  month: { color: colors.text, fontFamily: font.bold, fontSize: 18 },
  monthNote: { color: colors.muted, fontFamily: font.medium, fontSize: 12.5, marginTop: 2 },
  content: { paddingBottom: spacing.xl },
  gapTop: { marginTop: 14 },
  cardLabel: { color: colors.muted, fontFamily: font.medium, fontSize: 13 },
  // A standalone figure: the font's proportional digits.
  big: { color: colors.text, fontFamily: font.extrabold, fontSize: 36, letterSpacing: -0.8, marginTop: 2, marginBottom: 10 },
  stats: { flexDirection: "row", marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  stat: { flex: 1, gap: 2 },
  statValue: { color: colors.text, fontFamily: font.bold, fontSize: 16 },
  received: { color: colors.success },
  hint: { color: colors.faint, fontFamily: font.regular, fontSize: 12, textAlign: "center", marginTop: 10 },
  shareRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  shareTop: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  flex: { flex: 1 },
  rowLabel: { color: colors.text, fontFamily: font.semibold, fontSize: 15, flexShrink: 1 },
  rowValue: { color: colors.text, fontFamily: font.bold, fontSize: 15, fontVariant: ["tabular-nums"] },
  rowDetail: { color: colors.muted, fontFamily: font.regular, fontSize: 12 },
  rank: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  rankText: { color: colors.accent, fontFamily: font.bold, fontSize: 14 },
  others: { color: colors.muted, fontFamily: font.medium, fontSize: 13, marginTop: 4 },
  listCard: { paddingVertical: 6 },
  payment: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
}));
