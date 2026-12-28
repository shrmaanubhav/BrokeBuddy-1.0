import React, { useLayoutEffect, useMemo, useState } from "react";
import { Alert, ScrollView, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage, fieldErrors } from "../api/endpoints";
import { Body, Button, ChipRow, ErrorText, Input, Label } from "../components/ui";
import { CATEGORIES, budgetLabel, categoryLabel, formatINR } from "../lib/format";
import { budgetPayload } from "../lib/transactionForm";
import { spacing, font } from "../theme";
import { makeStyles } from "../ThemeContext";

const PERIODS = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "WEEKLY", label: "Weekly (Mon–Sun)" },
];
const SCOPES = [{ value: null, label: "All spending" }, ...CATEGORIES.map((value) => ({ value, label: categoryLabel(value) }))];

/**
 * Add a budget, or change / delete one. A budget is one per period and scope:
 * saving a new one for a scope that already has one replaces its amount
 * (the server's PUT is create-or-replace), so the form says so first.
 */
export default function BudgetFormScreen({ navigation, route }) {
  const styles = useStyles();
  const original = route.params?.budget ?? null;
  const existing = route.params?.existing ?? [];
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const [period, setPeriod] = useState(original?.period ?? "MONTHLY");
  const [category, setCategory] = useState(original?.category ?? null);
  const [amount, setAmount] = useState(original ? String(original.amount) : "");
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: original ? budgetLabel(original) : "Add budget" });
  }, [navigation, original]);

  const clash = !original && existing.find((b) => b.period === period && (b.category ?? null) === category);

  const save = async () => {
    setMessage(null);
    const { payload, errors: problems } = budgetPayload({ period, category, amount });
    setErrors(problems);
    if (!payload) return;
    setSaving(true);
    try {
      await api.setBudget(payload);
      navigation.goBack();
    } catch (error) {
      setErrors(fieldErrors(error));
      setMessage(errorMessage(error, "Couldn't save the budget. Try again."));
      setSaving(false);
    }
  };

  const remove = () => {
    Alert.alert(`Delete the ${budgetLabel(original)} budget?`, "Your transactions aren't affected.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setMessage(null);
          setDeleting(true);
          try {
            await api.deleteBudget(original.id);
            navigation.goBack();
          } catch (error) {
            setMessage(errorMessage(error, "Couldn't delete the budget. Try again."));
            setDeleting(false);
          }
        },
      },
    ]);
  };

  const busy = saving || deleting;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {original ? null : (
        <>
          <Label>Period</Label>
          <ChipRow options={PERIODS} value={period} onChange={setPeriod} disabled={busy} />
          <Label>For</Label>
          <ChipRow options={SCOPES} value={category} onChange={setCategory} disabled={busy} />
          <ErrorText>{errors.period || errors.category}</ErrorText>
        </>
      )}

      <Label>Limit (₹)</Label>
      <Input
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder="e.g. 5000"
        accessibilityLabel="Budget limit in rupees"
        maxLength={13}
        editable={!busy}
      />
      <ErrorText>{errors.amount}</ErrorText>
      {clash ? (
        <Body style={styles.note}>
          You already have a {budgetLabel(clash)} budget of {formatINR(clash.amount)}. Saving replaces its limit.
        </Body>
      ) : null}

      <ErrorText>{message}</ErrorText>
      <Button title={original || clash ? "Save limit" : "Add budget"} onPress={save} loading={saving} disabled={deleting} />
      {original ? (
        <View style={styles.danger}>
          <Button title="Delete budget" kind="danger" onPress={remove} loading={deleting} disabled={saving} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  note: { color: colors.warning, fontFamily: font.regular, fontSize: 14 },
  danger: { marginTop: spacing.lg },
}));
