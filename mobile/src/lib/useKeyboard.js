import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * The on-screen keyboard's position ({ screenY, height, ... }), or null while
 * it is hidden. Starts from what React Native already knows, so a screen that
 * opens with the keyboard already up (the next login step) sees it too; the
 * keyboard events alone would miss that.
 */
export function useKeyboard() {
  const [metrics, setMetrics] = useState(() => (Keyboard.isVisible() ? Keyboard.metrics() ?? null : null));
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event) => setMetrics(event.endCoordinates));
    const hide = Keyboard.addListener("keyboardDidHide", () => setMetrics(null));
    // In case it changed between the first render and now.
    setMetrics(Keyboard.isVisible() ? Keyboard.metrics() ?? null : null);
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return metrics;
}

/** Whether the on-screen keyboard is showing. */
export function useKeyboardOpen() {
  return useKeyboard() != null;
}
