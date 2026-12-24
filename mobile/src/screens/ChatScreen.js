import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { createApi } from "../api/endpoints";
import ActionCard from "../components/ActionCard";
import BudAvatar from "../components/BudAvatar";
import Gradient from "../components/Gradient";
import Icon from "../components/Icon";
import { ErrorText, IconButton, Screen } from "../components/ui";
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

// An icon for each suggested question, in QUICK_PROMPTS order.
const PROMPT_ICONS = ["ChartPie", "TrendingUp", "PiggyBank", "Sparkles"];

/** Three dots that pulse in turn while BUD answers. */
const TypingDots = () => {
  const styles = useStyles();
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.stagger(
        160,
        dots.map((dot) =>
          Animated.sequence([
            Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: true }),
            Animated.timing(dot, { toValue: 0.3, duration: 300, useNativeDriver: true }),
          ])
        )
      )
    );
    loop.start();
    return () => loop.stop();
  }, [dots]);
  return (
    <View style={styles.dots} accessibilityLabel="BUD is thinking" accessibilityLiveRegion="polite">
      {dots.map((dot, i) => (
        <Animated.View key={i} style={[styles.dot, { opacity: dot }]} />
      ))}
    </View>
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
        {mine ? null : <BudAvatar size={28} />}
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs, item.failed && styles.failed]}>
          {mine ? <Gradient radius={radius.lg} /> : null}
          {item.failed ? (
            <View style={styles.failedRow}>
              <Icon name="CircleAlert" size={15} color={colors.error} />
              <Text style={styles.failedLabel}>Not answered</Text>
            </View>
          ) : null}
          <Text style={[styles.text, mine && styles.textMine]} selectable>
            {item.text}
          </Text>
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
        <BudAvatar size={44} />
        <View style={styles.flex}>
          <Text style={styles.title} accessibilityRole="header">
            BUD
          </Text>
          <Text style={styles.subtitle}>Your money assistant</Text>
        </View>
        <IconButton icon="History" label="Chat history" onPress={() => navigation.navigate("ChatHistory")} />
        <IconButton icon="SquarePen" label="New chat" onPress={startNew} />
      </View>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ErrorText>{loadError}</ErrorText>
        {loadingConversation ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading conversation" /> : null}
        {empty ? (
          <View style={styles.welcome}>
            <BudAvatar size={64} />
            <Text style={styles.welcomeTitle}>Hi, I'm BUD</Text>
            <Text style={styles.welcomeText}>
              Ask about your spending, budgets and transactions. I can also prepare changes, and nothing changes until you confirm.
            </Text>
            <View style={styles.prompts}>
              {QUICK_PROMPTS.map((prompt, i) => (
                <Pressable
                  key={prompt}
                  onPress={() => send(prompt)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
                >
                  <View style={styles.promptIcon}>
                    <Icon name={PROMPT_ICONS[i] ?? "Sparkles"} size={18} color={colors.accent} />
                  </View>
                  <Text style={styles.promptText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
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
                  <BudAvatar size={28} />
                  <View style={[styles.bubble, styles.theirs]}>
                    <TypingDots />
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
            placeholder="Ask BUD anything"
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            accessibilityLabel="Message to BUD"
            style={styles.input}
            multiline
            maxLength={MAX_QUERY_LENGTH}
            editable={!loadingConversation}
          />
          <IconButton icon="Send" tone="primary" label="Send" size={46} onPress={() => send(input)} disabled={typing || !input.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { paddingBottom: 0, paddingHorizontal: 0 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  title: { color: colors.text, fontFamily: font.extrabold, fontSize: 22, letterSpacing: -0.3 },
  subtitle: { color: colors.muted, fontFamily: font.medium, fontSize: 13 },
  messages: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginBottom: spacing.md },
  rowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10, overflow: "hidden" },
  mine: { borderBottomRightRadius: 6 },
  theirs: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 6 },
  failed: { borderColor: colors.error, backgroundColor: colors.errorSoft },
  failedRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  failedLabel: { color: colors.error, fontFamily: font.semibold, fontSize: 12.5 },
  text: { color: colors.text, fontFamily: font.regular, fontSize: 15.5, lineHeight: 22 },
  textMine: { color: colors.primaryText },
  dots: { flexDirection: "row", gap: 5, paddingVertical: 6, paddingHorizontal: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.muted },
  welcome: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, alignItems: "center" },
  welcomeTitle: { color: colors.text, fontFamily: font.extrabold, fontSize: 22, marginTop: spacing.md },
  welcomeText: { color: colors.muted, fontFamily: font.regular, fontSize: 14.5, lineHeight: 21, textAlign: "center", marginTop: 6, marginBottom: spacing.lg },
  prompts: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignSelf: "stretch" },
  prompt: {
    width: "47%",
    flexGrow: 1,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 14,
    backgroundColor: colors.surface,
  },
  promptIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  promptText: { color: colors.text, fontFamily: font.semibold, fontSize: 14, lineHeight: 19 },
  pressed: { opacity: 0.85 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 46,
    color: colors.text,
    fontFamily: font.regular,
    fontSize: 15.5,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 23,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
}));
