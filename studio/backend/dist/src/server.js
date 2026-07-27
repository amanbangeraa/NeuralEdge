"use strict";
/**
 * NeuralEdge Studio — Backend Server Entry Point
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.wsManager = exports.server = exports.app = void 0;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const http_1 = require("http");
const path_1 = __importDefault(require("path"));
const ProjectService_1 = require("./services/ProjectService");
const DeviceService_1 = require("./services/DeviceService");
const BuildService_1 = require("./services/BuildService");
const ModelService_1 = require("./services/ModelService");
const TerminalService_1 = require("./services/TerminalService");
const WebSocketManager_1 = require("./ws/WebSocketManager");
const projects_1 = require("./routes/projects");
const devices_1 = require("./routes/devices");
const models_1 = require("./routes/models");
const build_1 = require("./routes/build");
const terminal_1 = require("./routes/terminal");
const PORT = parseInt(process.env.PORT || '3001', 10);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
// ─── App Setup ────────────────────────────────────────────────────────────────
const app = (0, express_1.default)();
exports.app = app;
const server = (0, http_1.createServer)(app);
exports.server = server;
// ─── Middleware ───────────────────────────────────────────────────────────────
app.use((0, cors_1.default)({
    origin: [FRONTEND_URL, 'http://localhost:5173', 'http://localhost:4173'],
    credentials: true,
}));
app.use(express_1.default.json({ limit: '50mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '50mb' }));
// Request logging
app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
});
// ─── Services ─────────────────────────────────────────────────────────────────
const projectService = new ProjectService_1.ProjectService();
const deviceService = new DeviceService_1.DeviceService();
const buildService = new BuildService_1.BuildService();
const modelService = new ModelService_1.ModelService();
const terminalService = new TerminalService_1.TerminalService(projectService);
// ─── WebSocket ────────────────────────────────────────────────────────────────
const wsManager = new WebSocketManager_1.WebSocketManager(server, deviceService, buildService, modelService, terminalService);
exports.wsManager = wsManager;
// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/projects', (0, projects_1.createProjectRoutes)(projectService));
app.use('/api/devices', (0, devices_1.createDeviceRoutes)(deviceService));
app.use('/api/models', (0, models_1.createModelRoutes)(modelService));
app.use('/api/build', (0, build_1.createBuildRoutes)(buildService, projectService));
app.use('/api/terminal', (0, terminal_1.createTerminalRoutes)(terminalService));
// Health check
app.get('/api/health', (_req, res) => {
    res.json({
        ok: true,
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        services: {
            project: 'ready',
            device: 'ready',
            build: 'ready',
            model: 'ready',
            terminal: 'ready',
        },
    });
});
// Toolchains info
app.get('/api/toolchains', (_req, res) => {
    res.json({
        ok: true,
        data: [
            { id: 'python', displayName: 'Python', status: 'installed', version: '3.11.0' },
            { id: 'git', displayName: 'Git', status: 'installed', version: '2.43.0' },
            { id: 'platformio', displayName: 'PlatformIO', status: 'installed', version: '6.1.11' },
            { id: 'esp-idf', displayName: 'ESP-IDF', status: 'not_installed', version: null },
            { id: 'vivado', displayName: 'Vivado', status: 'not_installed', version: null },
            { id: 'cmake', displayName: 'CMake', status: 'installed', version: '3.28.1' },
            { id: 'rust', displayName: 'Rust / Cargo', status: 'installed', version: '1.76.0' },
            { id: 'node', displayName: 'Node.js', status: 'installed', version: process.version },
        ],
    });
});
// ─── Static Frontend (production) ────────────────────────────────────────────
const frontendDist = path_1.default.join(__dirname, '../../frontend/dist');
app.use(express_1.default.static(frontendDist));
app.get('*', (_req, res) => {
    res.sendFile(path_1.default.join(frontendDist, 'index.html'), (err) => {
        if (err)
            res.status(200).json({ message: 'NeuralEdge Studio API' });
    });
});
// ─── Start ────────────────────────────────────────────────────────────────────
server.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════╗
║       NeuralEdge Studio Backend v1.0         ║
║                                              ║
║  HTTP  → http://localhost:${PORT}               ║
║  WS    → ws://localhost:${PORT}/ws               ║
║  CORS  → ${FRONTEND_URL.padEnd(32)}║
╚══════════════════════════════════════════════╝
  `);
});
//# sourceMappingURL=server.js.map