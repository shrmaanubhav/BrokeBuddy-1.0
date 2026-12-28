import React, { useState } from "react";
import { KeyboardAvoidingView, Text, View } from "react-native";

import AuthHeader from "../components/AuthHeader";
import Icon from "../components/Icon";
import { Button, ErrorText, Input, Screen } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import { toE164 } from "../auth/phone";
import { loginErrorMessage } from "../auth/phoneLogin";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

export default function PhoneScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { newPhoneLogin } = useAuth();
  const [number, setNumber] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  const e164 = toE164(number);

  const send = async () => {
    if (!e164) {
      setError("Please enter your 10-digit mobile number.");
      return;
    }
    setError(null);
    setSending(true);
    try {
      await newPhoneLogin().sendCode(e164);
      navigation.navigate("Code", { phone: e164 });
    } catch (err) {
      setError(loginErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.content}>
        <AuthHeader title="Log in with your phone">Enter your mobile number and we'll text you a code.</AuthHeader>

        <View style={styles.row}>
          <View style={styles.prefix}>
            <Text style={styles.flag}>🇮🇳</Text>
            <Text style={styles.prefixText}>+91</Text>
          </View>
          <Input
            style={styles.input}
            value={number}
            onChangeText={(text) => {
              setNumber(text);
              setError(null);
            }}
            placeholder="98765 43210"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={16}
            accessibilityLabel="Mobile number"
            onSubmitEditing={send}
          />
        </View>
        <ErrorText>{error}</ErrorText>

        <Button title="Send code" onPress={send} loading={sending} disabled={!number.trim()} />
        <View style={styles.note}>
          <Icon name="ShieldCheck" size={15} color={colors.muted} />
          <Text style={styles.noteText}>Standard SMS charges may apply. Only Indian numbers for now.</Text>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { flex: 1, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  prefix: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  flag: { fontSize: 18 },
  prefixText: { color: colors.text, fontFamily: font.semibold, fontSize: 17 },
  input: { flex: 1 },
  note: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: spacing.md },
  noteText: { flexShrink: 1, color: colors.muted, fontFamily: font.regular, fontSize: 12.5 },
}));
