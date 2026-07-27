"use strict";
/**
 * WebSocketManager — broadcasts real-time events to all connected clients
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebSocketManager = void 0;
const ws_1 = require("ws");
class WebSocketManager {
    deviceService;
    buildService;
    modelService;
    terminalService;
    wss;
    clients = new Set();
    constructor(server, deviceService, buildService, modelService, terminalService) {
        this.deviceService = deviceService;
        this.buildService = buildService;
        this.modelService = modelService;
        this.terminalService = terminalService;
        this.wss = new ws_1.WebSocketServer({ server, path: '/ws' });
        this.wss.on('connection', (ws) => this.handleConnection(ws));
        this.bindServiceEvents();
    }
    // ─── Connection ───────────────────────────────────────────────────────────
    handleConnection(ws) {
        this.clients.add(ws);
        ws.on('message', (raw) => this.handleMessage(ws, raw.toString()));
        ws.on('close', () => this.clients.delete(ws));
        ws.on('error', () => this.clients.delete(ws));
        // Send current state on connect
        this.sendTo(ws, 'device:status', this.deviceService.getConnectedDevices());
        this.sendTo(ws, 'build:progress', this.buildService.getState());
    }
    handleMessage(ws, raw) {
        try {
            const msg = JSON.parse(raw);
            switch (msg.type) {
                case 'terminal:input':
                    this.terminalService.writeToSession(msg.sessionId, msg.data);
                    break;
                case 'terminal:resize':
                    this.terminalService.resizeSession(msg.sessionId, msg.cols, msg.rows);
                    break;
                case 'serial:send':
                    this.deviceService.sendSerial(msg.data).catch(err => {
                        this.sendTo(ws, 'serial:error', { error: err.message });
                    });
                    break;
                case 'ping':
                    ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
                    break;
            }
        }
        catch {
            // ignore malformed messages
        }
    }
    // ─── Service Event Bindings ───────────────────────────────────────────────
    bindServiceEvents() {
        // Device events
        this.deviceService.on('device:connected', (data) => this.broadcast('device:connected', data));
        this.deviceService.on('device:disconnected', (data) => this.broadcast('device:disconnected', data));
        this.deviceService.on('device:status', (data) => this.broadcast('device:status', data));
        this.deviceService.on('serial:data', (data) => this.broadcast('serial:data', data));
        this.deviceService.on('serial:error', (data) => this.broadcast('serial:error', data));
        this.deviceService.on('profiler:metrics', (data) => this.broadcast('profiler:metrics', data));
        // Build events
        this.buildService.on('build:started', (data) => this.broadcast('build:progress', data));
        this.buildService.on('build:step', (data) => this.broadcast('build:step', data));
        this.buildService.on('build:log', (data) => this.broadcast('build:log', data));
        this.buildService.on('build:complete', (data) => this.broadcast('build:complete', data));
        this.buildService.on('build:error', (data) => this.broadcast('build:error', data));
        this.buildService.on('build:aborted', (data) => this.broadcast('build:error', data));
        this.buildService.on('deploy:started', (data) => this.broadcast('deploy:progress', data));
        this.buildService.on('deploy:complete', (data) => this.broadcast('deploy:complete', data));
        this.buildService.on('deploy:error', (data) => this.broadcast('deploy:error', data));
        // Model events
        this.modelService.on('model:compile:progress', (data) => this.broadcast('model:compile:progress', data));
        this.modelService.on('model:compile:complete', (data) => this.broadcast('model:compile:complete', data));
        this.modelService.on('model:compile:error', (data) => this.broadcast('model:compile:error', data));
        // Terminal events
        this.terminalService.on('terminal:data', (data) => this.broadcast('terminal:data', data));
        this.terminalService.on('terminal:exit', (data) => this.broadcast('terminal:data', data));
    }
    // ─── Broadcast ────────────────────────────────────────────────────────────
    broadcast(type, payload) {
        const msg = {
            type,
            payload,
            timestamp: new Date().toISOString(),
        };
        const json = JSON.stringify(msg);
        for (const client of this.clients) {
            if (client.readyState === ws_1.WebSocket.OPEN) {
                client.send(json);
            }
        }
    }
    sendTo(ws, type, payload) {
        if (ws.readyState === ws_1.WebSocket.OPEN) {
            ws.send(JSON.stringify({ type, payload, timestamp: new Date().toISOString() }));
        }
    }
    notify(message, level = 'info') {
        this.broadcast('notification', { message, level, timestamp: new Date().toISOString() });
    }
}
exports.WebSocketManager = WebSocketManager;
//# sourceMappingURL=WebSocketManager.js.map