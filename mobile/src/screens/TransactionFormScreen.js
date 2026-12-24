import React, { useLayoutEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage, fieldErrors } from "../api/endpoints";
import { Body, Button, Card, ChipRow, ErrorText, Input, Label } from "../components/ui";
import { CATEGORIES, categoryLabel, dateOf, formatINR, relativeDay, shiftDay, sourceLabel, todayInIndia } from "../lib/format";
import { MAX_MERCHANT, MAX_NOTES, createPayload, editPayload, formFor } from "../lib/transactionForm";
import { colors, spacing, font } from "../theme";

const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value, label: categoryLabel(value) }));
const DIRECTIONS = [
  { value: true, label: "Spent" },
  { value: false, label: "Received" },
];

/** Add a manual transaction, or edit one (an imported one: category and notes only). */
export default function TransactionFormScreen({ navigation, route }) {
  const original = route.params?.transaction ?? null;
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const today = todayInIndia();
  const [form, setForm] = useState(() => formFor(original, today));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: original ? "Edit transaction" : "Add transaction" });
  }, [navigation, original]);

  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));

  const save = async () => {
    setMessage(null);
    const { payload, errors: problems } = original ? editPayload(original, form, today) : createPayload(form, today);
    setErrors(problems);
    if (Object.keys(problems).length) return;
    if (original && Object.keys(payload).length === 0) {
      navigation.goBack();
      return;
    }
    setSaving(true);
    try {
      if (original) await api.updateTransaction(original.id, payload);
      else await api.createTransaction(payload);
      navigation.goBack();
    } catch (error) {
      setErrors(fieldErrors(error));
      setMessage(errorMessage(error, "Couldn't save the transaction. Try again."));
      setSaving(false);
    }
  };

  const remove = () => {
    Alert.alert("Delete this transaction?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setMessage(null);
          setDeleting(true);
          try {
            await api.deleteTransaction(original.id);
            navigation.goBack();
          } catch (error) {
            setMessage(errorMessage(error, "Couldn't delete the transaction. Try again."));
            setDeleting(false);
          }
        },
      },
    ]);
  };

  const busy = saving || deleting;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {form.manual ? (
        <>
          <ChipRow options={DIRECTIONS} value={form.debited} onChange={set("debited")} disabled={busy} />

          <Label>Amount (₹)</Label>
          <Input
            value={form.amount}
            onChangeText={set("amount")}
            keyboardType="decimal-pad"
            placeholder="0"
            accessibilityLabel="Amount in rupees"
            maxLength={13}
            editable={!busy}
          />
          <ErrorText>{errors.amount}</ErrorText>

          <Label>{form.debited ? "Paid to" : "Received from"}</Label>
          <Input
            value={form.merchant}
            onChangeText={set("merchant")}
            placeholder="e.g. Swiggy"
            accessibilityLabel={form.debited ? "Paid to" : "Received from"}
            maxLength={MAX_MERCHANT}
            editable={!busy}
          />
          <ErrorText>{errors.merchant}</ErrorText>

          <Label>Date</Label>
          <ChipRow
            options={[
              { value: today, label: "Today" },
              { value: shiftDay(today, -1), label: "Yesterday" },
            ]}
            value={form.transactionDate}
            onChange={set("transactionDate")}
            disabled={busy}
          />
          <Input
            value={form.transactionDate}
            onChangeText={set("transactionDate")}
            placeholder="YYYY-MM-DD"
            accessibilityLabel="Date, as year-month-day"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            editable={!busy}
          />
          <ErrorText>{errors.transactionDate}</ErrorText>
        </>
      ) : (
        <Card>
          <Text style={styles.amount}>{formatINR(original.debited === false ? original.amount : -original.amount, { sign: original.debited === false })}</Text>
          <Text style={styles.payee}>{original.merchant || original.upiId || "Unknown"}</Text>
          {original.upiId && original.merchant ? <Body style={styles.meta}>{original.upiId}</Body> : null}
          <Body style={styles.meta}>
            {relativeDay(dateOf(original), today)} · from {sourceLabel(original.source) === "SMS" ? "bank SMS" : "bank email"}
          </Body>
          <Body style={styles.meta}>Amount, date and payee come from your bank, so only the category and notes can be changed.</Body>
        </Card>
      )}

      <Label>Category</Label>
      <ChipRow options={CATEGORY_OPTIONS} value={form.category} onChange={set("category")} disabled={busy} />
      <ErrorText>{errors.category}</ErrorText>

      <Label>Notes</Label>
      <Input
        value={form.notes}
        onChangeText={set("notes")}
        placeholder="Optional"
        accessibilityLabel="Notes"
        multiline
        maxLength={MAX_NOTES}
        style={styles.notes}
        editable={!busy}
      />
      <ErrorText>{errors.notes}</ErrorText>

      <ErrorText>{message}</ErrorText>
      <Button title={original ? "Save changes" : "Add transaction"} onPress={save} loading={saving} disabled={deleting} />
      {original && form.manual ? (
        <View style={styles.danger}>
          <Button title="Delete transaction" kind="danger" onPress={remove} loading={deleting} disabled={saving} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  amount: { color: colors.text, fontFamily: font.bold, fontSize: 28 },
  payee: { color: colors.text, fontFamily: font.regular, fontSize: 17, marginTop: spacing.xs, marginBottom: spacing.sm },
  meta: { marginBottom: spacing.xs, fontFamily: font.regular, fontSize: 14 },
  notes: { fontFamily: font.regular, fontSize: 16, minHeight: 80, textAlignVertical: "top" },
  danger: { marginTop: spacing.lg },
});
