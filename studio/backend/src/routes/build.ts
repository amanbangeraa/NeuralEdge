/**
 * Build Routes — /api/build
 */

import { Router, Request, Response } from 'express';
import { BuildService } from '../services/BuildService';
import { ProjectService } from '../services/ProjectService';
import { DeviceService } from '../services/DeviceService';

export function createBuildRoutes(
  buildService: BuildService,
  projectService: ProjectService,
  deviceService: DeviceService
): Router {
  const router = Router();

  // GET /api/build/state — current build state
  router.get('/state', (_req: Request, res: Response) => {
    res.json({ ok: true, data: buildService.getState() });
  });

  // POST /api/build — build project
  router.post('/', async (req: Request, res: Response) => {
    try {
      const { projectId, mode = 'all' } = req.body;
      if (!projectId) return res.status(400).json({ ok: false, error: 'projectId required' });

      const project = projectService.getProject(projectId);
      if (!project) return res.status(404).json({ ok: false, error: 'Project not found' });

      // Fire and forget — client listens via WebSocket
      buildService.build(project, mode).catch(() => {});
      res.json({ ok: true, message: 'Build started', data: buildService.getState() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/build/deploy — full deploy pipeline
  router.post('/deploy', async (req: Request, res: Response) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ ok: false, error: 'projectId required' });

      const project = projectService.getProject(projectId);
      if (!project) return res.status(404).json({ ok: false, error: 'Project not found' });

      buildService.deploy(project).catch(() => {});
      res.json({ ok: true, message: 'Deploy started', data: buildService.getState() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/build/flash — build and flash firmware only
  router.post('/flash', async (req: Request, res: Response) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ ok: false, error: 'projectId required' });

      const project = projectService.getProject(projectId);
      if (!project) return res.status(404).json({ ok: false, error: 'Project not found' });

      const device = deviceService.getMCU();
      const serialPort = device?.port && !device.port.startsWith('http')
        ? { path: device.port, baudRate: device.baudRate }
        : null;

      if (serialPort) await deviceService.disconnect();

      buildService.flash(project)
        .catch(() => {})
        .finally(async () => {
          if (serialPort) {
            try {
              await deviceService.connect(serialPort.path, serialPort.baudRate);
            } catch {
              // The upload may have changed the device port; the next scan can rediscover it.
            }
          }
        });

      res.json({ ok: true, message: 'Flash started', data: buildService.getState() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/build/abort — abort current build
  router.post('/abort', (_req: Request, res: Response) => {
    buildService.abort();
    res.json({ ok: true, message: 'Build aborted' });
  });

  return router;
}
