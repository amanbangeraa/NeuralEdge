/**
 * NeuralEdge Studio — Backend Server Entry Point
 */

import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import path from 'path';

import {
  ToolchainRegistry,
  ToolchainDetector,
  PythonProvider,
  NodeProvider,
  RustProvider,
  GitProvider,
  PlatformIOProvider,
  EspIdfProvider,
  VivadoProvider,
  YosysProvider,
  OpenOCDProvider,
  CMakeProvider,
  NinjaProvider,
  GccProvider,
  ClangProvider,
} from '../toolchains';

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

// ─── App Setup ────────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '3001', 10);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Build the real toolchain registry once at startup and detect on-demand
const toolchainRegistry = new ToolchainRegistry();
for (const Provider of [
  PythonProvider, NodeProvider, RustProvider, GitProvider,
  PlatformIOProvider, EspIdfProvider, VivadoProvider, YosysProvider,
  OpenOCDProvider, CMakeProvider, NinjaProvider, GccProvider, ClangProvider,
]) {
  toolchainRegistry.registerProvider(new (Provider as any)());
}
const toolchainDetector = new ToolchainDetector(toolchainRegistry);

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

// Toolchains info — real detection via ToolchainDetector
app.get('/api/toolchains', async (_req, res) => {
  try {
    const results = await toolchainDetector.detectAll();
    const data = Array.from(results.values()).map(tc => ({
      id: tc.id,
      displayName: tc.displayName,
      status: tc.status,
      version: tc.version,
      executablePath: tc.executablePath,
      category: tc.category,
      error: tc.error,
    }));
    res.json({ ok: true, data });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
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
