/**
 * NeuralEdge Studio — Backend Server Entry Point
 */

import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import path from 'path';

import { ProjectService } from './services/ProjectService';
import { DeviceService } from './services/DeviceService';
import { BuildService } from './services/BuildService';
import { ModelService } from './services/ModelService';
import { TerminalService } from './services/TerminalService';
import { WebSocketManager } from './ws/WebSocketManager';

import { createProjectRoutes } from './routes/projects';
import { createDeviceRoutes } from './routes/devices';
import { createModelRoutes } from './routes/models';
import { createBuildRoutes } from './routes/build';
import { createTerminalRoutes } from './routes/terminal';

const PORT = parseInt(process.env.PORT || '3001', 10);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// ─── App Setup ────────────────────────────────────────────────────────────────

const app = express();
const server = createServer(app);

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(cors({
  origin: [FRONTEND_URL, 'http://localhost:5173', 'http://localhost:4173'],
  credentials: true,
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Request logging
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// ─── Services ─────────────────────────────────────────────────────────────────

const projectService = new ProjectService();
const deviceService = new DeviceService();
const buildService = new BuildService();
const modelService = new ModelService();
const terminalService = new TerminalService(projectService);

// ─── WebSocket ────────────────────────────────────────────────────────────────

const wsManager = new WebSocketManager(
  server,
  deviceService,
  buildService,
  modelService,
  terminalService
);

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/api/projects', createProjectRoutes(projectService));
app.use('/api/devices', createDeviceRoutes(deviceService));
app.use('/api/models', createModelRoutes(modelService));
app.use('/api/build', createBuildRoutes(buildService, projectService, deviceService));
app.use('/api/terminal', createTerminalRoutes(terminalService));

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

const frontendDist = path.join(__dirname, '../../frontend/dist');
app.use(express.static(frontendDist));
app.get('*', (_req, res) => {
  res.sendFile(path.join(frontendDist, 'index.html'), (err) => {
    if (err) res.status(200).json({ message: 'NeuralEdge Studio API' });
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

export { app, server, wsManager };
