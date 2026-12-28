import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import ActionCard from "../components/ActionCard";
import { ErrorText, Screen, Title } from "../components/ui";
import {
  ACTION_STATES,
  MAX_QUERY_LENGTH,
  QUICK_PROMPTS,
  actionFromAnswer,
  actionOutcome,
  chatErrorMessage,
  conversationFieldsFor,
  currentConversationId,
  messagesFromTranscript,
} from "../lib/chat";
import { radius, spacing, font } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

let nextId = 0;
const localId = () => `local-${Date.now()}-${(nextId += 1)}`;

const HeaderButton = ({ label, onPress, hint }) => {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={hint ?? label} hitSlop={10} style={styles.headerButton}>
      <Text style={styles.headerButtonText}>{label}</Text>
    </Pressable>
  );
};

/**
 * BUD. Questions go to POST /api/chat with the conversation id from BUD's
 * last answer, so follow-ups ("and in November?") have context. Changes BUD
 * proposes appear as Confirm cards; only the server's reply says whether
 * anything changed.
 */
export default function ChatScreen({ navigation, route }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api: http } = useAuth();
  const api = useMemo(() => createApi(http), [http]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // Opened from History: load that conversation (the server checks it is the user's).
  const openId = route.params?.openId;
  const openNonce = route.params?.nonce;
  useEffect(() => {
    if (!openId) return undefined;
    let live = true;
    setLoadError(null);
    setLoadingConversation(true);
    api
      .conversation(openId)
      .then((conversation) => live && setMessages(messagesFromTranscript(conversation)))
      .catch((error) => live && setLoadError(chatErrorMessage(error)))
      .finally(() => live && setLoadingConversation(false));
    return () => {
      live = false;
    };
  }, [api, openId, openNonce]);

  const startNew = () => {
    navigation.setParams({ openId: undefined, nonce: undefined });
    setMessages([]);
    setInput("");
    setLoadError(null);
  };

  const send = async (text) => {
    const query = text.trim();
    if (!query || typing) return;
    const conversationId = currentConversationId(messages);
    setMessages((prev) => [...prev, { id: localId(), text: query, sender: "user" }]);
    setInput("");
    setTyping(true);
    try {
      const data = await api.chat({ query, conversationId });
      setMessages((prev) => [
        ...prev,
        {
          id: localId(),
          text: data?.response ?? "Sorry, I couldn't generate a response.",
          sender: "bot",
          ...conversationFieldsFor({ data }),
          pendingAction: actionFromAnswer(data),
        },
      ]);
    } catch (error) {
      setMessages((prev) => [...prev, { id: localId(), text: chatErrorMessage(error), sender: "bot", failed: true, ...conversationFieldsFor({ error }) }]);
    } finally {
      setTyping(false);
    }
  };

  const setActionState = useCallback(
    (messageId, state) =>
      setMessages((prev) => prev.map((m) => (m.id === messageId && m.pendingAction ? { ...m, pendingAction: { ...m.pendingAction, state } } : m))),
    []
  );

  const resolve = async (message, method) => {
    if (message.pendingAction?.state !== ACTION_STATES.PENDING) return;
    setActionState(message.id, ACTION_STATES.WORKING);
    let outcome;
    try {
      outcome = actionOutcome(method, { data: await api.resolveAction(message.pendingAction.id, method) });
    } catch (error) {
      outcome = actionOutcome(method, { error });
    }
    setActionState(message.id, outcome.state);
    // The server's own words about what happened.
    setMessages((prev) => [...prev, { id: localId(), text: outcome.note, sender: "bot" }]);
  };

  const renderItem = ({ item }) => {
    const mine = item.sender === "user";
    return (
      <View style={[styles.row, mine && styles.rowMine]}>
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs, item.failed && styles.failed]}>
          <Text style={[styles.text, mine && styles.textMine]} selectable>{item.text}</Text>
          {item.pendingAction ? (
            <ActionCard
              action={item.pendingAction}
              onConfirm={() => resolve(item, "confirm")}
              onCancel={() => resolve(item, "cancel")}
              onExpire={() => setActionState(item.id, ACTION_STATES.CLOSED)}
            />
          ) : null}
        </View>
      </View>
    );
  };

  const empty = messages.length === 0 && !loadingConversation;
  const reversed = useMemo(() => [...messages].reverse(), [messages]);

  return (
    <Screen edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <Title>BUD</Title>
        <View style={styles.headerButtons}>
          <HeaderButton label="History" hint="Chat history" onPress={() => navigation.navigate("ChatHistory")} />
          <HeaderButton label="New" hint="New chat" onPress={startNew} />
        </View>
      </View>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ErrorText>{loadError}</ErrorText>
        {loadingConversation ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading conversation" /> : null}
        {empty ? (
          <View style={styles.welcome}>
            <Text style={styles.welcomeText}>
              Ask about your spending, budgets and transactions. BUD can also prepare changes, which only happen after you confirm them.
            </Text>
            {QUICK_PROMPTS.map((prompt) => (
              <Pressable key={prompt} onPress={() => send(prompt)} accessibilityRole="button" style={styles.prompt}>
                <Text style={styles.promptText}>{prompt}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          // Inverted, newest first: the list stays anchored to the latest
          // message, including a reopened conversation, with no scrolling code.
          <FlatList
            inverted
            data={reversed}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderItem}
            contentContainerStyle={styles.messages}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              typing ? (
                <View style={styles.row}>
                  <View style={[styles.bubble, styles.theirs]}>
                    <Text style={styles.typing}>BUD is thinking…</Text>
                  </View>
                </View>
              ) : null
            }
          />
        )}
        <View style={styles.composer}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask BUD"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Message to BUD"
            style={styles.input}
            multiline
            maxLength={MAX_QUERY_LENGTH}
            editable={!loadingConversation}
          />
          <Pressable
            onPress={() => send(input)}
            disabled={typing || !input.trim()}
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: typing || !input.trim() }}
            style={[styles.send, (typing || !input.trim()) && styles.sendDisabled]}
          >
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0, paddingHorizontal: 0 },
  flex: { flex: 1 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: spacing.lg },
  headerButtons: { flexDirection: "row", gap: spacing.sm },
  headerButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  headerButtonText: { color: colors.text, fontFamily: font.semibold, fontSize: 14 },
  messages: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  row: { flexDirection: "row", marginBottom: spacing.sm },
  rowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "88%", borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: colors.primary, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  failed: { borderColor: colors.error },
  text: { color: colors.text, fontFamily: font.regular, fontSize: 16, lineHeight: 22 },
  textMine: { color: colors.primaryText },
  typing: { color: colors.muted, fontFamily: font.regular, fontSize: 15, fontStyle: "italic" },
  welcome: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  welcomeText: { color: colors.muted, fontFamily: font.regular, fontSize: 15, lineHeight: 21, marginBottom: spacing.sm },
  prompt: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 14, backgroundColor: colors.surface },
  promptText: { color: colors.text, fontFamily: font.regular, fontSize: 15 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    padding: spacing.sm,
    paddingHorizontal: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    color: colors.text,
    fontFamily: font.regular, fontSize: 16,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  send: { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.md, height: 44, justifyContent: "center" },
  sendDisabled: { opacity: 0.4 },
  sendText: { color: colors.primaryText, fontFamily: font.semibold, fontSize: 15 },
}));
