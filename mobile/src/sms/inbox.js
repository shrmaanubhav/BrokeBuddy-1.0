import { Linking, NativeModules, PermissionsAndroid, Platform } from "react-native";

import { ALL_SENDERS } from "./senders";

/**
 * The phone side of SMS import: the READ_SMS permission, the native module
 * (android/.../sms/SmsInboxModule.kt) and its saved settings.
 */
const native = NativeModules.SmsInbox;

export const smsSupported = () => Platform.OS === "android" && !!native;

export const inbox = {
  hasPermission: () => (smsSupported() ? native.hasPermission() : Promise.resolve(false)),

  /** "granted", "denied" or "blocked" (denied with "don't ask again": only Settings can change it). */
  async requestPermission() {
    if (!smsSupported()) return "denied";
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
      title: "Allow BrokeBuddy to read bank SMS?",
      message:
        "Only messages from SBI, Union Bank and slice are read. The amount, date, payee and bank reference are saved to your account; the message text stays on your phone.",
      buttonPositive: "Continue",
      buttonNegative: "Not now",
    });
    if (result === PermissionsAndroid.RESULTS.GRANTED) return "granted";
    return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "blocked" : "denied";
  },

  /** Bank SMS received after `sinceMillis`, oldest first: [{ id, sender, body, date }]. */
  read: (sinceMillis, limit = 5000) => native.readBankSms(ALL_SENDERS, sinceMillis, limit),

  /** { enabled, lastSyncedAt (newest SMS imported), lastCheckedAt (last run) } */
  getState: () => (smsSupported() ? native.getState() : Promise.resolve({ enabled: false, lastSyncedAt: 0, lastCheckedAt: 0 })),
  setState: (state) => (smsSupported() ? native.setState(state) : Promise.resolve()),

  openSettings: () => Linking.openSettings(),
};
