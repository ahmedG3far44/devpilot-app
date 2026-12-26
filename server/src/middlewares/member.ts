import { NextFunction, Response } from "express";
import { AuthRequest } from "../types";

export function memberMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.dbUser?.isAdmin) {
    return res.status(403).json({ error: "Use the admin dashboard" });
  }
  next();
}
