import { createInternalApp } from "./app.js";

export const DEFAULT_INTERNAL_PORT = 4001;

/**
 * Start the internal tool API on its own port. In Docker it is only
 * `expose`d to the other containers, never published to the host.
 */
export const startInternalServer = ({ port = Number(process.env.INTERNAL_PORT) || DEFAULT_INTERNAL_PORT } = {}) =>
  new Promise((resolve, reject) => {
    const server = createInternalApp().listen(port, () => {
      console.log(`🔒 Internal tool API on port ${port}`);
      resolve(server);
    });
    server.on("error", reject);
  });
