import React, { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { formatPhone } from "../auth/phone";
import { Button, Card, Label } from "../components/ui";
import { colors, spacing } from "../theme";

export default function AccountScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [leaving, setLeaving] = useState(false);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card>
        <Label>Name</Label>
        <Text style={styles.value}>{user?.name || "—"}</Text>
        <Label>Phone</Label>
        <Text style={styles.value}>{user?.phone ? formatPhone(user.phone) : "—"}</Text>
      </Card>
      <Button title="Bank SMS import" kind="secondary" onPress={() => navigation.navigate("SmsImport")} />
      <Button
        title="Log out"
        kind="secondary"
        loading={leaving}
        onPress={async () => {
          setLeaving(true);
          await logout();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg },
  value: { color: colors.text, fontSize: 17, marginBottom: spacing.md },
});
