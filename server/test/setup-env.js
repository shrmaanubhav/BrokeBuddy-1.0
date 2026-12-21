// Loaded before every test file (see the "test" script in package.json).
// Fixed values so tests never depend on a developer's .env or reach real services.
process.env.NODE_ENV = "test";
process.env.INTERNAL_API_TOKEN = "t".repeat(48);
process.env.PYTHON_API_URL = "http://127.0.0.1:9"; // nothing listens here
process.env.JWT_SECRET = "test-jwt-secret";
process.env.TOKEN_ENCRYPTION_KEY = "00".repeat(32);
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";
delete process.env.BUD_ENGINE; // the default engine (agent) unless a test says otherwise
