import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Appearance, NativeModules, StyleSheet, useColorScheme } from "react-native";

import { categoryStyles, palettes } from "./theme";

// Saved on the device by native code (ThemeSettingModule.kt), which also applies
// it before the first screen draws, so the app never flashes the wrong theme.
const ThemeSetting = NativeModules.ThemeSetting;
export const THEME_CHOICES = ["system", "light", "dark"];
// Constants come as properties or, through the new-architecture interop, getConstants().
const saved = ThemeSetting?.theme ?? ThemeSetting?.getConstants?.().theme;
const initialChoice = THEME_CHOICES.includes(saved) ? saved : "system";

const themeFor = (scheme) => ({ scheme, colors: palettes[scheme], categoryStyle: categoryStyles[scheme] });
const THEMES = { dark: themeFor("dark"), light: themeFor("light") };

const ThemeContext = createContext({ ...THEMES.dark, choice: "system", setChoice: () => {} });

/** Resolves the user's choice ("system", "light" or "dark") to a theme. */
export const resolveScheme = (choice, system) => (choice === "light" || choice === "dark" ? choice : system === "light" ? "light" : "dark");

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const [choice, setChoiceState] = useState(initialChoice);

  const setChoice = useCallback((next) => {
    if (!THEME_CHOICES.includes(next)) return;
    setChoiceState(next);
    // Native dialogs (date picker, alerts) follow Android's night mode.
    Appearance.setColorScheme(next === "system" ? "unspecified" : next);
    ThemeSetting?.save?.(next);
  }, []);

  // With an override set, useColorScheme reports it; resolve from the choice
  // so "system" still means the phone's setting.
  const scheme = resolveScheme(choice, system);
  const value = useMemo(() => ({ ...THEMES[scheme], choice, setChoice }), [scheme, choice, setChoice]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** { scheme, colors, categoryStyle, choice, setChoice } */
export const useTheme = () => useContext(ThemeContext);

/**
 * `const useStyles = makeStyles((colors) => ({ ... }))`, then
 * `const styles = useStyles()` in the component. One StyleSheet per theme,
 * built the first time it's used.
 */
export const makeStyles = (build) => {
  const cache = {};
  return () => {
    const { scheme } = useTheme();
    if (!cache[scheme]) cache[scheme] = StyleSheet.create(build(palettes[scheme], scheme));
    return cache[scheme];
  };
};
