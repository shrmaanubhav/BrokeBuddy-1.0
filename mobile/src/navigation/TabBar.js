import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Gradient from "../components/Gradient";
import Icon from "../components/Icon";
import { font, radius } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const ICONS = { Home: "House", Transactions: "ArrowLeftRight", Budgets: "PiggyBank", Insights: "ChartPie", BUD: "Sparkles" };
const LABELS = { Transactions: "Activity" };

/**
 * A floating, rounded tab bar (after SplitSync's): icons with short labels, the
 * current tab on the brand gradient. It sits below the screens rather than over
 * them, so no screen needs extra bottom padding.
 */
export default function TabBar({ state, descriptors, navigation }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const focused = state.routes[state.index];
  if (keyboardOpen && descriptors[focused.key].options.tabBarHideOnKeyboard) return null;

  return (
    <View style={[styles.outer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          const label = LABELS[route.name] ?? route.name;
          const onPress = () => {
            const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!selected && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={route.name}
              style={styles.tab}
            >
              <View style={[styles.iconWrap, selected && styles.iconWrapSelected]}>
                {selected ? <Gradient radius={radius.pill} /> : null}
                <Icon name={ICONS[route.name]} size={22} color={selected ? colors.primaryText : colors.muted} strokeWidth={selected ? 2.4 : 2} />
              </View>
              <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  outer: { backgroundColor: colors.background, paddingHorizontal: 12, paddingTop: 6 },
  bar: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  tab: { flex: 1, alignItems: "center", gap: 6, minHeight: 62, justifyContent: "center" },
  iconWrap: { width: 56, height: 34, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  iconWrapSelected: {},
  label: { color: colors.muted, fontSize: 12, fontFamily: font.semibold },
  labelSelected: { color: colors.text },
}));
