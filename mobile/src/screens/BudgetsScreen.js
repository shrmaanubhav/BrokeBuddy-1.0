import React, { useMemo } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import BudgetCard from "../components/BudgetCard";
import { Body, Button, EmptyState, ErrorText, Screen, Title } from "../components/ui";
import { sortBudgets } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

export default function BudgetsScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const { data, error, loading, refreshing, refresh } = useRemote(() => api.budgets().then(sortBudgets), [api]);
  const budgets = data ?? [];
  const existing = budgets.map(({ id, period, category, amount, updatedAt }) => ({ id, period, category, amount, updatedAt }));

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <Title>Budgets</Title>
        <Button title="+ Add" kind="secondary" onPress={() => navigation.navigate("BudgetForm", { existing })} />
      </View>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={styles.list}
      >
        <Body>Weekly budgets run Monday to Sunday. Spending counts every debit in the period, by Indian date.</Body>
        <ErrorText>{error}</ErrorText>
        {loading && !data ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading budgets" /> : null}
        {data && budgets.length === 0 ? (
          <EmptyState>No budgets yet. Add one for all your spending or a single category.</EmptyState>
        ) : null}
        {budgets.map((budget) => (
          <BudgetCard key={budget.id} budget={budget} onPress={() => navigation.navigate("BudgetForm", { budget, existing })} />
        ))}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  list: { paddingBottom: spacing.xl },
}));
