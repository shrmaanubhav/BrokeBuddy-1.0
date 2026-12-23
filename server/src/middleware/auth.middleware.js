import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";

/**
 * The login token: the web sends it as the httpOnly cookie, the mobile app as
 * "Authorization: Bearer <token>". Both are the same JWT ({ id }, 1 hour).
 * A Bearer header, when present, is used in place of any cookie.
 */
export const tokenFrom = (req) => {
  const header = req.headers?.authorization;

  if (typeof header === "string") {
    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    if (match) return match[1];
  }

  return req.cookies?.token || req.cookies?.jwt || null;
};

export const createProtectRoute = ({ db = prisma } = {}) => async (req, res, next) => {
  const token = tokenFrom(req);

  if (!token) {
    return res.status(401).json({
      msg: "Unauthorized - No token provided",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });

    const user = await db.user.findUnique({
      where: {
        id: decoded.id,
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    if (!user) {
      return res.status(401).json({
        msg: "User not found",
      });
    }

    req.user = user;

    next();
  } catch (err) {
    // The mobile app refreshes on TOKEN_EXPIRED; the web treats any error as
    // logged out, so the status stays 403 as before.
    const code = err?.name === "TokenExpiredError" ? "TOKEN_EXPIRED" : "TOKEN_INVALID";
    if (code === "TOKEN_INVALID") console.error(err);

    return res.status(403).json({
      msg: "Invalid or expired token",
      code,
    });
  }
};

export const protectRoute = createProtectRoute();
