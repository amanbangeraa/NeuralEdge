/**
 * Model Routes — /api/models
 */

import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs-extra';
import os from 'os';
import { ModelService } from '../services/ModelService';

const upload = multer({
  dest: path.join(os.tmpdir(), 'neuraledge-uploads'),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
});

export function createModelRoutes(modelService: ModelService): Router {
  const router = Router();

  // GET /api/models — list all models
  router.get('/', (_req: Request, res: Response) => {
    res.json({ ok: true, data: modelService.getModels() });
  });

  // GET /api/models/:id — get single model
  router.get('/:id', (req: Request, res: Response) => {
    const model = modelService.getModel(req.params.id);
    if (!model) return res.status(404).json({ ok: false, error: 'Model not found' });
    res.json({ ok: true, data: model });
  });

  // POST /api/models/import — import model file
  router.post('/import', upload.single('model'), async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded' });

      const projectModelsDir = req.body.projectPath
        ? path.join(req.body.projectPath, 'models')
        : path.join(os.homedir(), 'NeuralEdgeProjects', 'models');

      // Rename uploaded file to original name
      const destPath = path.join(os.tmpdir(), 'neuraledge-uploads', req.file.originalname);
      await fs.move(req.file.path, destPath, { overwrite: true });

      const model = await modelService.importModel(destPath, projectModelsDir);
      res.status(201).json({ ok: true, data: model });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/models/:id/compile — compile model
  router.post('/:id/compile', async (req: Request, res: Response) => {
    try {
      const { targetAccelerator = 'neuraledge-x1', quantization = 'int8', optimization = 'balanced' } = req.body;
      const model = await modelService.compileModel({
        modelId: req.params.id,
        targetAccelerator,
        quantization,
        optimization,
      });
      res.json({ ok: true, data: model });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/models/:id/optimize — optimize model
  router.post('/:id/optimize', async (req: Request, res: Response) => {
    try {
      const { profile = 'balanced' } = req.body;
      const model = await modelService.optimizeModel(req.params.id, profile);
      res.json({ ok: true, data: model });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/models/:id/benchmark — benchmark model
  router.post('/:id/benchmark', async (req: Request, res: Response) => {
    try {
      const result = await modelService.benchmarkModel(req.params.id);
      res.json({ ok: true, data: result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/models/:id/deploy — deploy model
  router.post('/:id/deploy', async (req: Request, res: Response) => {
    try {
      const model = await modelService.deployModel(req.params.id);
      res.json({ ok: true, data: model });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // DELETE /api/models/:id — delete model
  router.delete('/:id', (req: Request, res: Response) => {
    const success = modelService.deleteModel(req.params.id);
    if (!success) return res.status(404).json({ ok: false, error: 'Model not found' });
    res.json({ ok: true, message: 'Model deleted' });
  });

  return router;
}
