import http from "node:http";

const SRC = new URL("../src/", import.meta.url);
let importCount = 0;

/**
 * Import a module from src/ as a new instance, so values it reads from
 * process.env at load time reflect the current test's settings.
 */
export const importFresh = (relativePath) =>
  import(`${new URL(relativePath, SRC).href}?instance=${importCount++}`);

/**
 * A stand-in for the Python service. `handler(request)` returns
 * { status, body }, or null to never answer. Every request is recorded.
 */
export const startFakePython = async (handler) => {
  const requests = [];

  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const request = {
        url: req.url,
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      };
      requests.push(request);

      const reply = handler(request);
      if (!reply) return;

      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
};

/** Minimal Express response double. */
export const fakeResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
  end() {
    return this;
  },
});
