import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, AppState, ScrollView, Text, View } from "react-native";

import { errorMessage } from "../api/endpoints";
import Icon from "../components/Icon";
import { Body, Button, Card, ErrorText, Pill } from "../components/ui";
import { dayLabel } from "../lib/format";
import { inbox, smsSupported } from "../sms/inbox";
import { bankList } from "../sms/senders";
import { FIRST_IMPORT_DAYS } from "../sms/sync";
import { useSmsSync } from "../sms/useSmsSync";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The "Suggest categories" result, from { checked, updated }. */
export const suggestResultText = ({ checked, updated }) => {
  if (updated > 0) return `Suggested categories for ${plural(updated, "payment")}.`;
  if (checked === 0) return "Every payment has a category.";
  return "No suggestions found.";
};

/** "10 new, 2 already imported." */
export const resultText = ({ read, found, inserted, duplicates, rejected }) => {
  if (read === 0) return "No new bank SMS.";
  if (found === 0) return "No new payments.";
  const parts = [`${inserted} new`];
  if (duplicates) parts.push(`${duplicates} already imported`);
  if (rejected) parts.push(`${rejected} skipped`);
  return `${parts.join(", ")}.`;
};

const when = (millis) => {
  if (!millis) return "never";
  const date = new Date(millis);
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return date.toDateString() === new Date().toDateString() ? `today at ${time}` : `${date.toDateString().slice(4, 10)} at ${time}`;
};

/**
 * Turning bank SMS import on and off. Explains what is read and what is
 * uploaded before Android asks for the permission.
 */
/** One point of the privacy summary: an icon, a title and the detail. */
const Point = ({ icon, title, children }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.point}>
      <View style={styles.pointIcon}>
        <Icon name={icon} size={17} color={colors.accent} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.pointTitle}>{title}</Text>
        <Text style={styles.pointText}>{children}</Text>
      </View>
    </View>
  );
};

export default function SmsImportScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api, syncing, syncNow } = useSmsSync();
  const [state, setState] = useState(null); // { enabled, lastSyncedAt, permission }
  const [summary, setSummary] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  const refresh = useCallback(async () => {
    const [saved, permission] = await Promise.all([inbox.getState(), inbox.hasPermission()]);
    setState({ ...saved, permission });
    api.smsSummary().then(setSummary, () => setSummary(null));
  }, [api]);

  // Also when coming back from Android settings.
  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => subscription.remove();
  }, [refresh]);

  const importNow = async () => {
    setError(null);
    setMessage(null);
    try {
      setMessage(resultText(await syncNow()));
    } catch (err) {
      setError(err?.code === "NO_PERMISSION" ? "SMS permission is off. Turn it on in Settings." : errorMessage(err, "Couldn't import. Try again."));
    }
    refresh();
  };

  const turnOn = async () => {
    setError(null);
    setBlocked(false);
    const result = await inbox.requestPermission();
    if (result !== "granted") {
      setBlocked(result === "blocked");
      setError(result === "blocked" ? "SMS permission is blocked. Allow it in Settings → Permissions → SMS." : "SMS import stays off.");
      return;
    }
    await inbox.setState({ enabled: true });
    await refresh();
    importNow();
  };

  const suggestCategories = async () => {
    setError(null);
    setMessage(null);
    setSuggesting(true);
    try {
      setMessage(suggestResultText(await api.suggestCategories()));
    } catch (err) {
      setError(errorMessage(err, "Couldn't suggest categories. Try again."));
    }
    setSuggesting(false);
  };

  const deleteData = async () => {
    setBusy(true);
    setError(null);
    try {
      const { deleted } = await api.deleteSmsData();
      setMessage(`Deleted ${plural(deleted, "imported transaction")}.`);
    } catch (err) {
      setError(errorMessage(err, "Couldn't delete. Try again."));
    }
    setBusy(false);
    refresh();
  };

  const turnOff = () => {
    Alert.alert("Turn off SMS import?", "You can also delete what was imported.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Turn off",
        onPress: async () => {
          await inbox.setState({ enabled: false, lastSyncedAt: 0, lastCheckedAt: 0 });
          setMessage("SMS import is off.");
          refresh();
        },
      },
      {
        text: "Turn off and delete",
        style: "destructive",
        onPress: async () => {
          await inbox.setState({ enabled: false, lastSyncedAt: 0, lastCheckedAt: 0 });
          await deleteData();
        },
      },
    ]);
  };

  const confirmDelete = () =>
    Alert.alert("Delete imported SMS transactions?", "Transactions you added yourself and Gmail imports aren't affected.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: deleteData },
    ]);

  if (!smsSupported()) {
    return (
      <View style={styles.scroll}>
        <Body style={styles.content}>SMS import isn't available on this device.</Body>
      </View>
    );
  }
  if (!state) return <ActivityIndicator color={colors.primary} style={styles.spinner} accessibilityLabel="Loading" />;

  const on = state.enabled && state.permission;
  const lostPermission = state.enabled && !state.permission;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card style={styles.statusCard}>
        <View style={[styles.statusIcon, on && styles.statusIconOn]}>
          <Icon name="Smartphone" size={24} color={on ? colors.success : colors.accent} />
        </View>
        <View style={styles.flex}>
          <View style={styles.statusTop}>
            <Text style={styles.statusTitle}>Bank SMS import</Text>
            <Pill tone={on ? "down" : "neutral"} icon={on ? "Check" : undefined}>
              {on ? "On" : "Off"}
            </Pill>
          </View>
          {on ? (
            <>
              <Text style={styles.statusText}>Last checked {when(state.lastCheckedAt)}</Text>
              {summary ? (
                <Text style={styles.statusText}>
                  {summary.count
                    ? `${summary.count} imported · ${dayLabel(summary.firstDate)} – ${dayLabel(summary.lastDate)}`
                    : "Nothing imported yet"}
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.statusText}>Imports the last {FIRST_IMPORT_DAYS} days from your bank's texts.</Text>
          )}
        </View>
      </Card>

      {lostPermission ? (
        <ErrorText>SMS permission is off. Allow it in Settings.</ErrorText>
      ) : null}
      <ErrorText>{error}</ErrorText>
      {message ? (
        <View style={styles.message} accessibilityLiveRegion="polite">
          <Icon name="Check" size={16} color={colors.success} />
          <Text style={styles.messageText}>{message}</Text>
        </View>
      ) : null}

      {on ? (
        <>
          <Button title="Check for new messages" icon="Repeat" onPress={importNow} loading={syncing} disabled={busy} />
          <Button title="Turn off SMS import" kind="secondary" onPress={turnOff} disabled={syncing || busy} />
        </>
      ) : (
        <Button title="Turn on" onPress={turnOn} loading={syncing} disabled={busy} />
      )}
      {blocked || lostPermission ? <Button title="Open Settings" kind="secondary" onPress={inbox.openSettings} /> : null}

      {summary?.count ? (
        <Card style={styles.suggestCard}>
          <View style={styles.suggestTop}>
            <View style={styles.pointIcon}>
              <Icon name="Sparkles" size={17} color={colors.accent} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.pointTitle}>Sort payments</Text>
              <Text style={styles.pointText}>For payments still marked Other.</Text>
            </View>
          </View>
          <Button
            title="Suggest categories"
            kind="secondary"
            icon="Sparkles"
            onPress={suggestCategories}
            loading={suggesting}
            disabled={syncing || busy}
          />
        </Card>
      ) : null}

      <Text style={styles.sectionTitle}>Your privacy</Text>
      <Card>
        <Point icon="MessageSquareText" title="What is read">
          Only SMS from your bank. Other messages are ignored.
        </Point>
        <Point icon="ShieldCheck" title="What is saved">
          Amount, date, payee and reference number. The SMS text never leaves your phone.
        </Point>
        <Point icon="Check" title="Your control">
          Turn it off or delete imported payments anytime.
        </Point>
      </Card>

      {!on && summary?.count ? (
        <View style={styles.danger}>
          <Button title={`Delete ${plural(summary.count, "imported SMS transaction")}`} kind="danger" icon="Trash2" onPress={confirmDelete} loading={busy} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  spinner: { marginTop: spacing.xl },
  flex: { flex: 1 },
  text: { fontFamily: font.regular, fontSize: 14 },
  statusCard: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  statusIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  statusIconOn: { backgroundColor: colors.successSoft },
  statusTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginBottom: 4 },
  statusTitle: { color: colors.text, fontFamily: font.bold, fontSize: 17 },
  statusText: { color: colors.muted, fontFamily: font.regular, fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  message: { flexDirection: "row", gap: 8, backgroundColor: colors.successSoft, borderRadius: radius.md, padding: 12, marginBottom: spacing.md },
  messageText: { flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 13.5, lineHeight: 19 },
  sectionTitle: { color: colors.text, fontFamily: font.bold, fontSize: 18, marginTop: spacing.lg, marginBottom: spacing.sm },
  point: { flexDirection: "row", gap: 12, paddingVertical: 10 },
  pointIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  pointTitle: { color: colors.text, fontFamily: font.semibold, fontSize: 14.5, marginBottom: 2 },
  pointText: { color: colors.muted, fontFamily: font.regular, fontSize: 13, lineHeight: 19 },
  danger: { marginTop: spacing.lg },
  suggestCard: { marginTop: spacing.sm, gap: spacing.sm },
  suggestTop: { flexDirection: "row", gap: 12 },
}));
