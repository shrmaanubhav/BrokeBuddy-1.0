import React, { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { errorMessage } from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { formatPhone } from "../auth/phone";
import { Body, Button, Card, ErrorText, Label, Segmented } from "../components/ui";
import { spacing, font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const THEMES = [
  { value: "system", label: "System", icon: "SunMoon" },
  { value: "light", label: "Light", icon: "Sun" },
  { value: "dark", label: "Dark", icon: "Moon" },
];

export default function AccountScreen({ navigation }) {
  const styles = useStyles();
  const { user, logout, deleteAccount } = useAuth();
  const { choice, setChoice } = useTheme();
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const remove = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount(); // logs out once the server confirms
    } catch (err) {
      setDeleting(false);
      setError(`Your account wasn't deleted. ${errorMessage(err, "Try again.")}`);
    }
  };

  const confirmDelete = () =>
    Alert.alert(
      "Delete your account?",
      "This permanently deletes your BrokeBuddy account and everything in it: transactions (including imported SMS), budgets, nicknames and BUD chats. It can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete account", style: "destructive", onPress: remove },
      ]
    );

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card>
        <Label>Name</Label>
        <Text style={styles.value}>{user?.name || "—"}</Text>
        <Label>Phone</Label>
        <Text style={styles.value}>{user?.phone ? formatPhone(user.phone) : "—"}</Text>
      </Card>
      <Label>Appearance</Label>
      <Segmented options={THEMES} value={choice} onChange={setChoice} />
      <Button title="Bank SMS import" kind="secondary" onPress={() => navigation.navigate("SmsImport")} />
      <Button
        title="Log out"
        kind="secondary"
        loading={leaving}
        disabled={deleting}
        onPress={async () => {
          setLeaving(true);
          await logout();
        }}
      />

      <View style={styles.danger}>
        <Label>Delete account</Label>
        <Body style={styles.note}>Removes your account and all its data from BrokeBuddy for good.</Body>
        <ErrorText>{error}</ErrorText>
        <Button title="Delete account" kind="danger" loading={deleting} disabled={leaving} onPress={confirmDelete} />
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  value: { color: colors.text, fontFamily: font.regular, fontSize: 17, marginBottom: spacing.md },
  danger: { marginTop: spacing.xl * 2 },
  note: { fontFamily: font.regular, fontSize: 14, marginBottom: spacing.sm },
}));
