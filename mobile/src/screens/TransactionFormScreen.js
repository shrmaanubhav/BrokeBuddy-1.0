import React, { useLayoutEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage, fieldErrors } from "../api/endpoints";
import CategoryIcon from "../components/CategoryIcon";
import Icon from "../components/Icon";
import { Button, Card, Chip, ErrorText, Input, Label, Segmented } from "../components/ui";
import {
  CATEGORIES,
  categoryLabel,
  dateOf,
  dayHeading,
  formatINR,
  isoToPickerDate,
  pickerDateToIso,
  relativeDay,
  shiftDay,
  sourceLabel,
  todayInIndia,
} from "../lib/format";
import { MAX_MERCHANT, MAX_NOTES, createPayload, editPayload, formFor } from "../lib/transactionForm";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const DIRECTIONS = [
  { value: true, label: "Spent" },
  { value: false, label: "Received" },
];

/** Add a manual transaction, or edit one (an imported one: category and notes only). */
export default function TransactionFormScreen({ navigation, route }) {
  const { colors, categoryStyle } = useTheme();
  const styles = useStyles();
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
  const otherDay = form.transactionDate !== today && form.transactionDate !== shiftDay(today, -1);

  const pickDate = () => {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(form.transactionDate) && form.transactionDate <= today;
    DateTimePickerAndroid.open({
      value: isoToPickerDate(valid ? form.transactionDate : today),
      maximumDate: isoToPickerDate(today),
      mode: "date",
      // Called only when the user picks a date (not on cancel).
      onValueChange: (event, date) => {
        if (date) set("transactionDate")(pickerDateToIso(date));
      },
    });
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {form.manual ? (
        <>
          <Segmented options={DIRECTIONS} value={form.debited} onChange={busy ? () => {} : set("debited")} />

          <View style={styles.amountBox}>
            <Text style={[styles.rupee, !form.debited && styles.receivedText]}>₹</Text>
            <TextInput
              value={form.amount}
              onChangeText={set("amount")}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.faint}
              accessibilityLabel="Amount in rupees"
              maxLength={13}
              editable={!busy}
              autoFocus={!original}
              style={[styles.amountInput, !form.debited && styles.receivedText]}
            />
          </View>
          <ErrorText>{errors.amount}</ErrorText>

          <Label>{form.debited ? "Paid to" : "Received from"}</Label>
          <Input
            icon={form.debited ? "ArrowUpRight" : "ArrowDownLeft"}
            value={form.merchant}
            onChangeText={set("merchant")}
            placeholder="e.g. Swiggy"
            accessibilityLabel={form.debited ? "Paid to" : "Received from"}
            maxLength={MAX_MERCHANT}
            editable={!busy}
          />
          <ErrorText>{errors.merchant}</ErrorText>

          <Label>Date</Label>
          <View style={styles.dates}>
            {[
              { value: today, label: "Today" },
              { value: shiftDay(today, -1), label: "Yesterday" },
            ].map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={form.transactionDate === option.value}
                onPress={() => set("transactionDate")(option.value)}
                disabled={busy}
              />
            ))}
            <Chip
              icon="Calendar"
              label={otherDay ? dayHeading(form.transactionDate, today) : "Pick a date"}
              selected={otherDay}
              onPress={pickDate}
              disabled={busy}
            />
          </View>
          <ErrorText>{errors.transactionDate}</ErrorText>
        </>
      ) : (
        <Card style={styles.imported}>
          <CategoryIcon category={form.category} received={original.debited === false} size={52} />
          <Text style={[styles.importedAmount, original.debited === false && styles.receivedText]}>
            {formatINR(original.debited === false ? original.amount : -original.amount, { sign: original.debited === false })}
          </Text>
          <Text style={styles.payee}>{original.merchant || original.upiId || "Unknown"}</Text>
          {original.upiId && original.merchant ? <Text style={styles.meta}>{original.upiId}</Text> : null}
          <Text style={styles.meta}>
            {relativeDay(dateOf(original), today)} · from {sourceLabel(original.source) === "SMS" ? "bank SMS" : "bank email"}
          </Text>
          <View style={styles.lockNote}>
            <Icon name="ShieldCheck" size={15} color={colors.muted} />
            <Text style={styles.lockText}>Amount, date and payee come from your bank, so only the category and notes can be changed.</Text>
          </View>
        </Card>
      )}

      <Label>Category</Label>
      <View style={styles.grid} accessibilityRole="radiogroup">
        {CATEGORIES.map((value) => {
          const selected = form.category === value;
          return (
            <Pressable
              key={value}
              onPress={() => set("category")(value)}
              disabled={busy}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: busy }}
              accessibilityLabel={categoryLabel(value)}
              style={({ pressed }) => [
                styles.tile,
                selected && { borderColor: categoryStyle[value].color, backgroundColor: `${categoryStyle[value].color}14` },
                pressed && styles.pressed,
              ]}
            >
              <CategoryIcon category={value} size={38} />
              <Text style={[styles.tileText, selected && styles.tileTextSelected]} numberOfLines={1}>
                {categoryLabel(value)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorText>{errors.category}</ErrorText>

      <Label>Notes</Label>
      <Input
        icon="SquarePen"
        value={form.notes}
        onChangeText={set("notes")}
        placeholder="Optional"
        accessibilityLabel="Notes"
        multiline
        maxLength={MAX_NOTES}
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

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  amountBox: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: spacing.md },
  rupee: { color: colors.muted, fontSize: 34, fontFamily: font.bold, marginRight: 4 },
  amountInput: { color: colors.text, fontSize: 48, fontFamily: font.extrabold, minWidth: 80, padding: 0, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  receivedText: { color: colors.success },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.sm },
  imported: { alignItems: "center", paddingVertical: spacing.lg, gap: 4 },
  importedAmount: { color: colors.text, fontFamily: font.extrabold, fontSize: 32, marginTop: spacing.sm, fontVariant: ["tabular-nums"] },
  payee: { color: colors.text, fontFamily: font.semibold, fontSize: 17 },
  meta: { color: colors.muted, fontFamily: font.regular, fontSize: 13.5 },
  lockNote: { flexDirection: "row", gap: 8, marginTop: spacing.md, backgroundColor: colors.background, borderRadius: radius.md, padding: 12 },
  lockText: { flex: 1, color: colors.muted, fontFamily: font.regular, fontSize: 12.5, lineHeight: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: spacing.sm },
  tile: {
    width: "31%",
    flexGrow: 1,
    alignItems: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tileText: { color: colors.muted, fontFamily: font.semibold, fontSize: 12.5 },
  tileTextSelected: { color: colors.text },
  pressed: { opacity: 0.8 },
  danger: { marginTop: spacing.md },
}));
