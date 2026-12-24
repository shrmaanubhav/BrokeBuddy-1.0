import React, { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Body, Button, Screen, Title } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import { formatPhone } from "../auth/phone";
import { spacing } from "../theme";

// Placeholder until the Dashboard, Transactions, Budgets, Insights and BUD
// screens arrive (M5b, M5c).
export default function HomeScreen() {
  const { user, logout } = useAuth();
  const [leaving, setLeaving] = useState(false);

  return (
    <Screen>
      <View style={styles.content}>
        <Title>Hi{user?.name ? `, ${user.name}` : ""} 👋</Title>
        <Body>You're logged in{user?.phone ? ` as ${formatPhone(user.phone)}` : ""}.</Body>
        <Body>Your dashboard, transactions, budgets, insights and BUD are coming next.</Body>
        <Button
          title="Log out"
          kind="secondary"
          loading={leaving}
          onPress={async () => {
            setLeaving(true);
            await logout();
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, justifyContent: "center", gap: spacing.sm },
});
