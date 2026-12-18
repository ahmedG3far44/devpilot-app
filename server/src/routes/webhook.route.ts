import { Router } from "express";

import { githubWebhook } from "../controllers/webhook.controller";

const router = Router();

// GitHub calls this endpoint directly; authentication is the HMAC signature.
router.post("/github/:project_id", githubWebhook);

export default router;
