import React from "react";
import { Image, Text, View } from "react-native";

import Icon from "./Icon";
import { font, spacing } from "../theme";
import { makeStyles, useTheme } from "../ThemeContext";

const LOGO = require("../assets/logo.png");

/** The top of a login step: the logo (or an icon), a title and a line under it. */
export default function AuthHeader({ icon, title, children }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.header}>
      {icon ? (
        <View style={styles.iconCircle}>
          <Icon name={icon} size={28} color={colors.accent} />
        </View>
      ) : (
        <View style={styles.brand}>
          <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors accessible={false} />
          <Text style={styles.name}>BrokeBuddy</Text>
        </View>
      )}
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {children ? <Text style={styles.subtitle}>{children}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  header: { alignItems: "center", marginBottom: spacing.lg },
  brand: { alignItems: "center", gap: 10, marginBottom: spacing.lg },
  logo: { width: 84, height: 85, borderRadius: 24 },
  name: { color: colors.text, fontFamily: font.extrabold, fontSize: 20, letterSpacing: -0.3 },
  iconCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  title: { color: colors.text, fontFamily: font.extrabold, fontSize: 26, letterSpacing: -0.5, textAlign: "center" },
  subtitle: { color: colors.muted, fontFamily: font.regular, fontSize: 15, lineHeight: 22, textAlign: "center", marginTop: 8, maxWidth: 320 },
}));
