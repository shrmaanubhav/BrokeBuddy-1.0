import React, { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";

import { errorMessage } from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { useAppLock } from "../security/AppLockContext";
import { formatPhone } from "../auth/phone";
import Icon from "../components/Icon";
import { Avatar, Button, Card, ErrorText, Label, Segmented } from "../components/ui";
import { font, radius, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const THEMES = [
  { value: "system", label: "System", icon: "SunMoon" },
  { value: "light", label: "Light", icon: "Sun" },
  { value: "dark", label: "Dark", icon: "Moon" },
];

/** A tappable settings row: icon, title, an optional line under it, a chevron. */
const Row = ({ icon, title, detail, onPress, busy, disabled, last }) => {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.rowIcon}>
        <Icon name={icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={colors.muted} /> : <Icon name="ChevronRight" size={18} color={colors.faint} />}
    </Pressable>
  );
};

export default function AccountScreen({ navigation }) {
  const styles = useStyles();
  const { user, logout, deleteAccount } = useAuth();
  const { choice, setChoice } = useTheme();
  const lock = useAppLock();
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
      <Card style={styles.profile}>
        <Avatar name={user?.name} size={64} />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>
            {user?.name || "—"}
          </Text>
          <Text style={styles.phone}>{user?.phone ? formatPhone(user.phone) : "—"}</Text>
        </View>
      </Card>

      <Label>Appearance</Label>
      <Segmented options={THEMES} value={choice} onChange={setChoice} />

      <Label>Settings</Label>
      <Card style={styles.group}>
        <Row
          icon="LockKeyhole"
          title="App lock"
          detail={lock.enabled ? (lock.biometric ? "On · passcode and fingerprint / face" : "On · passcode") : "Off · ask for a passcode when the app opens"}
          onPress={() => navigation.navigate("AppLock")}
          disabled={deleting}
        />
        <Row icon="Smartphone" title="Bank SMS import" detail="Bring in transactions from your bank's texts" onPress={() => navigation.navigate("SmsImport")} disabled={deleting} />
        <Row
          icon="LogOut"
          title="Log out"
          busy={leaving}
          disabled={deleting}
          last
          onPress={async () => {
            setLeaving(true);
            await logout();
          }}
        />
      </Card>

      <View style={styles.danger}>
        <Label>Delete account</Label>
        <Text style={styles.note}>Removes your account and all its data from BrokeBuddy for good.</Text>
        <ErrorText>{error}</ErrorText>
        <Button title="Delete account" kind="danger" icon="Trash2" loading={deleting} disabled={leaving} onPress={confirmDelete} />
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  flex: { flex: 1 },
  profile: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.lg },
  name: { color: colors.text, fontFamily: font.extrabold, fontSize: 20 },
  phone: { color: colors.muted, fontFamily: font.medium, fontSize: 14.5, marginTop: 2 },
  group: { padding: 0, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.md, paddingVertical: 14, minHeight: 64 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowIcon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  rowTitle: { color: colors.text, fontFamily: font.semibold, fontSize: 15.5 },
  rowDetail: { color: colors.muted, fontFamily: font.regular, fontSize: 12.5, marginTop: 1 },
  pressed: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.5 },
  danger: { marginTop: spacing.xl },
  note: { color: colors.muted, fontFamily: font.regular, fontSize: 14, lineHeight: 20, marginBottom: spacing.sm },
}));
