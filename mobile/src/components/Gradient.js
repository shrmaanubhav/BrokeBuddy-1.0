import React, { useId } from "react";
import { StyleSheet } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { gradients } from "../theme";

/**
 * A gradient that fills its parent (put it first, the content on top), like
 * the web's `linear-gradient(135deg, …)`. `horizontal` gives the 90° version.
 */
export default function Gradient({ colors = gradients.brand, radius = 0, horizontal = false, opacity = 1 }) {
  const id = `g${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2={horizontal ? "0" : "1"}>
          {colors.map((color, index) => (
            <Stop key={color + index} offset={colors.length === 1 ? 0 : index / (colors.length - 1)} stopColor={color} stopOpacity={opacity} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" rx={radius} ry={radius} fill={`url(#${id})`} />
    </Svg>
  );
}
