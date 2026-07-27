"use strict";
/**
 * Terminal Routes — /api/terminal
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTerminalRoutes = createTerminalRoutes;
const express_1 = require("express");
function createTerminalRoutes(terminalService) {
    const router = (0, express_1.Router)();
    // GET /api/terminal — list sessions
    router.get('/', (_req, res) => {
        res.json({ ok: true, data: terminalService.getSessions() });
    });
    // POST /api/terminal — create session
    router.post('/', async (req, res) => {
        try {
            const { name, projectId } = req.body;
            const session = await terminalService.createSession(name, projectId);
            res.status(201).json({ ok: true, data: session });
        }
        catch (err) {
            const message = err?.message || 'Failed to create terminal session';
            const status = message.includes('Open a NeuralEdge project before creating a terminal') ? 400 : 500;
            res.status(status).json({ ok: false, error: message });
        }
    });
    // POST /api/terminal/:id/write — write to terminal
    router.post('/:id/write', (req, res) => {
        try {
            const { data } = req.body;
            terminalService.writeToSession(req.params.id, data);
            res.json({ ok: true });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/terminal/:id/resize — resize terminal
    router.post('/:id/resize', (req, res) => {
        try {
            const { cols, rows } = req.body;
            terminalService.resizeSession(req.params.id, cols, rows);
            res.json({ ok: true });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // DELETE /api/terminal/:id — kill session
    router.delete('/:id', (req, res) => {
        terminalService.killSession(req.params.id);
        res.json({ ok: true, message: 'Session killed' });
    });
    return router;
}
//# sourceMappingURL=terminal.js.map