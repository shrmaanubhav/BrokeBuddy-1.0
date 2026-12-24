import React, { useEffect, useMemo, useState } from "react";
import { RefreshControl, SectionList, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import { EmptyState, ErrorText, IconButton, Input, Screen, Segmented, Skeleton, Title } from "../components/ui";
import TransactionRow from "../components/TransactionRow";
import { formatINR, groupByDay, todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "spent", label: "Spent" },
  { value: "received", label: "Received" },
];
const debitedFor = { all: undefined, spent: true, received: false };

// The day's totals beside its heading: what was spent and, if any, received.
const dayTotal = ({ spent, received }) =>
  [spent ? `−${formatINR(spent, { decimals: 0 })}` : null, received ? `+${formatINR(received, { decimals: 0 })}` : null].filter(Boolean);

export default function TransactionsScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  // Search as the user types, but not on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, error, loading, refreshing, refresh } = useRemote(async () => {
    const [transactions, nicknames] = await Promise.all([
      api.transactions({ query, debited: debitedFor[filter] }),
      api.nicknames().catch(() => ({})),
    ]);
    return { transactions, nicknames };
  }, [api, query, filter]);

  const today = todayInIndia();
  const sections = useMemo(() => groupByDay(data?.transactions, today), [data, today]);
  const filtered = query || filter !== "all";

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <Title>Activity</Title>
        <IconButton icon="Plus" tone="primary" label="Add transaction" size={44} onPress={() => navigation.navigate("TransactionForm")} />
      </View>
      <Input
        icon="Search"
        value={search}
        onChangeText={setSearch}
        placeholder="Search payee, UPI ID or notes"
        accessibilityLabel="Search transactions"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={200}
      />
      <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <View style={styles.skeletons} accessibilityLabel="Loading transactions">
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={styles.skeletonRow}>
              <Skeleton width={42} height={42} radius={21} />
              <View style={styles.skeletonText}>
                <Skeleton width="55%" height={14} />
                <Skeleton width="35%" height={11} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled
          renderSectionHeader={({ section }) => (
            <View style={styles.dayHeader} accessibilityRole="header">
              <Text style={styles.dayTitle}>{section.title}</Text>
              <Text style={styles.dayTotal}>
                {dayTotal(section).map((part, i) => (
                  <Text key={part} style={part.startsWith("+") ? styles.received : null}>
                    {i ? "  " : ""}
                    {part}
                  </Text>
                ))}
              </Text>
            </View>
          )}
          renderItem={({ item, index, section }) => (
            <View
              style={[
                styles.item,
                index === 0 && styles.itemFirst,
                index === section.data.length - 1 && styles.itemLast,
              ]}
            >
              <TransactionRow
                transaction={item}
                nicknames={data?.nicknames}
                today={today}
                showDate={false}
                onPress={() => navigation.navigate("TransactionForm", { transaction: item })}
              />
            </View>
          )}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.primary]} progressBackgroundColor={colors.surface} />
          }
          ListEmptyComponent={
            data ? (
              filtered ? (
                <EmptyState icon="Search" title="Nothing matches">
                  Try another search or filter.
                </EmptyState>
              ) : (
                <EmptyState icon="ReceiptText" title="No transactions yet">
                  Tap + to add one, or turn on bank SMS import from Home.
                </EmptyState>
              )
            ) : null
          }
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={20}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm },
  list: { paddingBottom: spacing.lg },
  dayHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    backgroundColor: colors.background,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    paddingHorizontal: 4,
  },
  dayTitle: { color: colors.textSoft, fontSize: 13.5, fontFamily: font.bold },
  dayTotal: { color: colors.muted, fontSize: 12.5, fontFamily: font.semibold, fontVariant: ["tabular-nums"] },
  received: { color: colors.success },
  item: { backgroundColor: colors.surface, borderColor: colors.border, borderLeftWidth: 1, borderRightWidth: 1, paddingHorizontal: 6 },
  itemFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: 4 },
  itemLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, paddingBottom: 4 },
  skeletons: { marginTop: spacing.md, gap: 18 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  skeletonText: { flex: 1, gap: 8 },
}));
