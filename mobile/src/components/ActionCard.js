import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Button } from "./ui";
import { ACTION_STATES, kindText, timeLeft } from "../lib/chat";
import { radius, spacing, font } from "../theme";
import { makeStyles } from "../ThemeContext";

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
      <Text style={styles.title}>{text.title}</Text>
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
      <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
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
    backgroundColor: colors.background,
  },
  danger: { borderColor: colors.error },
  finished: { borderColor: colors.border },
  title: { color: colors.text, fontFamily: font.bold, fontSize: 15, marginBottom: spacing.xs },
  summary: { color: colors.text, fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  buttons: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  button: { flex: 1 },
  status: { color: colors.muted, fontFamily: font.regular, fontSize: 12, marginTop: spacing.sm },
}));
