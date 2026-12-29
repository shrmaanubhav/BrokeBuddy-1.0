import React, { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, SectionList, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi, errorMessage } from "../api/endpoints";
import Icon from "../components/Icon";
import { EmptyState, ErrorText, Skeleton } from "../components/ui";
import { groupConversations } from "../lib/chat";
import { useRemote } from "../lib/useRemote";
import { font, radius, spacing } from "../theme";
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
      {loading && !data ? (
        <View style={styles.skeletons} accessibilityLabel="Loading chats">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={58} radius={radius.lg} />
          ))}
        </View>
      ) : null}
      <SectionList
        sections={groupConversations(data ?? [])}
        keyExtractor={(item) => item.id}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable onPress={() => open(item)} accessibilityRole="button" style={({ pressed }) => [styles.main, pressed && styles.pressed]} hitSlop={4}>
              <View style={styles.icon}>
                <Icon name="MessageSquareText" size={18} color={colors.accent} />
              </View>
              <Text style={styles.title} numberOfLines={2}>
                {item.title || "Untitled chat"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => remove(item)}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${item.title || "chat"}`}
              hitSlop={10}
              style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
            >
              <Icon name="Trash2" size={18} color={colors.error} />
            </Pressable>
          </View>
        )}
        ListEmptyComponent={
          data ? (
            <EmptyState icon="MessageSquareText" title="No chats yet">
              Your conversations with BUD will show up here.
            </EmptyState>
          ) : null
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.primary]} progressBackgroundColor={colors.surface} />}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.background },
  skeletons: { padding: spacing.lg, gap: 10 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  section: { color: colors.muted, fontFamily: font.semibold, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.8, marginTop: spacing.md, marginBottom: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingRight: 6,
  },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, color: colors.text, fontFamily: font.semibold, fontSize: 15 },
  delete: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
}));
