/**
 * Where the BrokeBuddy server is.
 *
 * Development: the server on this computer. With the phone on USB, run
 *   adb reverse tcp:4000 tcp:4000
 * once per connection, and "localhost" on the phone reaches it.
 * Release builds always use production.
 */
export const PRODUCTION_API_URL = "https://api.brokebuddy.app";
export const DEVELOPMENT_API_URL = "http://localhost:4000";

export const API_URL = __DEV__ ? DEVELOPMENT_API_URL : PRODUCTION_API_URL;
