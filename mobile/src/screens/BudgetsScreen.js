import React, { useMemo } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import BudgetCard from "../components/BudgetCard";
import Icon from "../components/Icon";
import { Button, Card, EmptyState, ErrorText, IconButton, Screen, SectionTitle, Skeleton, Title } from "../components/ui";
import { budgetTone, sortBudgets } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const SECTIONS = [
  { period: "MONTHLY", title: "Monthly" },
  { period: "WEEKLY", title: "Weekly · Monday to Sunday" },
];

export default function BudgetsScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const { data, error, loading, refreshing, refresh } = useRemote(() => api.budgets().then(sortBudgets), [api]);
  const budgets = data ?? [];
  const existing = budgets.map(({ id, period, category, amount, updatedAt }) => ({ id, period, category, amount, updatedAt }));
  const add = () => navigation.navigate("BudgetForm", { existing });

  // How many are near or past their limit, for the line under the title.
  const over = budgets.filter((b) => budgetTone(b) === "over").length;
  const near = budgets.filter((b) => budgetTone(b) === "warning").length;
  const status =
    over || near
      ? [over ? `${over} over the limit` : null, near ? `${near} close to it` : null].filter(Boolean).join(" · ")
      : budgets.length
        ? "All on track"
        : null;

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Title style={styles.title}>Budgets</Title>
          {status ? (
            <View style={styles.statusRow}>
              <Icon name={over ? "CircleAlert" : near ? "CircleAlert" : "Check"} size={15} color={over ? colors.error : near ? colors.warning : colors.success} />
              <Text style={[styles.status, { color: over ? colors.error : near ? colors.warning : colors.success }]}>{status}</Text>
            </View>
          ) : null}
        </View>
        <IconButton icon="Plus" tone="primary" label="Add budget" size={44} onPress={add} />
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
        contentContainerStyle={styles.list}
      >
        <ErrorText>{error}</ErrorText>
        {loading && !data ? (
          <View accessibilityLabel="Loading budgets">
            {[0, 1].map((i) => (
              <Card key={i}>
                <View style={styles.skeletonTop}>
                  <Skeleton width={36} height={36} radius={18} />
                  <View style={styles.flex}>
                    <Skeleton width="50%" height={14} />
                    <Skeleton width="35%" height={12} style={styles.gapTop} />
                  </View>
                </View>
                <Skeleton height={8} radius={radius.pill} style={styles.gapTop} />
              </Card>
            ))}
          </View>
        ) : null}
        {data && budgets.length === 0 ? (
          <Card>
            <EmptyState icon="PiggyBank" title="No budgets yet">
              Set a monthly or weekly limit for all your spending or one category, and see how you're doing at a glance.
            </EmptyState>
            <Button title="Add a budget" icon="Plus" onPress={add} />
          </Card>
        ) : null}
        {SECTIONS.map(({ period, title }) => {
          const list = budgets.filter((b) => b.period === period);
          if (!list.length) return null;
          return (
            <View key={period}>
              <SectionTitle>{title}</SectionTitle>
              {list.map((budget) => (
                <BudgetCard key={budget.id} budget={budget} showPeriod={false} onPress={() => navigation.navigate("BudgetForm", { budget, existing })} />
              ))}
            </View>
          );
        })}
        {budgets.length ? <Text style={styles.footnote}>Spending counts every debit in the period, by Indian date.</Text> : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.xs },
  flex: { flex: 1 },
  title: { marginBottom: 2 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  status: { fontFamily: font.semibold, fontSize: 13.5 },
  list: { paddingBottom: spacing.xl },
  skeletonTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  gapTop: { marginTop: 10 },
  footnote: { color: colors.faint, fontFamily: font.regular, fontSize: 12.5, textAlign: "center", marginTop: spacing.md },
}));
