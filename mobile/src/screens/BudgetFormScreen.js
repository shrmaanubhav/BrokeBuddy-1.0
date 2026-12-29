import React, { useLayoutEffect, useMemo, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage, fieldErrors } from "../api/endpoints";
import AmountInput from "../components/AmountInput";
import CategoryGrid from "../components/CategoryGrid";
import Icon from "../components/Icon";
import { Button, ErrorText, Label, Segmented } from "../components/ui";
import { budgetLabel, formatINR } from "../lib/format";
import { budgetPayload } from "../lib/transactionForm";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const PERIODS = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "WEEKLY", label: "Weekly" },
];

/**
 * Add a budget, or change / delete one. A budget is one per period and scope:
 * saving a new one for a scope that already has one replaces its amount
 * (the server's PUT is create-or-replace), so the form says so first.
 */
export default function BudgetFormScreen({ navigation, route }) {
  const { colors } = useTheme();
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
          <Segmented options={PERIODS} value={period} onChange={busy ? () => {} : setPeriod} />
          <Text style={styles.periodNote}>
            {period === "WEEKLY" ? "Runs Monday to Sunday." : "Runs from the 1st to the end of the month."}
          </Text>
        </>
      )}

      <Label style={styles.limitLabel}>Limit</Label>
      <AmountInput value={amount} onChangeText={setAmount} editable={!busy} autoFocus={!original} label="Budget limit in rupees" />
      <ErrorText>{errors.amount}</ErrorText>

      {original ? null : (
        <>
          <Label>For</Label>
          <CategoryGrid value={category} onChange={setCategory} disabled={busy} allLabel="All spending" />
          <ErrorText>{errors.period || errors.category}</ErrorText>
        </>
      )}

      {clash ? (
        <View style={styles.note} accessibilityRole="alert">
          <Icon name="CircleAlert" size={16} color={colors.warning} />
          <Text style={styles.noteText}>
            You already have a {budgetLabel(clash)} budget of {formatINR(clash.amount)}. Saving replaces its limit.
          </Text>
        </View>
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
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  periodNote: { color: colors.muted, fontFamily: font.regular, fontSize: 13, textAlign: "center", marginTop: -6 },
  limitLabel: { textAlign: "center", marginTop: spacing.md, marginBottom: -spacing.sm },
  note: { flexDirection: "row", gap: 8, backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: 12, marginBottom: spacing.md },
  noteText: { flex: 1, color: colors.warning, fontFamily: font.medium, fontSize: 13.5, lineHeight: 19 },
  danger: { marginTop: spacing.md },
}));
