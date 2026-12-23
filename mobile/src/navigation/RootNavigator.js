import React from "react";
import { ActivityIndicator } from "react-native";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { useAuth } from "../auth/AuthContext";
import { Centered } from "../components/ui";
import { colors } from "../theme";
import PhoneScreen from "../screens/PhoneScreen";
import CodeScreen from "../screens/CodeScreen";
import NameScreen from "../screens/NameScreen";
import HomeScreen from "../screens/HomeScreen";

const Stack = createNativeStackNavigator();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.background, card: colors.surface, text: colors.text, primary: colors.primary, border: colors.border },
};

export default function RootNavigator() {
  const { status } = useAuth();

  if (status === "loading") {
    return (
      <Centered>
        <ActivityIndicator color={colors.primary} size="large" accessibilityLabel="Loading" />
      </Centered>
    );
  }

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        {status === "loggedIn" ? (
          <Stack.Screen name="Home" component={HomeScreen} />
        ) : (
          <>
            <Stack.Screen name="Phone" component={PhoneScreen} />
            <Stack.Screen name="Code" component={CodeScreen} />
            <Stack.Screen name="Name" component={NameScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
