import { Response, NextFunction } from "express";
import Jwt, { JwtPayload } from "jsonwebtoken";
import { AuthRequest } from "../types";
import env from "../config/env";
import User from "../models/User";

export const authMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const token = req.cookies?.session;

    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const decoded = Jwt.verify(token, env.JWT_SECRET!) as JwtPayload;

    if (!decoded || typeof decoded.username !== "string" ||
        !["string", "number"].includes(typeof decoded.id)) {
      return res.status(401).json({ error: "Invalid token" });
    }

    const dbUser = await User.findOne({ username: decoded.username, githubId: decoded.id }).select(
      "_id username isAdmin blocked plan authProvider",
    );

    if (!dbUser) {
      return res.status(401).json({ error: "User account no longer exists" });
    }

    if (dbUser.blocked) {
      return res.status(403).json({ error: "Account suspended. Contact support." });
    }

    if (dbUser.authProvider === "local") delete req.cookies.access_token;

    req.user = {
      id: decoded.id,
      name: decoded.name,
      username: decoded.username,
      repos_url: decoded.repos_url,
      avatar_url: decoded.avatar_url,
    };
    req.dbUser = {
      _id: String(dbUser._id),
      username: dbUser.username,
      isAdmin: dbUser.isAdmin,
      blocked: dbUser.blocked,
      plan: dbUser.plan,
    };

    next();
  } catch (error) {
    if (error instanceof Jwt.TokenExpiredError) {
      return res.status(401).json({ error: "Session expired" });
    }
    if (error instanceof Jwt.JsonWebTokenError) {
      return res.status(401).json({ error: "Invalid token" });
    }
    console.error("Auth middleware error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};
