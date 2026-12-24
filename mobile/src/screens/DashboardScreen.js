import React, { useMemo } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import BudgetCard from "../components/BudgetCard";
import Gradient from "../components/Gradient";
import Icon from "../components/Icon";
import TransactionRow from "../components/TransactionRow";
import { Avatar, Card, EmptyState, ErrorText, Pill, Screen, SectionTitle, Skeleton } from "../components/ui";
import { formatINR, monthLabel, sortBudgets, spendingChange, todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const RECENT = 5;
const BUDGETS_SHOWN = 3;
// spendingChange's ▲/▼ text, as an icon plus the rest.
const changeIcon = { up: "TrendingUp", down: "TrendingDown" };
const stripArrow = (text) => text.replace(/^[▲▼]\s*/, "");

const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

export default function DashboardScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http, user } = useAuth();
  const api = useMemo(() => createApi(http), [http]);

  // Each part loads on its own, so one failing doesn't blank the others.
  const { data, refreshing, refresh, loading } = useRemote(async () => {
    const settle = (promise) => promise.then((value) => ({ value }), (error) => ({ error }));
    const [insights, budgets, transactions, nicknames] = await Promise.all([
      settle(api.insights()),
      settle(api.budgets()),
      settle(api.transactions()),
      settle(api.nicknames()),
    ]);
    return { insights, budgets, transactions, nicknames: nicknames.value ?? {} };
  }, [api]);

  const today = todayInIndia();
  const month = data?.insights.value;
  const change = month ? spendingChange(month) : null;
  const budgets = sortBudgets(data?.budgets.value ?? []).slice(0, BUDGETS_SHOWN);
  const recent = (data?.transactions.value ?? []).slice(0, RECENT);
  const failed = data && (data.insights.error || data.budgets.error || data.transactions.error);
  const firstName = user?.name ? user.name.split(" ")[0] : "";

  const actions = [
    { icon: "Plus", label: "Add", onPress: () => navigation.navigate("TransactionForm") },
    { icon: "Sparkles", label: "Ask BUD", onPress: () => navigation.navigate("BUD") },
    { icon: "Smartphone", label: "Bank SMS", onPress: () => navigation.navigate("SmsImport") },
    { icon: "PiggyBank", label: "Budget", onPress: () => navigation.navigate("BudgetForm", { existing: data?.budgets.value ?? [] }) },
  ];

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <View>
          <Text style={styles.hello}>{greeting()}</Text>
          <Text style={styles.name} accessibilityRole="header">
            {firstName || "Welcome"}
          </Text>
        </View>
        <Pressable onPress={() => navigation.navigate("Account")} accessibilityRole="button" accessibilityLabel="Account" hitSlop={8}>
          <Avatar name={firstName} size={44} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
        contentContainerStyle={styles.content}
      >
        <ErrorText>{failed ? "Some of your data couldn't be loaded. Pull down to try again." : null}</ErrorText>

        {loading && !data ? (
          <View style={styles.heroSkeleton}>
            <Skeleton height={14} width="45%" />
            <Skeleton height={40} width="65%" style={styles.gapTop} />
            <Skeleton height={24} width="55%" radius={12} style={styles.gapTop} />
          </View>
        ) : null}

        {month ? (
          <Pressable
            onPress={() => navigation.navigate("Insights")}
            accessibilityRole="button"
            accessibilityLabel={`${monthLabel(month.month)}: spent ${formatINR(month.summary.spent)}. ${change.text}. Open insights`}
            style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
          >
            <Gradient radius={radius.xl} />
            <View style={styles.heroGlow} />
            <View style={styles.heroTop}>
              <Text style={styles.heroLabel}>Spent in {monthLabel(month.month)}</Text>
              <Icon name="ArrowUpRight" size={18} color="rgba(255,255,255,0.85)" />
            </View>
            <Text style={styles.heroAmount} adjustsFontSizeToFit numberOfLines={1}>
              {formatINR(month.summary.spent, { decimals: 0 })}
            </Text>
            <Pill tone="onBrand" icon={changeIcon[change.tone]}>
              {stripArrow(change.text)}
            </Pill>
            <View style={styles.heroStats}>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Received</Text>
                <Text style={styles.heroStatValue}>{formatINR(month.summary.received, { decimals: 0 })}</Text>
              </View>
              <View style={styles.heroDivider} />
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Net</Text>
                <Text style={styles.heroStatValue}>{formatINR(month.summary.net ?? month.summary.received - month.summary.spent, { decimals: 0, sign: true })}</Text>
              </View>
            </View>
          </Pressable>
        ) : null}

        <View style={styles.actions}>
          {actions.map((action) => (
            <Pressable
              key={action.label}
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <View style={styles.actionIcon}>
                <Icon name={action.icon} size={20} color={colors.accent} />
              </View>
              <Text style={styles.actionLabel}>{action.label}</Text>
            </Pressable>
          ))}
        </View>

        {data ? (
          <>
            <SectionTitle action="All" onAction={() => navigation.navigate("Budgets")}>
              Budgets
            </SectionTitle>
            {budgets.length === 0 && !data.budgets.error ? (
              <Card>
                <EmptyState icon="PiggyBank" title="No budgets yet">
                  Set a monthly or weekly limit and see how you're doing at a glance.
                </EmptyState>
              </Card>
            ) : null}
            {budgets.map((budget) => (
              <BudgetCard key={budget.id} budget={budget} onPress={() => navigation.navigate("BudgetForm", { budget, existing: data.budgets.value ?? [] })} />
            ))}

            <SectionTitle action="See all" onAction={() => navigation.navigate("Transactions")}>
              Recent activity
            </SectionTitle>
            <Card style={styles.listCard}>
              {recent.length === 0 && !data.transactions.error ? (
                <EmptyState icon="ReceiptText" title="No transactions yet">
                  Add one, or turn on bank SMS import to bring them in automatically.
                </EmptyState>
              ) : null}
              {recent.map((transaction) => (
                <TransactionRow
                  key={transaction.id}
                  transaction={transaction}
                  nicknames={data.nicknames}
                  today={today}
                  onPress={() => navigation.navigate("TransactionForm", { transaction })}
                />
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0, paddingHorizontal: 20 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  hello: { color: colors.muted, fontSize: 14, fontFamily: font.medium },
  name: { color: colors.text, fontSize: 26, fontFamily: font.extrabold, letterSpacing: -0.5 },
  content: { paddingBottom: spacing.xl },
  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
  heroSkeleton: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 22, marginBottom: spacing.md },
  gapTop: { marginTop: 14 },
  hero: { borderRadius: radius.xl, padding: 22, overflow: "hidden", marginBottom: spacing.md },
  heroGlow: { position: "absolute", width: 220, height: 220, borderRadius: 110, right: -70, top: -90, backgroundColor: "rgba(255,255,255,0.10)" },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heroLabel: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontFamily: font.semibold },
  heroAmount: { color: "#ffffff", fontSize: 40, fontFamily: font.extrabold, letterSpacing: -1, marginTop: 6, marginBottom: 10, fontVariant: ["tabular-nums"] },
  heroStats: { flexDirection: "row", alignItems: "center", marginTop: 18, backgroundColor: colors.scrim, borderRadius: radius.md, paddingVertical: 12 },
  heroStat: { flex: 1, alignItems: "center", gap: 2 },
  heroStatLabel: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontFamily: font.medium },
  heroStatValue: { color: "#ffffff", fontSize: 16, fontFamily: font.bold, fontVariant: ["tabular-nums"] },
  heroDivider: { width: 1, alignSelf: "stretch", backgroundColor: "rgba(255,255,255,0.22)" },
  actions: { flexDirection: "row", justifyContent: "space-between", gap: 10, marginBottom: spacing.sm },
  action: { flex: 1, alignItems: "center", gap: 8, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, paddingVertical: 14 },
  actionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  actionLabel: { color: colors.textSoft, fontSize: 12.5, fontFamily: font.semibold },
  listCard: { paddingVertical: 6, paddingHorizontal: 8 },
}));
