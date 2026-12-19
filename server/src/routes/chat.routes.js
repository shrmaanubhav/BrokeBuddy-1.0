import express from "express";

import { protectRoute } from "../middleware/auth.middleware.js";
import { chatRateLimit } from "../middleware/chatRateLimit.js";
import * as chatController from "../controllers/chat.controller.js";

const router = express.Router();

// Login first, so limits are per user.
router.post("/", protectRoute, chatRateLimit, chatController.chat);

export default router;