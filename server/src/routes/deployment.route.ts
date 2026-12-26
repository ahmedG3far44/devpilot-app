import {Router} from 'express';
import {authMiddleware} from '../middlewares/auth';
import {memberMiddleware} from '../middlewares/member';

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
router.use(authMiddleware, memberMiddleware);


// get all projects
router.get('/', getProjectsList);

// deploy project
router.post('/deploy', deployProject);

// redeploy project
router.post('/:project_id/redeploy', reDeployProject);

// get project details
router.get('/:project_id', getProjectDetails);

// delete project
router.delete('/:project_id', deleteProject);


// stop project
router.post('/:project_id/stop', stopProject);

// start project
router.post('/:project_id/start', startProject);


// sync environment variables
router.post('/:project_id/sync', syncProjectEnv);

// enable/disable auto deploy from the project branch
router.patch('/:project_id/auto-deploy', toggleAutoDeploy);

// get project metrics (CPU, memory, uptime)
router.get('/:project_id/metrics', getProjectMetrics);

// stream deployment logs (SSE)
router.get('/:project_id/logs/stream', streamDeploymentLogs);

// stream real-time webhook & redeploy events (SSE)
router.get('/:project_id/events', streamProjectEvents);

export default router;