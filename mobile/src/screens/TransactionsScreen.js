import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import { Button, ChipRow, EmptyState, ErrorText, Input, Screen, Title } from "../components/ui";
import TransactionRow from "../components/TransactionRow";
import { todayInIndia } from "../lib/format";
import { useRemote } from "../lib/useRemote";
import { colors, spacing, font } from "../theme";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "spent", label: "Spent" },
  { value: "received", label: "Received" },
];
const debitedFor = { all: undefined, spent: true, received: false };

export default function TransactionsScreen({ navigation }) {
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
  const filtered = query || filter !== "all";

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <Title>Transactions</Title>
        <Button title="+ Add" kind="secondary" onPress={() => navigation.navigate("TransactionForm")} />
      </View>
      <Input
        value={search}
        onChangeText={setSearch}
        placeholder="Search payee, UPI ID or notes"
        accessibilityLabel="Search transactions"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={200}
        style={styles.search}
      />
      <ChipRow options={FILTERS} value={filter} onChange={setFilter} />
      <ErrorText>{error}</ErrorText>
      {loading && !data ? (
        <ActivityIndicator color={colors.primary} style={styles.spinner} accessibilityLabel="Loading transactions" />
      ) : (
        <FlatList
          data={data?.transactions ?? []}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <TransactionRow
              transaction={item}
              nicknames={data?.nicknames}
              today={today}
              onPress={() => navigation.navigate("TransactionForm", { transaction: item })}
            />
          )}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
          ListEmptyComponent={
            data ? (
              <EmptyState>
                {filtered ? "No transactions match." : "No transactions yet. Add one, or turn on bank SMS import in Account (tap your initial on Home)."}
              </EmptyState>
            ) : null
          }
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: 0 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  search: { fontFamily: font.regular, fontSize: 16, marginBottom: spacing.sm },
  spinner: { marginTop: spacing.xl },
});
