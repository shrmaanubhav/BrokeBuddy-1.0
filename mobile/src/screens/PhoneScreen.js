import React, { useState } from "react";
import { KeyboardAvoidingView, Text, View } from "react-native";

import { Body, Button, ErrorText, Input, Screen, Title } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import { toE164 } from "../auth/phone";
import { loginErrorMessage } from "../auth/phoneLogin";
import { spacing, font } from "../theme";
import { makeStyles } from "../ThemeContext";

export default function PhoneScreen({ navigation }) {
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
        <Title>Welcome to BrokeBuddy</Title>
        <Body>Enter your mobile number. We'll text you a code to log in.</Body>

        <View style={styles.row}>
          <Text style={styles.prefix}>+91</Text>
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
        <Body style={styles.note}>Standard SMS charges may apply. Only Indian numbers for now.</Body>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { flex: 1, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start" },
  prefix: { color: colors.text, fontFamily: font.regular, fontSize: 18, paddingVertical: 14, paddingRight: spacing.sm },
  input: { flex: 1 },
  note: { marginTop: spacing.md, fontFamily: font.regular, fontSize: 13 },
}));
