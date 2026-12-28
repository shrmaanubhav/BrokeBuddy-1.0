import React, { useState } from "react";
import { KeyboardAvoidingView, View } from "react-native";

import AuthHeader from "../components/AuthHeader";
import { Button, ErrorText, Input, Screen } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import { formatPhone, isSixDigitCode } from "../auth/phone";
import { loginErrorMessage } from "../auth/phoneLogin";
import { font, spacing } from "../theme";
import { makeStyles } from "../ThemeContext";

export default function CodeScreen({ navigation, route }) {
  const styles = useStyles();
  const { phoneLogin, completeLogin } = useAuth();
  const { phone } = route.params;
  const [code, setCode] = useState("");
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);

  const confirm = async () => {
    if (!isSixDigitCode(code)) {
      setError("Please enter the 6-digit code.");
      return;
    }
    setError(null);
    setChecking(true);
    try {
      const result = await phoneLogin.current.confirmCode(code);
      if (result.needsName) navigation.replace("Name");
      else await completeLogin(result.session);
    } catch (err) {
      setError(loginErrorMessage(err));
      setChecking(false);
    }
  };

  const resend = async () => {
    setError(null);
    setResending(true);
    try {
      await phoneLogin.current.sendCode(phone);
      setCode("");
    } catch (err) {
      setError(loginErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.content}>
        <AuthHeader icon="MessageSquareText" title="Enter the code">
          We sent a 6-digit code to {formatPhone(phone)}.
        </AuthHeader>

        <Input
          value={code}
          onChangeText={(text) => {
            setCode(text.replace(/\D/g, "").slice(0, 6));
            setError(null);
          }}
          placeholder="123456"
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={6}
          autoFocus
          accessibilityLabel="Code from SMS"
          inputStyle={styles.code}
          onSubmitEditing={confirm}
        />
        <ErrorText>{error}</ErrorText>

        <Button title="Log in" onPress={confirm} loading={checking} disabled={code.length !== 6} />
        <View style={styles.links}>
          <Button title="Send a new code" kind="ghost" onPress={resend} loading={resending} disabled={checking} style={styles.link} />
          <Button title="Change number" kind="ghost" onPress={() => navigation.goBack()} disabled={checking} style={styles.link} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  content: { flex: 1, justifyContent: "center", gap: spacing.xs },
  // Wide spacing so the six digits read as boxes.
  code: { fontFamily: font.bold, fontSize: 26, letterSpacing: 12, textAlign: "center" },
  links: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  link: { flex: 1 },
}));
