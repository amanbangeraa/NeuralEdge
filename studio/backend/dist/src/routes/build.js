"use strict";
/**
 * Build Routes — /api/build
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createBuildRoutes = createBuildRoutes;
const express_1 = require("express");
function createBuildRoutes(buildService, projectService) {
    const router = (0, express_1.Router)();
    // GET /api/build/state — current build state
    router.get('/state', (_req, res) => {
        res.json({ ok: true, data: buildService.getState() });
    });
    // POST /api/build — build project
    router.post('/', async (req, res) => {
        try {
            const { projectId, mode = 'all' } = req.body;
            if (!projectId)
                return res.status(400).json({ ok: false, error: 'projectId required' });
            const project = projectService.getProject(projectId);
            if (!project)
                return res.status(404).json({ ok: false, error: 'Project not found' });
            // Fire and forget — client listens via WebSocket
            buildService.build(project, mode).catch(() => { });
            res.json({ ok: true, message: 'Build started', data: buildService.getState() });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/build/deploy — full deploy pipeline
    router.post('/deploy', async (req, res) => {
        try {
            const { projectId } = req.body;
            if (!projectId)
                return res.status(400).json({ ok: false, error: 'projectId required' });
            const project = projectService.getProject(projectId);
            if (!project)
                return res.status(404).json({ ok: false, error: 'Project not found' });
            buildService.deploy(project).catch(() => { });
            res.json({ ok: true, message: 'Deploy started', data: buildService.getState() });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/build/abort — abort current build
    router.post('/abort', (_req, res) => {
        buildService.abort();
        res.json({ ok: true, message: 'Build aborted' });
    });
    return router;
}
//# sourceMappingURL=build.js.map