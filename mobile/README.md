# BrokeBuddy mobile (Android)

React Native (no Expo), in JavaScript. It uses the same Express server as the web app. Users log in with their phone number (Firebase Phone Auth); after that, the server's own tokens are the only session.

## Requirements
- Node 24 (`nvm use` reads `.nvmrc`).
- JDK 17.
- The Android SDK, with `ANDROID_HOME` set. Gradle downloads the SDK platform and NDK it needs on the first build.
- An Android phone with USB debugging on, or an emulator.

## Firebase (phone login)
1. Create a Firebase project and enable **Phone** sign-in.
2. Add an Android app:
   - package name `app.brokebuddy`;
   - your debug key's SHA-1 and SHA-256, from `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android`. Debug builds are signed with that key.
3. Put the downloaded `google-services.json` in `android/app/`. It is git-ignored; never commit it.
4. Set `FIREBASE_PROJECT_ID` on the server.

For development, add test phone numbers with fixed codes in the Firebase console (Authentication → Sign-in method → Phone). No SMS is sent for them. They must be `+91` and ten digits, because the server only accepts Indian numbers.

Without `google-services.json` the app still builds, but it can't send codes.

## Run
```sh
npm install
# Server running locally on :4000 (see ../server). With the phone on USB:
adb reverse tcp:4000 tcp:4000
npm start            # Metro, in one terminal
npm run android      # build, install and open on the phone
```
Debug builds talk to `http://localhost:4000`, which `adb reverse` forwards to this computer. Release builds use `https://api.brokebuddy.app` (`src/config.js`).

## Test
```sh
npm test     # Jest: session/refresh, phone login, formatting, forms, BUD chat and API calls
npm run lint
```

## How login works
1. **Phone → code:** `@react-native-firebase/auth` sends the SMS and checks the code.
2. **Code → our session:** the Firebase ID token goes to `POST /api/auth/phone/firebase`, and the server returns an access token (1 hour) and a refresh token. A new number is asked for a name first.
3. **Storage:** the refresh token is kept in the Android Keystore (`react-native-keychain`), never in AsyncStorage. The access token stays in memory.
4. **Expiry:** when the server answers `TOKEN_EXPIRED`, the app refreshes once and retries (`src/api/session.js`). Parallel requests share that one refresh, because the server ends the login if a refresh token is used twice.
5. **Log out:** the server is told to end the login (`/api/auth/token/revoke`), and the phone forgets it.

## Screens
Five tabs, all on the web app's existing endpoints, so both apps show the same figures. The server computes every total; the app only formats them (`src/lib/format.js`, which mirrors the web app's helpers).
- **Home:** this month's spending against the same days last month, budgets and recent transactions. The avatar opens Account (name, phone, Log out).
- **Transactions:** search (payee, UPI ID, notes or nickname), filter by spent or received, add a manual transaction. Tapping one edits it. Imported ones (bank SMS or email) can only change category and notes, and can't be deleted; the server enforces the same.
- **Budgets:** monthly or weekly (Monday to Sunday), for all spending or one category. A scope has one budget, so adding another for it replaces the limit; the form warns first.
- **Insights:** any past month: totals, the change from last month, categories, top payees, largest payments and a six-month trend.
- **BUD:** the same assistant as on the web (`/api/chat`). Follow-ups keep their context through the conversation id, and **History** reopens or deletes earlier chats. A change BUD proposes (add, edit or delete a transaction or budget) shows as a card with Confirm and Cancel and a countdown. Nothing changes until Confirm, and the chat then shows the server's own message about what happened (`src/lib/chat.js`).

Each screen reloads when it comes back into view, and on pull-to-refresh.

## Bank SMS import

Off until the user turns it on (Account → Bank SMS import), which explains what is read and saved before Android asks for `READ_SMS`.

- `android/.../sms/SmsInboxModule.kt` reads the inbox, keeping only messages whose sender ID is in the allow-list (`src/sms/senders.js`: SBI, Union Bank and the slice credit card; promotional `-P` senders are dropped). It also stores the on/off switch and the import mark on the phone.
- `src/sms/parser.js` turns a message into `{ reference, amount, debited, date, merchant, upiId }`, or nothing (OTPs, failed or declined payments, future debits, requests). **Message text is never uploaded**, only these fields, to `POST /api/ingest/sms`. The server ignores a reference it already has.
- `src/sms/sync.js`: the first import covers 90 days; later ones start just before the mark, which only moves after every batch is uploaded.
- New messages are imported when the app opens or comes back to the foreground (at most every 15 minutes). Logging out turns import off, so the next account must opt in itself.

Union Bank formats are checked against real messages (sender UNIONB; UNION, UNIONBK, UBINET, UBIBNK and UBOIMB are also read), and so are slice card spends (SLCBNK). For a credit card only spends are imported: its credits ("Repayment of Rs.… received"), and a bank debit paying its bill ("Fv.slice"), are skipped so nothing is counted twice. Both formats are checked against real messages. SBI formats are provisional. To try it on the emulator: `adb emu sms send JK-UNIONB-S "Union Bank of India A/c*1111 Dr Rs840.50 on 10-12-26 21:15 by MB 600000000101 Fv.TESTRAIL, Bal Rs12345.67"`.

## App lock

Required: after logging in, the user sets a 4-digit passcode before seeing the app, and can add fingerprint / face unlock (Account → App lock also changes them; the lock can't be turned off). All JavaScript, using `react-native-keychain` (Android keystore) and `@noble/hashes`; no code of our own in Kotlin.

- `src/security/passcode.js`: only a salted PBKDF2-SHA256 hash of the passcode is kept, never the digits. After 5 wrong tries in a row, tries pause for 30 s, then 1 min, 2 min… up to 15 min. The count is stored, so closing the app doesn't reset it.
- `src/security/appLockStore.js`: the hash and that count are saved with the keychain, encrypted by a keystore key. Fingerprint / face unlock saves a value behind biometric access control; reading it shows Android's prompt and only succeeds for an enrolled fingerprint or face.
- `src/security/AppLockContext.js`: the app opens locked, and locks again after 30 s in the background. `LockScreen` covers the app (screens stay as they were underneath, hidden from screen readers).
- Someone else on the phone: "Not you? Use another number" on the lock screen logs this account out (after a confirmation), so they can log in with their own number by SMS code. Nothing is deleted.
- Forgot the passcode: "Forgot passcode?" logs out; logging in again by SMS code then asks for a new passcode. Logging out (or deleting the account) removes the lock, so it never carries over to another account.

To try fingerprint unlock on the emulator: set a screen lock and enrol a fingerprint in Settings (touch the sensor with `adb emu finger touch 1`), then use the same command at the prompt.

## Release build (Google Play)

Release builds talk to production (`src/config.js`), bundle the JavaScript, and are shrunk with R8. They are signed with the **upload key**, which never goes in the repo.

1. Create the upload key once, somewhere outside the repo, and back it up (with its password) somewhere safe:
   ```sh
   keytool -genkeypair -v -keystore ~/keys/brokebuddy-upload.jks -alias upload \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Add these to `~/.gradle/gradle.properties` (your home folder, not `android/gradle.properties`):
   ```properties
   BROKEBUDDY_UPLOAD_STORE_FILE=/home/<you>/keys/brokebuddy-upload.jks
   BROKEBUDDY_UPLOAD_STORE_PASSWORD=...
   BROKEBUDDY_UPLOAD_KEY_ALIAS=upload
   BROKEBUDDY_UPLOAD_KEY_PASSWORD=...
   ```
   Without them, release builds are left unsigned, and a warning is printed.
3. Build:
   ```sh
   cd android
   ./gradlew bundleRelease     # app/build/outputs/bundle/release/app-release.aab, for Play
   ./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk, to install directly
   ```
4. **Phone login in release builds** needs the release key fingerprints in Firebase: Project settings → your Android app → Add fingerprint. Add the SHA-1 and SHA-256 of the upload key (`keytool -list -v -keystore ~/keys/brokebuddy-upload.jks -alias upload`). Once the app is on Play, also add the **app signing key** fingerprints from Play Console → Test and release → App integrity. Then download `google-services.json` again.
5. Raise `versionCode` (and `versionName`) in `android/app/build.gradle` for every upload.

With Play App Signing (the default), Google holds the key that signs the app users install. If the upload key is lost, Play support can reset it.

## Look and feel

The web app's palette, font and icons, so the two feel like one product (`src/theme.js`):

- **Colours:** near-black navy (#070b14), slate surfaces with a hairline border, and the blue → violet brand gradient (#3b82f6 → #8b5cf6).
- **Light and dark:** Account → Appearance offers System, Light or Dark. The web has no light theme, so the light palette keeps the brand colours on white with deeper text and icon tones. Styles come from `makeStyles((colors) => …)` in `src/ThemeContext.js` (one StyleSheet per theme), and components read `useTheme()`; don't import colours directly. The choice is saved natively (`settings/ThemeSettingModule.kt`) and applied before the first screen draws, so there's no flash, and native dialogs follow it.
- **Font:** Plus Jakarta Sans, bundled in `android/app/src/main/assets/fonts` under the SIL Open Font License (licence file alongside). Styles name a weight file through `font.*`, never `fontWeight`.
- **Icons:** lucide (`lucide-react-native`, the same set as the web's `lucide-react`), drawn with `react-native-svg`. Only the icons listed in `src/components/Icon.js` are bundled.
- **Gradients:** `src/components/Gradient.js`, drawn with SVG, so no separate gradient library is needed.
- **Building blocks:** `src/components/ui.js`. The tab bar (`src/navigation/TabBar.js`) is a floating bar after SplitSync's.

## App icon

Made from the web logo (`web-app/src/assets/logo.png`) on its own background colour (#060A14):

- **Android 8 and later:** an adaptive icon (`res/mipmap-anydpi-v26/`). The logo sits inside the 66dp safe zone of the 108dp layer, so any launcher mask (circle, squircle and so on) keeps it whole.
- **Older versions:** square and round PNGs at every density.
- **Play listing:** `store/play-icon-512.png`, the full square with no mask; Play applies its own.

If the logo changes, regenerate them all from the new one.
