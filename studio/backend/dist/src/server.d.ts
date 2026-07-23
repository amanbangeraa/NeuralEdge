/**
 * NeuralEdge Studio — Backend Server Entry Point
 */
import { WebSocketManager } from './ws/WebSocketManager';
declare const app: import("express-serve-static-core").Express;
declare const server: import("http").Server<typeof import("http").IncomingMessage, typeof import("http").ServerResponse>;
declare const wsManager: WebSocketManager;
export { app, server, wsManager };
//# sourceMappingURL=server.d.ts.map