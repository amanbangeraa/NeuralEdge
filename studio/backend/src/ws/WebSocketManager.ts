/**
 * WebSocketManager — broadcasts real-time events to all connected clients
 */

import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { WSMessage, WSEventType } from '../types';
import { DeviceService } from '../services/DeviceService';
import { BuildService } from '../services/BuildService';
import { ModelService } from '../services/ModelService';
import { TerminalService } from '../services/TerminalService';

export class WebSocketManager {
  private wss: WebSocketServer;
  private clients: Set<WebSocket> = new Set();

  constructor(
    server: Server,
    private deviceService: DeviceService,
    private buildService: BuildService,
    private modelService: ModelService,
    private terminalService: TerminalService
  ) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws) => this.handleConnection(ws));
    this.bindServiceEvents();
  }

  // ─── Connection ───────────────────────────────────────────────────────────

  private handleConnection(ws: WebSocket): void {
    this.clients.add(ws);

    ws.on('message', (raw) => this.handleMessage(ws, raw.toString()));
    ws.on('close', () => this.clients.delete(ws));
    ws.on('error', () => this.clients.delete(ws));

    // Send current state on connect
    this.sendTo(ws, 'device:status', this.deviceService.getConnectedDevices());
    this.sendTo(ws, 'build:progress', this.buildService.getState());
  }

  private handleMessage(ws: WebSocket, raw: string): void {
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
    } catch {
      // ignore malformed messages
    }
  }

  // ─── Service Event Bindings ───────────────────────────────────────────────

  private bindServiceEvents(): void {
    // Device events
    this.deviceService.on('device:connected', (data) => this.broadcast('device:connected', data));
    this.deviceService.on('device:disconnected', (data) => this.broadcast('device:disconnected', data));
    this.deviceService.on('device:status', (data) => this.broadcast('device:status', data));
    this.deviceService.on('serial:data', (data) => this.broadcast('serial:data', data));
    this.deviceService.on('serial:error', (data) => this.broadcast('serial:error', data));
    this.deviceService.on('profiler:metrics', (data) => this.broadcast('profiler:metrics', data));

    // Build events
    this.buildService.on('build:started',  (data) => this.broadcast('build:progress', data));
    this.buildService.on('build:step',     (data) => this.broadcast('build:step',     data));
    this.buildService.on('build:log',      (data) => this.broadcast('build:log',      data));
    this.buildService.on('build:complete', (data) => this.broadcast('build:complete', data));
    this.buildService.on('build:error',    (data) => this.broadcast('build:error',    data));
    this.buildService.on('build:aborted',  (data) => this.broadcast('build:error',    data));
    this.buildService.on('deploy:started', (data) => this.broadcast('deploy:progress', data));
    this.buildService.on('deploy:complete',(data) => this.broadcast('deploy:complete', data));
    this.buildService.on('deploy:error',   (data) => this.broadcast('deploy:error',   data));

    // Model events
    this.modelService.on('model:compile:progress', (data) => this.broadcast('model:compile:progress', data));
    this.modelService.on('model:compile:complete', (data) => this.broadcast('model:compile:complete', data));
    this.modelService.on('model:compile:error', (data) => this.broadcast('model:compile:error', data));

    // Terminal events
    this.terminalService.on('terminal:data', (data) => this.broadcast('terminal:data', data));
    this.terminalService.on('terminal:exit', (data) => this.broadcast('terminal:data', data));
  }

  // ─── Broadcast ────────────────────────────────────────────────────────────

  broadcast<T>(type: WSEventType, payload: T): void {
    const msg: WSMessage<T> = {
      type,
      payload,
      timestamp: new Date().toISOString(),
    };
    const json = JSON.stringify(msg);

    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(json);
      }
    }
  }

  private sendTo<T>(ws: WebSocket, type: WSEventType, payload: T): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload, timestamp: new Date().toISOString() }));
    }
  }

  notify(message: string, level: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
    this.broadcast('notification', { message, level, timestamp: new Date().toISOString() });
  }
}
