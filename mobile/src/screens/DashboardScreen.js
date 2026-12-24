import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import BudgetCard from "../components/BudgetCard";
import TransactionRow from "../components/TransactionRow";
import { Button, Card, EmptyState, ErrorText, Screen, SectionTitle, Title } from "../components/ui";
import { formatINR, monthLabel, sortBudgets, spendingChange, todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { colors, spacing } from "../theme";

const RECENT = 5;
const BUDGETS_SHOWN = 3;
const toneStyle = { up: { color: colors.error }, down: { color: colors.success } };

export default function DashboardScreen({ navigation }) {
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

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <Title>Hi{firstName ? `, ${firstName}` : ""}</Title>
        <Pressable
          onPress={() => navigation.navigate("Account")}
          accessibilityRole="button"
          accessibilityLabel="Account"
          hitSlop={8}
          style={styles.avatar}
        >
          <Text style={styles.avatarText}>{(firstName || "?").charAt(0).toUpperCase()}</Text>
        </Pressable>
      </View>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={styles.content}
      >
        {loading && !data ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" /> : null}
        <ErrorText>{failed ? "Some of your data couldn't be loaded. Pull down to try again." : null}</ErrorText>

        {month ? (
          <Pressable onPress={() => navigation.navigate("Insights")} accessibilityRole="button" accessibilityLabel={`${monthLabel(month.month)}: spent ${formatINR(month.summary.spent)}. ${change.text}. Open insights`}>
            <Card>
              <Text style={styles.label}>Spent in {monthLabel(month.month)}</Text>
              <Text style={styles.big}>{formatINR(month.summary.spent, { decimals: 0 })}</Text>
              <Text style={[styles.change, toneStyle[change.tone]]}>{change.text}</Text>
              <Text style={styles.label}>Received {formatINR(month.summary.received, { decimals: 0 })}</Text>
            </Card>
          </Pressable>
        ) : null}

        {data ? (
          <>
            <SectionTitle action="All budgets" onAction={() => navigation.navigate("Budgets")}>Budgets</SectionTitle>
            {budgets.length === 0 && !data.budgets.error ? <EmptyState>No budgets yet.</EmptyState> : null}
            {budgets.map((budget) => (
              <BudgetCard key={budget.id} budget={budget} />
            ))}

            <SectionTitle action="See all" onAction={() => navigation.navigate("Transactions")}>Recent</SectionTitle>
            {recent.length === 0 && !data.transactions.error ? <EmptyState>No transactions yet.</EmptyState> : null}
            {recent.map((transaction) => (
              <TransactionRow
                key={transaction.id}
                transaction={transaction}
                nicknames={data.nicknames}
                today={today}
                onPress={() => navigation.navigate("TransactionForm", { transaction })}
              />
            ))}
            <Button title="+ Add transaction" kind="secondary" onPress={() => navigation.navigate("TransactionForm")} style={styles.add} />
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: 0 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.text, fontSize: 17, fontWeight: "600" },
  content: { paddingBottom: spacing.xl },
  label: { color: colors.muted, fontSize: 13 },
  big: { color: colors.text, fontSize: 32, fontWeight: "700", marginVertical: spacing.xs, fontVariant: ["tabular-nums"] },
  change: { color: colors.muted, fontSize: 14, marginBottom: spacing.sm },
  add: { marginTop: spacing.md },
});
