export const CHAT_ERROR_MESSAGES = {
  network: "Can't reach BrokeBuddy right now. Check your connection and try again.",
  session: "Your session has expired. Please sign in again.",
  fallback: "Sorry, something went wrong. Please try again.",
};

/**
 * What to show in the chat when a request fails.
 *
 * The chat endpoint's `message` is written for users (e.g. "BUD is busy right
 * now. Please try again in a moment."), so it is shown as is. Login failures
 * come from a different middleware with technical text, so they get a plain
 * message instead.
 */
export const chatErrorMessage = (error) => {
  const response = error?.response;

  if (!response) {
    return CHAT_ERROR_MESSAGES.network;
  }

  if (response.status === 401 || response.status === 403) {
    return CHAT_ERROR_MESSAGES.session;
  }

  const message = response.data?.message;
  if (typeof message === "string" && message.trim()) {
    return message.trim();
  }

  return CHAT_ERROR_MESSAGES.fallback;
};
