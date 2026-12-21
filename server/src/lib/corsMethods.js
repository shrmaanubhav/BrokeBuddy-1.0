/**
 * HTTP methods the browser may use cross-origin (the web app and the API are
 * on different origins). Every method a route uses must be here, or the
 * browser blocks the request at the preflight; test/cors.test.js checks this.
 */
export const CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
