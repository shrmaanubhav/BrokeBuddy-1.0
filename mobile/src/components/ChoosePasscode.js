import React, { useState } from "react";
import { Text, View } from "react-native";

import PasscodePad from "./PasscodePad";
import { font, spacing } from "../theme";
import { makeStyles } from "../ThemeContext";

/**
 * Choosing a new passcode: enter it, then enter it again. Calls
 * onChosen(code) once both match; if that throws, shows `saveError`.
 */
export default function ChoosePasscode({ onChosen, title = "Choose a 4-digit passcode", hint, saveError = "Couldn't save the passcode. Try again." }) {
  const styles = useStyles();
  const [first, setFirst] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const onCode = async (code) => {
    if (first == null) {
      setError(null);
      setFirst(code);
      return;
    }
    if (code !== first) {
      setFirst(null);
      setError("Those didn't match. Choose a passcode again.");
      return;
    }
    setBusy(true);
    try {
      await onChosen(code);
    } catch {
      setFirst(null);
      setError(saveError);
    }
    setBusy(false);
  };

  const confirming = first != null;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title} accessibilityRole="header">
        {confirming ? "Enter it again" : title}
      </Text>
      <Text style={styles.hint}>{confirming ? "To make sure it's the one you meant." : hint || " "}</Text>
      <PasscodePad onComplete={onCode} disabled={busy} error={error} resetKey={confirming ? "confirm" : "new"} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: "center" },
  title: { color: colors.text, fontFamily: font.extrabold, fontSize: 22, textAlign: "center" },
  hint: { color: colors.muted, fontFamily: font.regular, fontSize: 14, marginTop: 6, textAlign: "center", paddingHorizontal: spacing.md },
}));
