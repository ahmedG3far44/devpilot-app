import { Router } from "express";

import { authMiddleware } from "../middlewares/auth";
import { memberMiddleware } from "../middlewares/member";
import {
  createMachine,
  deleteMachine,
  listMachines,
  prepareMachine,
  testMachine,
  updateMachine,
} from "../controllers/machine.controller";

const router = Router();

router.use(authMiddleware, memberMiddleware);

router.get("/", listMachines);
router.post("/", createMachine);
router.post("/:machine_id/prepare", prepareMachine);
router.post("/:machine_id/test", testMachine);
router.patch("/:machine_id", updateMachine);
router.delete("/:machine_id", deleteMachine);

export default router;
