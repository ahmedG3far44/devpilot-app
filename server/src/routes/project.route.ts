import {Router} from "express";
import {authMiddleware} from "../middlewares/auth";
import {memberMiddleware} from "../middlewares/member";
import {detectProjectType, getProjectById, getProjectsList} from "../controllers/project.controller";


const router = Router();


router.use(authMiddleware, memberMiddleware);
router.get("/", getProjectsList);
router.get("/detect", detectProjectType);
router.get("/:project_id", getProjectById);

export default router;
