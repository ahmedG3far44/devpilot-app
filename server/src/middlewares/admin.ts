import { Response, NextFunction } from "express";
import { AuthRequest } from "../types";

export const adminMiddleware = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Authentication required" });
  }
  if (!req.dbUser.isAdmin) {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};
