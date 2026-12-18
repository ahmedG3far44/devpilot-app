import {Router} from "express";

import authRouter from "./auth.route"
import projectRouter from "./project.route"
import deployRouter from "./deployment.route"
import userRouter from "./user.route"
import machineRouter from "./machine.route"
import webhookRouter from "./webhook.route"
import adminRouter from "./admin.route"



const router = Router()




router.use("/", userRouter)
router.use("/auth", authRouter)
router.use("/project", projectRouter)
router.use("/deployment", deployRouter)
router.use("/machine", machineRouter)
router.use("/webhooks", webhookRouter)
router.use("/admin", adminRouter)



export default router;
