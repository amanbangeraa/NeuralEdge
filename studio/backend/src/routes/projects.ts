/**
 * Project Routes — /api/projects
 */

import { Router, Request, Response } from 'express';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ProjectService } from '../services/ProjectService';
import { ApiResponse } from '../types';

const execFileAsync = promisify(execFile);

export function createProjectRoutes(projectService: ProjectService): Router {
  const router = Router();

  // GET /api/projects — list recent projects
  router.get('/', (_req: Request, res: Response) => {
    const projects = projectService.getRecentProjects();
    res.json({ ok: true, data: projects } as ApiResponse);
  });

  // GET /api/projects/:id — get single project
  router.get('/:id', (req: Request, res: Response) => {
    const project = projectService.getProject(req.params.id);
    if (!project) {
      return res.status(404).json({ ok: false, error: 'Project not found' });
    }
    res.json({ ok: true, data: project });
  });

  // POST /api/projects — create new project
  router.post('/', async (req: Request, res: Response) => {
    try {
      const {
        name,
        location,
        type = 'blank',
        boardId = 'esp32dev',
        framework = 'arduino',
        language = 'cpp',
        acceleratorId = 'neuraledge-x1',
        backend = 'fpga_offload',
      } = req.body;

      if (!name) {
        return res.status(400).json({ ok: false, error: 'Project name is required' });
      }

      const projectLocation = location || path.join(os.homedir(), 'NeuralEdgeProjects');
      const project = await projectService.createProject(
        name, projectLocation, type, boardId,
        framework, language, acceleratorId, backend
      );

      res.status(201).json({ ok: true, data: project } as ApiResponse);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/projects/open — open existing project
  router.post('/open', async (req: Request, res: Response) => {
    try {
      const { path: projectPath } = req.body;
      if (!projectPath) {
        return res.status(400).json({ ok: false, error: 'Project path is required' });
      }
      const project = await projectService.openProject(projectPath);
      res.json({ ok: true, data: project });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // GET /api/projects/:id/files — file tree
  router.get('/:id/files', async (req: Request, res: Response) => {
    try {
      const tree = await projectService.getFileTree(req.params.id);
      res.json({ ok: true, data: tree });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // GET /api/projects/:id/files/* — read file content
  router.get('/:id/files/*', async (req: Request, res: Response) => {
    try {
      const filePath = (req.params as any)[0];
      const content = await projectService.readFile(req.params.id, filePath);
      res.json({ ok: true, data: { content, path: filePath } });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // PUT /api/projects/:id/files/* — write file content
  router.put('/:id/files/*', async (req: Request, res: Response) => {
    try {
      const filePath = (req.params as any)[0];
      const { content } = req.body;
      await projectService.writeFile(req.params.id, filePath, content);
      res.json({ ok: true, message: 'File saved' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/projects/:id/files — create file
  router.post('/:id/files', async (req: Request, res: Response) => {
    try {
      const { path: filePath } = req.body;
      await projectService.createFile(req.params.id, filePath);
      res.status(201).json({ ok: true, message: 'File created' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // PATCH /api/projects/:id/config — update config
  router.patch('/:id/config', async (req: Request, res: Response) => {
    try {
      const project = await projectService.updateProjectConfig(req.params.id, req.body);
      res.json({ ok: true, data: project });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ─── Git sub-routes ────────────────────────────────────────────────────────

  /** Resolve the project root path, or reject with 404. */
  const resolveProjectPath = (id: string, res: Response): string | null => {
    const project = projectService.getProject(id);
    if (!project) { res.status(404).json({ ok: false, error: 'Project not found' }); return null; }
    return project.path;
  };

  // GET /api/projects/:id/git/branch
  router.get('/:id/git/branch', async (req: Request, res: Response) => {
    const root = resolveProjectPath(req.params.id, res);
    if (!root) return;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root });
      res.json({ ok: true, branch: stdout.trim() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.stderr ?? err.message });
    }
  });

  // GET /api/projects/:id/git/status  → { porcelain: string }
  router.get('/:id/git/status', async (req: Request, res: Response) => {
    const root = resolveProjectPath(req.params.id, res);
    if (!root) return;
    try {
      const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd: root });
      res.json({ ok: true, porcelain: stdout });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.stderr ?? err.message });
    }
  });

  // POST /api/projects/:id/git/stage  body: { path, stage: bool }
  router.post('/:id/git/stage', async (req: Request, res: Response) => {
    const root = resolveProjectPath(req.params.id, res);
    if (!root) return;
    const { path: filePath, stage } = req.body;
    if (!filePath) return res.status(400).json({ ok: false, error: 'path is required' });
    try {
      const args = stage ? ['add', '--', filePath] : ['restore', '--staged', '--', filePath];
      await execFileAsync('git', args, { cwd: root });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.stderr ?? err.message });
    }
  });

  // POST /api/projects/:id/git/commit  body: { message }
  router.post('/:id/git/commit', async (req: Request, res: Response) => {
    const root = resolveProjectPath(req.params.id, res);
    if (!root) return;
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ ok: false, error: 'message is required' });
    try {
      const { stdout } = await execFileAsync('git', ['commit', '-m', message], { cwd: root });
      res.json({ ok: true, output: stdout.trim() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.stderr ?? err.message });
    }
  });

  // POST /api/projects/:id/git/push
  router.post('/:id/git/push', async (req: Request, res: Response) => {
    const root = resolveProjectPath(req.params.id, res);
    if (!root) return;
    try {
      const { stdout, stderr } = await execFileAsync('git', ['push'], { cwd: root, timeout: 30000 });
      res.json({ ok: true, output: (stdout + stderr).trim() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.stderr ?? err.message });
    }
  });

  return router;
}
