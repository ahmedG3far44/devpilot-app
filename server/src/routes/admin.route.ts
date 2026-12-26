import { Router } from "express";

import { authMiddleware } from "../middlewares/auth";
import { adminMiddleware } from "../middlewares/admin";
import { createMachine } from "../controllers/machine.controller";
import {
  createPlan,
  deletePlan,
  deleteProjectAsAdmin,
  getDefaultMachine,
  getMachineDetail,
  getOverview,
  getProjectDetail,
  getSettings,
  getUserDetail,
  listAllMachines,
  listDomains,
  listPlans,
  listProjects,
  listUsers,
  prepareDefaultMachine,
  refreshAllProjectStats,
  saveDefaultMachine,
  setMachineAsDefault,
  streamProjectLogsAsAdmin,
  testDefaultMachine,
  testMachineAsAdmin,
  updatePlan,
  updateProjectAsAdmin,
  updateSettings,
  updateUser,
} from "../controllers/admin.controller";

const router = Router();

router.use(authMiddleware, adminMiddleware);

router.get("/overview", getOverview);
router.post("/stats/refresh", refreshAllProjectStats);

router.get("/users", listUsers);
router.get("/users/:user_id", getUserDetail);
router.patch("/users/:user_id", updateUser);

router.get("/projects", listProjects);
router.get("/projects/:project_id", getProjectDetail);
router.patch("/projects/:project_id", updateProjectAsAdmin);
router.delete("/projects/:project_id", deleteProjectAsAdmin);
router.get("/projects/:project_id/logs/stream", streamProjectLogsAsAdmin);

router.get("/machines", listAllMachines);
router.post("/machines", createMachine);
router.get("/domains", listDomains);
router.get("/machines/:machine_id", getMachineDetail);
router.post("/machines/:machine_id/test", testMachineAsAdmin);
router.post("/machines/:machine_id/set-default", setMachineAsDefault);

router.get("/default-machine", getDefaultMachine);
router.put("/default-machine", saveDefaultMachine);
router.post("/default-machine/test", testDefaultMachine);
router.post("/default-machine/prepare", prepareDefaultMachine);

router.get("/plans", listPlans);
router.post("/plans", createPlan);
router.patch("/plans/:plan_id", updatePlan);
router.delete("/plans/:plan_id", deletePlan);

router.get("/settings", getSettings);
router.put("/settings", updateSettings);

export default router;
