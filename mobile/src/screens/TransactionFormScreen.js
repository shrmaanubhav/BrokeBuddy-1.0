import React, { useLayoutEffect, useMemo, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage, fieldErrors } from "../api/endpoints";
import AmountInput from "../components/AmountInput";
import CategoryGrid from "../components/CategoryGrid";
import CategoryIcon from "../components/CategoryIcon";
import Icon from "../components/Icon";
import { Button, Card, Chip, ErrorText, Input, Label, Segmented } from "../components/ui";
import {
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
  const { colors } = useTheme();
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
  const chooseCategory = (category) => setForm((f) => ({ ...f, category, categoryChosen: true }));
  const suggested = original?.categoryAuto === true && !form.categoryChosen;

  /**
   * After the user sets a spend's category: offer it for the payee's other
   * spends that are still Other or only suggested. Nothing changes unless
   * they tap "Set it" / "Set all".
   */
  const offerSamePayee = async (saved) => {
    let count = 0;
    try {
      ({ count } = await api.samePayee(saved.id));
    } catch {
      count = 0; // the change itself is saved; skip the offer
    }
    if (!count) {
      navigation.goBack();
      return;
    }
    const payee = saved.merchant || saved.upiId || "this payee";
    const label = categoryLabel(saved.category);
    const others = count === 1 ? "1 other payment" : `${count} other payments`;
    Alert.alert(
      `Set ${count === 1 ? "it" : `all ${count}`} to ${label}?`,
      `${payee} has ${others} that ${count === 1 ? "is" : "are"} still Other or only suggested. Categories you chose stay as they are.`,
      [
        { text: "Not now", style: "cancel", onPress: () => navigation.goBack() },
        {
          text: count === 1 ? "Set it" : "Set all",
          onPress: async () => {
            try {
              await api.applyToSamePayee(saved.id);
              navigation.goBack();
            } catch (error) {
              setMessage(errorMessage(error, "This one is saved, but the others couldn't be changed. Try again."));
              setSaving(false);
            }
          },
        },
      ],
      { cancelable: true, onDismiss: () => navigation.goBack() }
    );
  };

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
      if (original) {
        const saved = await api.updateTransaction(original.id, payload);
        if (payload.category && saved?.debited !== false) {
          await offerSamePayee(saved);
          return;
        }
      } else {
        await api.createTransaction(payload);
      }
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

          <AmountInput value={form.amount} onChangeText={set("amount")} positive={!form.debited} editable={!busy} autoFocus={!original} />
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
          <Text style={[styles.importedAmount, original.debited === false && styles.received]}>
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
      {suggested ? (
        <View style={styles.suggested}>
          <Icon name="Sparkles" size={15} color={colors.accent} />
          <Text style={styles.suggestedText}>Suggested by BrokeBuddy. Tap a category to confirm it or pick another.</Text>
        </View>
      ) : null}
      <CategoryGrid value={form.category} onChange={chooseCategory} disabled={busy} />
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
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.sm },
  imported: { alignItems: "center", paddingVertical: spacing.lg, gap: 4 },
  received: { color: colors.success },
  importedAmount: { color: colors.text, fontFamily: font.extrabold, fontSize: 32, marginTop: spacing.sm, fontVariant: ["tabular-nums"] },
  payee: { color: colors.text, fontFamily: font.semibold, fontSize: 17 },
  meta: { color: colors.muted, fontFamily: font.regular, fontSize: 13.5 },
  lockNote: { flexDirection: "row", gap: 8, marginTop: spacing.md, backgroundColor: colors.background, borderRadius: radius.md, padding: 12 },
  lockText: { flex: 1, color: colors.muted, fontFamily: font.regular, fontSize: 12.5, lineHeight: 18 },
  suggested: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: spacing.sm },
  suggestedText: { flex: 1, color: colors.muted, fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.8 },
  danger: { marginTop: spacing.md },
}));
