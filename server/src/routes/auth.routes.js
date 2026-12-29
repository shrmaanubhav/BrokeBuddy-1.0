import express from "express";
import passport from "passport";
import prisma from "../lib/prisma.js";
import { googleCallback, logout } from "../controllers/auth.controller.js";

import { protectRoute } from "../middleware/auth.middleware.js";
import { authRateLimit, tokenRateLimit } from "../middleware/authRateLimit.js";
import { refreshTokens, revokeTokens } from "../controllers/token.controller.js";
import { phoneLogin } from "../controllers/phoneAuth.controller.js";

const router = express.Router();
/* ---------------- Google OAuth ---------------- */

router.get(
  "/google",
  authRateLimit,
  passport.authenticate("google", {
    scope: [
      "profile",
      "email",
      "https://www.googleapis.com/auth/gmail.readonly",
    ],
    accessType: "offline",
    prompt: "consent",
    session: false,
  })
);

router.get(
  "/google/callback",
  authRateLimit,
  passport.authenticate("google", {
    failureRedirect: `${process.env.FRONTEND_URL}/login`,
    session: false,
  }),
  googleCallback
);

/* ---------------------------------------------- */

router.get("/checkAuth", protectRoute, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        picture: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        msg: "User not found",
      });
    }

    return res.status(200).json(user);
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      msg: "Server error",
    });
  }
});

router.post("/logout", logout);

/* ---------- Mobile sessions (Bearer tokens) ---------- */

// Phone OTP login: the app sends the Firebase ID token it got after the SMS code.
router.post("/phone/firebase", authRateLimit, phoneLogin);

router.post("/token/refresh", tokenRateLimit, refreshTokens);
router.post("/token/revoke", tokenRateLimit, revokeTokens);

export default router;