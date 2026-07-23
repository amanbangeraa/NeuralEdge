"use strict";
/**
 * Project Routes — /api/projects
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProjectRoutes = createProjectRoutes;
const express_1 = require("express");
const path_1 = __importDefault(require("path"));
const os_1 = __importDefault(require("os"));
function createProjectRoutes(projectService) {
    const router = (0, express_1.Router)();
    // GET /api/projects — list recent projects
    router.get('/', (_req, res) => {
        const projects = projectService.getRecentProjects();
        res.json({ ok: true, data: projects });
    });
    // GET /api/projects/:id — get single project
    router.get('/:id', (req, res) => {
        const project = projectService.getProject(req.params.id);
        if (!project) {
            return res.status(404).json({ ok: false, error: 'Project not found' });
        }
        res.json({ ok: true, data: project });
    });
    // POST /api/projects — create new project
    router.post('/', async (req, res) => {
        try {
            const { name, location, type = 'blank', boardId = 'esp32dev', framework = 'arduino', language = 'cpp', acceleratorId = 'neuraledge-x1', backend = 'fpga_offload', } = req.body;
            if (!name) {
                return res.status(400).json({ ok: false, error: 'Project name is required' });
            }
            const projectLocation = location || path_1.default.join(os_1.default.homedir(), 'NeuralEdgeProjects');
            const project = await projectService.createProject(name, projectLocation, type, boardId, framework, language, acceleratorId, backend);
            res.status(201).json({ ok: true, data: project });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/projects/open — open existing project
    router.post('/open', async (req, res) => {
        try {
            const { path: projectPath } = req.body;
            if (!projectPath) {
                return res.status(400).json({ ok: false, error: 'Project path is required' });
            }
            const project = await projectService.openProject(projectPath);
            res.json({ ok: true, data: project });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // GET /api/projects/:id/files — file tree
    router.get('/:id/files', async (req, res) => {
        try {
            const tree = await projectService.getFileTree(req.params.id);
            res.json({ ok: true, data: tree });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // GET /api/projects/:id/files/* — read file content
    router.get('/:id/files/*', async (req, res) => {
        try {
            const filePath = req.params[0];
            const content = await projectService.readFile(req.params.id, filePath);
            res.json({ ok: true, data: { content, path: filePath } });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // PUT /api/projects/:id/files/* — write file content
    router.put('/:id/files/*', async (req, res) => {
        try {
            const filePath = req.params[0];
            const { content } = req.body;
            await projectService.writeFile(req.params.id, filePath, content);
            res.json({ ok: true, message: 'File saved' });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/projects/:id/files — create file
    router.post('/:id/files', async (req, res) => {
        try {
            const { path: filePath } = req.body;
            await projectService.createFile(req.params.id, filePath);
            res.status(201).json({ ok: true, message: 'File created' });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // PATCH /api/projects/:id/config — update config
    router.patch('/:id/config', async (req, res) => {
        try {
            const project = await projectService.updateProjectConfig(req.params.id, req.body);
            res.json({ ok: true, data: project });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    return router;
}
//# sourceMappingURL=projects.js.map