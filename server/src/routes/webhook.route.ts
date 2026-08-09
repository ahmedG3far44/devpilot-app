import express, { Router } from "express";
import { githubWebhookController } from "../controllers/github.controller";
import { authMiddleware } from "../middlewares/auth";

const router = Router();

router.post(
  "/github/webhook",
  authMiddleware,
  express.raw({ type: "application/json" }),
  githubWebhookController,
);

export default router;
