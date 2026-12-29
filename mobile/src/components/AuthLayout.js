import React, { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";

import { Screen } from "./ui";
import { useKeyboard } from "../lib/useKeyboard";
import { spacing } from "../theme";
import { makeStyles } from "../ThemeContext";

/**
 * A login step: centred while there is room, scrollable when the keyboard
 * leaves too little (small phones), and scrolled down to the button when the
 * keyboard is up, so it is never hidden behind it.
 *
 * It keeps clear of the keyboard itself rather than with KeyboardAvoidingView,
 * which only reacts to the keyboard opening and so misses it when a step opens
 * with the keyboard already up.
 */
export default function AuthLayout({ children, style }) {
  const styles = useStyles();
  const scroll = useRef(null);
  const keyboard = useKeyboard();
  const [frame, setFrame] = useState(null);

  // How far the keyboard reaches into this view (as KeyboardAvoidingView works it out).
  const covered = keyboard && frame ? Math.max(frame.y + frame.height - keyboard.screenY, 0) : 0;

  useEffect(() => {
    if (!covered) return undefined;
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(timer);
  }, [covered]);

  return (
    <Screen>
      <View style={[styles.flex, { paddingBottom: covered }]} onLayout={(event) => setFrame(event.nativeEvent.layout)}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={[styles.content, style]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", paddingVertical: spacing.md },
}));
