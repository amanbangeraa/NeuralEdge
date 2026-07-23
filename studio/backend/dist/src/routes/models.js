"use strict";
/**
 * Model Routes — /api/models
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createModelRoutes = createModelRoutes;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_extra_1 = __importDefault(require("fs-extra"));
const os_1 = __importDefault(require("os"));
const upload = (0, multer_1.default)({
    dest: path_1.default.join(os_1.default.tmpdir(), 'neuraledge-uploads'),
    limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
});
function createModelRoutes(modelService) {
    const router = (0, express_1.Router)();
    // GET /api/models — list all models
    router.get('/', (_req, res) => {
        res.json({ ok: true, data: modelService.getModels() });
    });
    // GET /api/models/:id — get single model
    router.get('/:id', (req, res) => {
        const model = modelService.getModel(req.params.id);
        if (!model)
            return res.status(404).json({ ok: false, error: 'Model not found' });
        res.json({ ok: true, data: model });
    });
    // POST /api/models/import — import model file
    router.post('/import', upload.single('model'), async (req, res) => {
        try {
            if (!req.file)
                return res.status(400).json({ ok: false, error: 'No file uploaded' });
            const projectModelsDir = req.body.projectPath
                ? path_1.default.join(req.body.projectPath, 'models')
                : path_1.default.join(os_1.default.homedir(), 'NeuralEdgeProjects', 'models');
            // Rename uploaded file to original name
            const destPath = path_1.default.join(os_1.default.tmpdir(), 'neuraledge-uploads', req.file.originalname);
            await fs_extra_1.default.move(req.file.path, destPath, { overwrite: true });
            const model = await modelService.importModel(destPath, projectModelsDir);
            res.status(201).json({ ok: true, data: model });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/models/:id/compile — compile model
    router.post('/:id/compile', async (req, res) => {
        try {
            const { targetAccelerator = 'neuraledge-x1', quantization = 'int8', optimization = 'balanced' } = req.body;
            const model = await modelService.compileModel({
                modelId: req.params.id,
                targetAccelerator,
                quantization,
                optimization,
            });
            res.json({ ok: true, data: model });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/models/:id/optimize — optimize model
    router.post('/:id/optimize', async (req, res) => {
        try {
            const { profile = 'balanced' } = req.body;
            const model = await modelService.optimizeModel(req.params.id, profile);
            res.json({ ok: true, data: model });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/models/:id/benchmark — benchmark model
    router.post('/:id/benchmark', async (req, res) => {
        try {
            const result = await modelService.benchmarkModel(req.params.id);
            res.json({ ok: true, data: result });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/models/:id/deploy — deploy model
    router.post('/:id/deploy', async (req, res) => {
        try {
            const model = await modelService.deployModel(req.params.id);
            res.json({ ok: true, data: model });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // DELETE /api/models/:id — delete model
    router.delete('/:id', (req, res) => {
        const success = modelService.deleteModel(req.params.id);
        if (!success)
            return res.status(404).json({ ok: false, error: 'Model not found' });
        res.json({ ok: true, message: 'Model deleted' });
    });
    return router;
}
//# sourceMappingURL=models.js.map