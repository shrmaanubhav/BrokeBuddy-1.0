import React, { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage } from "../api/endpoints";
import { EmptyState, ErrorText } from "../components/ui";
import { groupConversations } from "../lib/chat";
import { useRemote } from "../lib/useRemote";
import { spacing, font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

/** The user's BUD conversations, newest first. Tap to reopen, Delete to remove. */
export default function ChatHistoryScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const { data, error, loading, refreshing, refresh, reload } = useRemote(() => api.conversations(), [api]);
  const [actionError, setActionError] = useState(null);

  const open = (conversation) =>
    navigation.navigate("Main", { screen: "BUD", params: { openId: conversation.id, nonce: Date.now() } });

  const remove = (conversation) => {
    Alert.alert("Delete this chat?", conversation.title || "Untitled chat", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setActionError(null);
          try {
            await api.deleteConversation(conversation.id);
          } catch (err) {
            setActionError(errorMessage(err, "Couldn't delete the chat. Try again."));
          }
          reload();
        },
      },
    ]);
  };

  return (
    <View style={styles.screen}>
      <ErrorText>{error || actionError}</ErrorText>
      {loading && !data ? <ActivityIndicator color={colors.primary} style={styles.spinner} accessibilityLabel="Loading chats" /> : null}
      <SectionList
        sections={groupConversations(data ?? [])}
        keyExtractor={(item) => item.id}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable onPress={() => open(item)} accessibilityRole="button" style={styles.main} hitSlop={4}>
              <Text style={styles.title} numberOfLines={2}>{item.title || "Untitled chat"}</Text>
            </Pressable>
            <Pressable onPress={() => remove(item)} accessibilityRole="button" accessibilityLabel={`Delete ${item.title || "chat"}`} hitSlop={10}>
              <Text style={styles.delete}>Delete</Text>
            </Pressable>
          </View>
        )}
        ListEmptyComponent={data ? <EmptyState>No chats yet.</EmptyState> : null}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.background },
  spinner: { marginTop: spacing.lg },
  content: { padding: spacing.lg },
  section: { color: colors.muted, fontFamily: font.semibold, fontSize: 13, textTransform: "uppercase", marginTop: spacing.md, marginBottom: spacing.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  main: { flex: 1 },
  title: { color: colors.text, fontFamily: font.regular, fontSize: 16 },
  delete: { color: colors.error, fontFamily: font.semibold, fontSize: 14 },
}));
