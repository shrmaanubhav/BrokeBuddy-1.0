import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import Icon from "./Icon";
import { Button } from "./ui";
import { ACTION_STATES, kindText, timeLeft } from "../lib/chat";
import { radius, spacing, font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const STATUS_ICON = { [ACTION_STATES.DONE]: "Check", [ACTION_STATES.CANCELLED]: "X", [ACTION_STATES.CLOSED]: "X" };
const STATUS_TEXT = {
  [ACTION_STATES.DONE]: "Done",
  [ACTION_STATES.CANCELLED]: "Cancelled",
  [ACTION_STATES.CLOSED]: "No longer available",
};

/**
 * Confirm / Cancel for a change BUD prepared. Nothing changes until the user
 * presses Confirm; the server then reports what happened in the chat.
 */
export default function ActionCard({ action, onConfirm, onCancel, onExpire }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const text = kindText(action.kind);
  const waiting = action.state === ACTION_STATES.PENDING || action.state === ACTION_STATES.WORKING;
  const working = action.state === ACTION_STATES.WORKING;
  const [left, setLeft] = useState(() => timeLeft(action.expiresAt));

  // Count down while it waits; once it runs out the server would refuse anyway.
  useEffect(() => {
    if (!waiting) return undefined;
    const tick = () => {
      const next = timeLeft(action.expiresAt);
      setLeft(next);
      if (next === null && action.state === ACTION_STATES.PENDING) onExpire?.();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [waiting, action.expiresAt, action.state, onExpire]);

  const status = !waiting ? STATUS_TEXT[action.state] : working ? "Working…" : `${left} · nothing changes until you confirm`;

  return (
    <View style={[styles.card, text.danger && styles.danger, !waiting && styles.finished]} accessibilityLabel={text.title}>
      <View style={styles.titleRow}>
        <Icon name={text.danger ? "Trash2" : "ShieldCheck"} size={17} color={text.danger ? colors.error : colors.accent} />
        <Text style={styles.title}>{text.title}</Text>
      </View>
      <Text style={styles.summary}>{action.summary}</Text>
      {waiting ? (
        <View style={styles.buttons}>
          <Button
            title={text.confirm}
            kind={text.danger ? "danger" : "primary"}
            onPress={onConfirm}
            loading={working}
            style={styles.button}
          />
          <Button title="Cancel" kind="secondary" onPress={onCancel} disabled={working} style={styles.button} />
        </View>
      ) : null}
      <View style={styles.statusRow}>
        {waiting ? null : <Icon name={STATUS_ICON[action.state]} size={14} color={action.state === ACTION_STATES.DONE ? colors.success : colors.muted} />}
        <Text style={[styles.status, action.state === ACTION_STATES.DONE && styles.done]} accessibilityLiveRegion="polite">
          {status}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.primarySoft,
  },
  danger: { borderColor: colors.error, backgroundColor: colors.errorSoft },
  finished: { borderColor: colors.border, backgroundColor: colors.background },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: spacing.xs },
  title: { flex: 1, color: colors.text, fontFamily: font.bold, fontSize: 15 },
  summary: { color: colors.text, fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  buttons: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  button: { flex: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  status: { flex: 1, color: colors.muted, fontFamily: font.regular, fontSize: 12 },
  done: { color: colors.success, fontFamily: font.semibold },
}));
