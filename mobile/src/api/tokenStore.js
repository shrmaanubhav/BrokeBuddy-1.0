import * as Keychain from "react-native-keychain";

/**
 * The refresh token in the Android Keystore (via react-native-keychain).
 * Never AsyncStorage: that is plain files other tools can read on a rooted
 * or backed-up phone.
 */
const SERVICE = "app.brokebuddy.session";

export const tokenStore = {
  async get() {
    const saved = await Keychain.getGenericPassword({ service: SERVICE });
    return saved ? saved.password : null;
  },
  async set(refreshToken) {
    await Keychain.setGenericPassword("refresh", refreshToken, {
      service: SERVICE,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async clear() {
    await Keychain.resetGenericPassword({ service: SERVICE });
  },
};
