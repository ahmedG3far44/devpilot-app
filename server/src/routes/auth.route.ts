import {Router} from "express";
import {
  getUserSessionData,
  githubCallback,
  logout,
  passwordLogin,
} from "../controllers/auth.controller";
import {authMiddleware} from "../middlewares/auth";

const router = Router();


router.get("/me", authMiddleware, getUserSessionData)
router.get("/github/callback", githubCallback)
router.post("/password", passwordLogin)
router.post("/logout", authMiddleware, logout)

export default router;
