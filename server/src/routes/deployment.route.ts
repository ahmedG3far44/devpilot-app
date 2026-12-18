import {Router} from 'express';
import {authMiddleware} from '../middlewares/auth';

import {
    deleteProject,
    deployProject,
    getProjectDetails,
    getProjectMetrics,
    reDeployProject,
    startProject,
    stopProject,
    streamDeploymentLogs,
    streamProjectEvents,
    syncProjectEnv,
    toggleAutoDeploy
} from '../controllers/deployment.controller';
import {getProjectsList} from '../controllers/project.controller';

const router = Router();


// get all projects
router.get('/', authMiddleware, getProjectsList);

// deploy project
router.post('/deploy', authMiddleware, deployProject);

// redeploy project
router.post('/:project_id/redeploy', authMiddleware, reDeployProject);

// get project details
router.get('/:project_id', authMiddleware, getProjectDetails);

// delete project
router.delete('/:project_id', authMiddleware, deleteProject);


// stop project
router.post('/:project_id/stop', authMiddleware, stopProject);

// start project
router.post('/:project_id/start', authMiddleware, startProject);


// sync environment variables
router.post('/:project_id/sync', authMiddleware, syncProjectEnv);

// enable/disable auto deploy from the project branch
router.patch('/:project_id/auto-deploy', authMiddleware, toggleAutoDeploy);

// get project metrics (CPU, memory, uptime)
router.get('/:project_id/metrics', authMiddleware, getProjectMetrics);

// stream deployment logs (SSE)
router.get('/:project_id/logs/stream', authMiddleware, streamDeploymentLogs);

// stream real-time webhook & redeploy events (SSE)
router.get('/:project_id/events', authMiddleware, streamProjectEvents);

export default router;