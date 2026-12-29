import React from "react";
import { View } from "react-native";

import Icon from "./Icon";
import { makeStyles, useTheme } from "../ThemeContext";

/** A category's icon in a tinted circle. `category` null/undefined → "Other". */
export default function CategoryIcon({ category, received = false, size = 42 }) {
  const { categoryStyle } = useTheme();
  const styles = useStyles();
  const style = categoryStyle[received ? "INCOME" : category] ?? categoryStyle.OTHER;
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: `${style.color}1f` }]}>
      <Icon name={style.icon} size={Math.round(size * 0.46)} color={style.color} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  circle: { alignItems: "center", justifyContent: "center" },
}));
