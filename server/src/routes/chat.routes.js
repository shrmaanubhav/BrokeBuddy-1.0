import express from "express";

import { protectRoute } from "../middleware/auth.middleware.js";
import { chatRateLimit } from "../middleware/chatRateLimit.js";
import * as chatController from "../controllers/chat.controller.js";

const router = express.Router();

// Login first, so limits are per user.
router.post("/", protectRoute, chatRateLimit, chatController.chat);

// Carrying out (or cancelling) a change BUD proposed: only the logged-in
// user can, never the model.
router.post("/actions/:id/confirm", protectRoute, chatController.confirmAction);
router.post("/actions/:id/cancel", protectRoute, chatController.cancelAction);

// The user's own conversations, for the sidebar and reloads.
router.get("/conversations", protectRoute, chatController.listConversations);
router.get("/conversations/:id", protectRoute, chatController.getConversation);
router.delete("/conversations/:id", protectRoute, chatController.deleteConversation);

export default router;