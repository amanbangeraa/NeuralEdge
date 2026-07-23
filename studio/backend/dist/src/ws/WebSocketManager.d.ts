/**
 * WebSocketManager — broadcasts real-time events to all connected clients
 */
import { Server } from 'http';
import { WSEventType } from '../types';
import { DeviceService } from '../services/DeviceService';
import { BuildService } from '../services/BuildService';
import { ModelService } from '../services/ModelService';
import { TerminalService } from '../services/TerminalService';
export declare class WebSocketManager {
    private deviceService;
    private buildService;
    private modelService;
    private terminalService;
    private wss;
    private clients;
    constructor(server: Server, deviceService: DeviceService, buildService: BuildService, modelService: ModelService, terminalService: TerminalService);
    private handleConnection;
    private handleMessage;
    private bindServiceEvents;
    broadcast<T>(type: WSEventType, payload: T): void;
    private sendTo;
    notify(message: string, level?: 'info' | 'success' | 'warning' | 'error'): void;
}
//# sourceMappingURL=WebSocketManager.d.ts.map