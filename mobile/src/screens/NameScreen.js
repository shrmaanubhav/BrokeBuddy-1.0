import React, { useState } from "react";
import { KeyboardAvoidingView } from "react-native";

import AuthHeader from "../components/AuthHeader";
import { Button, ErrorText, Input, Screen } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import { MAX_NAME_LENGTH, cleanName } from "../auth/phone";
import { loginErrorMessage } from "../auth/phoneLogin";
import { makeStyles } from "../ThemeContext";

export default function NameScreen({ navigation }) {
  const styles = useStyles();
  const { phoneLogin, completeLogin } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    const clean = cleanName(name);
    if (!clean) {
      setError(`Please enter your name (up to ${MAX_NAME_LENGTH} characters).`);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await phoneLogin.current.finishSignup(clean);
      await completeLogin(result.session);
    } catch (err) {
      const expired = err?.response?.data?.code === "PHONE_TOKEN_EXPIRED";
      setError(loginErrorMessage(err));
      setSaving(false);
      if (expired) navigation.popToTop();
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.content}>
        <AuthHeader icon="Sparkles" title="What should we call you?">
          Welcome! This is your first time here. BUD will use this name.
        </AuthHeader>
        <Input
          icon="SquarePen"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setError(null);
          }}
          placeholder="Your name"
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          maxLength={MAX_NAME_LENGTH + 10}
          autoFocus
          accessibilityLabel="Your name"
          onSubmitEditing={finish}
        />
        <ErrorText>{error}</ErrorText>
        <Button title="Create my account" onPress={finish} loading={saving} disabled={!name.trim()} />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { flex: 1, justifyContent: "center" },
}));
