import { getAuth, getIdToken, signInWithPhoneNumber, signOut } from "@react-native-firebase/auth";

/**
 * The few Firebase Auth calls phone login needs, behind a small interface so
 * phoneLogin.js can be tested with a fake. Uses the modular API: v22+ of
 * @react-native-firebase/auth no longer has the old auth() default export.
 */
export const firebaseAuth = {
  signInWithPhoneNumber: (phoneNumber) => signInWithPhoneNumber(getAuth(), phoneNumber),
  currentUser: () => getAuth().currentUser,
  idToken: (user) => getIdToken(user),
  signOut: () => signOut(getAuth()),
};
