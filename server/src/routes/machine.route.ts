import { Router } from "express";
import { authMiddleware } from "../middlewares/auth";

import {
  createMachine,
  deleteMachine,
  getMachines,
  prepareMachine,
  testConnection,
  testMachineConnection,
} from "../controllers/machine.controller";

const router = Router();

router.get("/", authMiddleware, getMachines);
router.post("/", authMiddleware, createMachine);
router.post("/test-connection", authMiddleware, testConnection);
router.post(
  "/:machine_id/prepare",
  authMiddleware,
  prepareMachine,
);
router.post(
  "/:machine_id/test",
  authMiddleware,
  testMachineConnection,
);
router.delete("/:machine_id", authMiddleware, deleteMachine);

export default router;