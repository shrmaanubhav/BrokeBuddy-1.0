import React from "react";
import { ActivityIndicator } from "react-native";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";

import { useAuth } from "../auth/AuthContext";
import { Centered } from "../components/ui";
import { colors, font } from "../theme";
import TabBar from "./TabBar";
import PhoneScreen from "../screens/PhoneScreen";
import CodeScreen from "../screens/CodeScreen";
import NameScreen from "../screens/NameScreen";
import DashboardScreen from "../screens/DashboardScreen";
import TransactionsScreen from "../screens/TransactionsScreen";
import TransactionFormScreen from "../screens/TransactionFormScreen";
import BudgetsScreen from "../screens/BudgetsScreen";
import BudgetFormScreen from "../screens/BudgetFormScreen";
import InsightsScreen from "../screens/InsightsScreen";
import AccountScreen from "../screens/AccountScreen";
import ChatScreen from "../screens/ChatScreen";
import ChatHistoryScreen from "../screens/ChatHistoryScreen";
import SmsImportScreen from "../screens/SmsImportScreen";
import { useSmsAutoSync } from "../sms/useSmsSync";

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const tabOptions = {
  headerShown: false,
  sceneStyle: { backgroundColor: colors.background },
};
const renderTabBar = (props) => <TabBar {...props} />;

const MainTabs = () => {
  // Imports new bank SMS on open and on return to the app, if the user turned it on.
  useSmsAutoSync();
  return (
    <Tabs.Navigator screenOptions={tabOptions} tabBar={renderTabBar}>
      <Tabs.Screen name="Home" component={DashboardScreen} />
      <Tabs.Screen name="Transactions" component={TransactionsScreen} />
      <Tabs.Screen name="Budgets" component={BudgetsScreen} />
      <Tabs.Screen name="Insights" component={InsightsScreen} />
      <Tabs.Screen name="BUD" component={ChatScreen} options={{ tabBarHideOnKeyboard: true }} />
    </Tabs.Navigator>
  );
};

const formOptions = {
  headerShown: true,
  headerStyle: { backgroundColor: colors.background },
  headerShadowVisible: false,
  headerTintColor: colors.text,
  headerTitleStyle: { fontFamily: font.bold, fontSize: 18 },
};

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
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="TransactionForm" component={TransactionFormScreen} options={formOptions} />
            <Stack.Screen name="BudgetForm" component={BudgetFormScreen} options={formOptions} />
            <Stack.Screen name="Account" component={AccountScreen} options={{ ...formOptions, title: "Account" }} />
            <Stack.Screen name="ChatHistory" component={ChatHistoryScreen} options={{ ...formOptions, title: "Chat history" }} />
            <Stack.Screen name="SmsImport" component={SmsImportScreen} options={{ ...formOptions, title: "Bank SMS import" }} />
          </>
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
