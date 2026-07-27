/**
 * Terminal Routes — /api/terminal
 */

import { Router, Request, Response } from 'express';
import { TerminalService } from '../services/TerminalService';

export function createTerminalRoutes(terminalService: TerminalService): Router {
  const router = Router();

  // GET /api/terminal — list sessions
  router.get('/', (_req: Request, res: Response) => {
    res.json({ ok: true, data: terminalService.getSessions() });
  });

  // POST /api/terminal — create session
  router.post('/', async (req: Request, res: Response) => {
    try {
      const { name, projectId } = req.body;
      const session = await terminalService.createSession(name, projectId);
      res.status(201).json({ ok: true, data: session });
    } catch (err: any) {
      const message = err?.message || 'Failed to create terminal session';
      const status = message.includes('Open a NeuralEdge project before creating a terminal') ? 400 : 500;
      res.status(status).json({ ok: false, error: message });
    }
  });

  // POST /api/terminal/:id/write — write to terminal
  router.post('/:id/write', (req: Request, res: Response) => {
    try {
      const { data } = req.body;
      terminalService.writeToSession(req.params.id, data);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/terminal/:id/resize — resize terminal
  router.post('/:id/resize', (req: Request, res: Response) => {
    try {
      const { cols, rows } = req.body;
      terminalService.resizeSession(req.params.id, cols, rows);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // DELETE /api/terminal/:id — kill session
  router.delete('/:id', (req: Request, res: Response) => {
    terminalService.killSession(req.params.id);
    res.json({ ok: true, message: 'Session killed' });
  });

  return router;
}
