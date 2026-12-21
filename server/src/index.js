import express from "express";
import cors from "cors";
import "./config/env.js";
import cookieParser from "cookie-parser";
import passport from "./config/passport.js";

import prisma from "./lib/prisma.js";

import authRoutes from "./routes/auth.routes.js";
import transactionRoutes from "./routes/transaction.routes.js";
import budgetRoutes from "./routes/budget.routes.js";
import insightsRoutes from "./routes/insights.routes.js";
import { CORS_METHODS } from "./lib/corsMethods.js";
import nicknameRoutes from "./routes/nickname.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import userRoutes from "./routes/user.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import { startInternalServer } from "./internal/server.js";
import { chatEngine } from "./services/chat.service.js";
import devChatRoutes, { isDevChatEnabled } from "./routes/devChat.routes.js";

const app = express();

app.use(cookieParser());
app.use(express.json());
app.use(passport.initialize());

const normalizeOrigin = (origin) => origin?.replace(/\/$/, "");

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://brokebuddy.app",
  "https://www.brokebuddy.app",

  process.env.FRONTEND_URL,
]
  .filter(Boolean)
  .map(normalizeOrigin);

console.log("Allowed Origins:", allowedOrigins);

const corsOptions = {
  origin(origin, callback) {
    const normalizedOrigin = normalizeOrigin(origin);

    console.log("Incoming Origin:", origin);
    console.log("Normalized Origin:", normalizedOrigin);

    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    console.error("❌ Blocked Origin:", normalizedOrigin);

    return callback(new Error("CORS not allowed"));
  },
  methods: CORS_METHODS,
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

app.get("/", (req, res) => {
  res.send("Backend is working!");
});

app.get("/health", (_, res) => {
  res.status(200).json({
    status: "ok",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/insights", insightsRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/nicknames", nicknameRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/user", userRoutes);

// Lets the web app's dev mode talk to the real BUD with mock data. Off by
// default; see devChat.routes.js.
if (isDevChatEnabled()) {
  console.warn("⚠️  DEV_CHAT_ENABLED: /api/dev/chat is on (local requests only, no login)");
  app.use("/api/dev/chat", devChatRoutes);
}

const PORT = process.env.PORT || 4000;

async function startServer() {
  try {
    await prisma.$connect();
    console.log("✅ Connected to PostgreSQL");

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`🤖 BUD engine: ${chatEngine()}`);
    });
  } catch (err) {
    console.error("❌ Failed to connect to PostgreSQL");
    console.error(err);
    process.exit(1);
  }

  // BUD's tools, for the Python service only (separate port, not published).
  try {
    await startInternalServer();
  } catch (err) {
    console.error("❌ Failed to start the internal tool API");
    console.error(err);
    process.exit(1);
  }
}

startServer();