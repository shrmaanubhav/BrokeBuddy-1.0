import React, { useState, useEffect, useRef } from "react";
import { PanelLeftClose, PanelLeftOpen, Plus, Trash2 } from "lucide-react";
import api from "../../lib/api";
import budLogo from "../../assets/bud_logo.png";
import { chatErrorMessage } from "./chatErrorMessage";
import {
  conversationFieldsFor,
  currentConversationId,
  groupConversations,
  messagesFromTranscript,
  rememberConversation,
  rememberedConversationId,
} from "./conversation";
import { ACTION_STATES, actionFromAnswer, actionOutcome, announceTransactionsChanged } from "./pendingAction";
import ActionCard from "./ActionCard";
import "./Chat.css";

// Matches the server limit (MAX_QUERY_LENGTH in chat.controller.js).
const MAX_MESSAGE_LENGTH = 1000;

const quickPrompts = [
  "Analyze my spending",
  "Summarize this month",
  "Where did I spend the most?",
  "How am I doing on my budget?",
];

const pageDescriptionMap = {
  dashboard: "Your personal finance assistant",
  expenses: "Analyze your spending and patterns",
  transactions: "Review your transactions with context",
  chatbot: "Your personal finance assistant",
};

export default function ChatBot({
  currentPage = null,
  compact = false,
  messages: externalMessages,
  setMessages: setExternalMessages,
  onClose,
}) {
  const [internalMessages, setInternalMessages] = useState([]);
  const [inputValue, setInputValue] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const messagesEndRef = useRef(null);

  const messages = externalMessages ?? internalMessages;
  const setMessages = setExternalMessages ?? setInternalMessages;
  const [conversations, setConversations] = useState([]);
  const activeConversationId = currentConversationId(messages);

  // Show a stored conversation (after a reload, or picked in the sidebar).
  const openConversation = async (id) => {
    try {
      const { data } = await api.get(`/api/chat/conversations/${id}`);
      setMessages(messagesFromTranscript(data.conversation));
      rememberConversation(id);
    } catch (error) {
      // Gone (deleted, or another account's): start fresh.
      if (error?.response?.status === 404) rememberConversation(null);
    }
  };

  // Resume the last conversation after a reload, once, if nothing is shown yet.
  useEffect(() => {
    const id = rememberedConversationId();
    if (id && messages.length === 0) openConversation(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The sidebar list (full page only); refreshed when the conversation changes.
  const loadConversations = async () => {
    try {
      const { data } = await api.get("/api/chat/conversations");
      setConversations(Array.isArray(data?.conversations) ? data.conversations : []);
    } catch {
      // Keep whatever is shown; the chat itself still works.
    }
  };

  useEffect(() => {
    if (!compact) loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, activeConversationId]);

  const handleDeleteConversation = async (conversation) => {
    if (!window.confirm(`Delete "${conversation.title}"? This can't be undone.`)) return;
    try {
      await api.delete(`/api/chat/conversations/${conversation.id}`);
      if (conversation.id === activeConversationId) {
        setMessages([]);
        rememberConversation(null);
      }
      setConversations((prev) => prev.filter((c) => c.id !== conversation.id));
    } catch {
      window.alert("Couldn't delete that conversation. Please try again.");
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  const submitQuery = async (nextQuery) => {
    const query = nextQuery.trim();

    if (!query) return;

    const userMessage = {
      id: Date.now(),
      text: query,
      sender: "user",
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    setIsTyping(true);

    try {
      const conversationId = currentConversationId(messages);
      const payload = {
        query,
        ...(currentPage ? { context: { page: currentPage } } : {}),
        ...(conversationId ? { conversationId } : {}),
      };
      const { data } = await api.post("/api/chat", payload);
      const chatResp = data?.response ?? "Sorry, I couldn't generate a response.";
      const botResponse = {
        id: Date.now() + 1,
        text: chatResp,
        sender: "bot",
        ...conversationFieldsFor({ data }),
        pendingAction: actionFromAnswer(data),
      };

      setMessages((prev) => [...prev, botResponse]);
      if (botResponse.conversationId) rememberConversation(botResponse.conversationId);
      if (!compact) loadConversations(); // new title, or moved to the top
    } catch (error) {
      console.error("Error talking to backend:", error);

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          text: chatErrorMessage(error),
          sender: "bot",
          ...conversationFieldsFor({ error }),
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const setActionState = (messageId, state) =>
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId && m.pendingAction ? { ...m, pendingAction: { ...m.pendingAction, state } } : m))
    );

  // Confirm or Cancel a change BUD prepared. The server carries it out and
  // says what happened; that message is added to the chat as is.
  const resolveAction = async (msg, method) => {
    if (msg.pendingAction?.state !== ACTION_STATES.PENDING) return;
    setActionState(msg.id, ACTION_STATES.WORKING);

    let outcome;
    try {
      const { data } = await api.post(`/api/chat/actions/${msg.pendingAction.id}/${method}`);
      outcome = actionOutcome(method, { data });
    } catch (error) {
      outcome = actionOutcome(method, { error });
    }

    setActionState(msg.id, outcome.state);
    setMessages((prev) => [...prev, { id: Date.now() + 2, text: outcome.note, sender: "bot" }]);
    if (outcome.changed) {
      announceTransactionsChanged();
    }
  };

  const renderActionCard = (msg) =>
    msg.pendingAction ? (
      <ActionCard
        action={msg.pendingAction}
        onConfirm={() => resolveAction(msg, "confirm")}
        onCancel={() => resolveAction(msg, "cancel")}
        onExpire={() => setActionState(msg.id, ACTION_STATES.CLOSED)}
      />
    ) : null;

  const handleInputChange = (e) => setInputValue(e.target.value);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    await submitQuery(inputValue);
  };

  const handleClearConversation = () => {
    setMessages([]);
    setInputValue("");
    rememberConversation(null);
  };

  const hasConversation = messages.length > 0;
  const pageCopy = pageDescriptionMap[currentPage] || pageDescriptionMap.dashboard;

  if (compact) {
    return (
      <div className="chatbot-container chatbot-container--compact">
        <header className="chat-header">
          <div className="avatar">
            <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
          </div>
          <div className="chat-header-copy">
            <h1 className="title">BUD</h1>
            <p className="status-text">Your personal finance assistant</p>
          </div>
          {onClose && (
            <button type="button" className="chat-close-btn" onClick={onClose} aria-label="Close BUD">
              ×
            </button>
          )}
        </header>

        {!hasConversation ? (
          <div className="empty-state">
            <div className="empty-state-bud">
              <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
            </div>
            <h2>Hi, I’m BUD.</h2>
            <p>{pageCopy}</p>

            <div className="quick-prompt-list">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="quick-prompt"
                  onClick={() => submitQuery(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <main className="messages">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`message-row ${msg.sender === "user" ? "user" : "bot"}`}
              >
                {msg.sender === "bot" && (
                  <div className="bot-avatar">
                    <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
                  </div>
                )}
                <div className={`message-bubble ${msg.sender}`}>
                  <p>{msg.text}</p>
                  {renderActionCard(msg)}
                </div>
              </div>
            ))}

            {isTyping && (
              <div className="message-row bot">
                <div className="bot-avatar">
                  <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
                </div>
                <div className="typing-bubble" aria-label="BUD is typing">
                  <span className="dot"></span>
                  <span className="dot"></span>
                  <span className="dot"></span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </main>
        )}

        <footer className="input-area">
          <form onSubmit={handleSendMessage} className="input-form">
            <input
              type="text"
              value={inputValue}
              onChange={handleInputChange}
              placeholder="Ask BUD something..."
              className="message-input"
              autoComplete="off"
              maxLength={MAX_MESSAGE_LENGTH}
            />
            <button
              type="submit"
              className="send-btn"
              disabled={!inputValue.trim()}
            >
              ➤
            </button>
          </form>
        </footer>
      </div>
    );
  }

  return (
    <div className={`chatbot-workspace ${isSidebarCollapsed ? "chatbot-workspace--sidebar-collapsed" : ""}`}>
      <div className="workspace-body">
        <aside className={`conversation-sidebar ${isSidebarCollapsed ? "is-collapsed" : ""}`}>

        <div className="workspace-brand">
          <div className="avatar">
            <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
          </div>

          {!isSidebarCollapsed && (
            <div className="workspace-brand-copy">
              <h1 className="title">BUD</h1>
              <p className="status-text">Your personal finance assistant</p>
            </div>
          )}

          <button
            type="button"
            className="sidebar-toggle sidebar-toggle--inside"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        </div>

          <div className="sidebar-header-row">
            {!isSidebarCollapsed && <h2>Conversations</h2>}
          </div>

          {!isSidebarCollapsed && (
            <button type="button" className="sidebar-new-chat" onClick={handleClearConversation}>
              <Plus size={16} />
              <span className="sidebar-button-label">New Chat</span>
            </button>
          )}

          {!isSidebarCollapsed && conversations.length > 0 ? (
            <div className="conversation-groups">
              {groupConversations(conversations).map((group) => (
                <div className="conversation-group" key={group.label}>
                  <p className="group-label">{group.label}</p>
                  {group.items.map((conversation) => (
                    <div
                      key={conversation.id}
                      className={`conversation-item-row ${conversation.id === activeConversationId ? "active" : ""}`}
                    >
                      <button
                        type="button"
                        className={`conversation-item ${conversation.id === activeConversationId ? "active" : ""}`}
                        onClick={() => openConversation(conversation.id)}
                        title={conversation.title}
                      >
                        {conversation.title}
                      </button>
                      <button
                        type="button"
                        className="conversation-delete"
                        aria-label={`Delete conversation: ${conversation.title}`}
                        onClick={() => handleDeleteConversation(conversation)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          {!isSidebarCollapsed && conversations.length === 0 ? (
            <div className="sidebar-empty-state">
              <span>Your conversations will appear here.</span>
            </div>
          ) : null}

          {isSidebarCollapsed && (
            <div className="sidebar-collapsed-rail">
              <button type="button" className="sidebar-rail-button" onClick={handleClearConversation} aria-label="New Chat">
                <Plus size={18} />
              </button>
            </div>
          )}
        </aside>

        <section className="workspace-main">
          {!hasConversation ? (
            <div className="workspace-empty-state">
              <div className="workspace-empty-panel">
                <div className="empty-state-bud">
                  <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
                </div>
                <h2>Hi, I’m BUD</h2>
                <p className="empty-kicker">Your personal finance assistant</p>
                <p className="empty-description">
                  Ask me about your spending, budgets, transactions, or finances.
                </p>

                <div className="quick-prompt-grid">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="workspace-prompt"
                      onClick={() => submitQuery(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <main className="messages workspace-thread">
              <div className="thread-inner">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`message-row ${msg.sender === "user" ? "user" : "bot"}`}
                  >
                    {msg.sender === "bot" && (
                      <div className="bot-avatar">
                        <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
                      </div>
                    )}
                    <div className={`message-bubble ${msg.sender}`}>
                      <p>{msg.text}</p>
                      {renderActionCard(msg)}
                    </div>
                  </div>
                ))}

                {isTyping && (
                  <div className="message-row bot">
                     <div className="bot-avatar">
                        <img src={budLogo} alt="BUD logo" className="bud-logo-image" />
                      </div>
                    <div className="typing-bubble" aria-label="BUD is typing">
                      <span className="dot"></span>
                      <span className="dot"></span>
                      <span className="dot"></span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </main>
          )}

          <footer className="input-area workspace-input-area">
            <form onSubmit={handleSendMessage} className="input-form workspace-input-form">
              <input
                type="text"
                value={inputValue}
                onChange={handleInputChange}
                placeholder="Ask BUD something..."
                className="message-input"
                autoComplete="off"
                maxLength={MAX_MESSAGE_LENGTH}
              />
              <button
                type="submit"
                className="send-btn"
                disabled={!inputValue.trim()}
              >
                ➤
              </button>
            </form>
          </footer>
        </section>
      </div>
    </div>
  );
}
