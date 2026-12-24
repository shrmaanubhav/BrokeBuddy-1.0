import React from "react";
import { View } from "react-native";

import Gradient from "./Gradient";
import Icon from "./Icon";
import { makeStyles } from "../ThemeContext";

/** BUD's face: a sparkle on the brand gradient. */
export default function BudAvatar({ size = 32 }) {
  const styles = useStyles();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Gradient radius={size / 2} />
      <Icon name="Sparkles" size={Math.round(size * 0.5)} color="#ffffff" strokeWidth={2.2} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  avatar: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
}));
