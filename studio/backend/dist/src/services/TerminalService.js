"use strict";
/**
 * TerminalService — manages PTY terminal sessions
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.TerminalService = void 0;
const events_1 = require("events");
const uuid_1 = require("uuid");
const os = __importStar(require("os"));
class TerminalService extends events_1.EventEmitter {
    sessions = new Map();
    pty = null;
    constructor() {
        super();
        this.loadPty();
    }
    async loadPty() {
        try {
            this.pty = await Promise.resolve().then(() => __importStar(require('node-pty')));
        }
        catch {
            console.warn('[TerminalService] node-pty not available — terminal will use fallback');
        }
    }
    async createSession(name = 'Terminal', cwd = os.homedir()) {
        if (!this.pty) {
            // Fallback session without PTY
            const session = { id: (0, uuid_1.v4)(), name, cwd };
            this.sessions.set(session.id, session);
            return session;
        }
        const shell = os.platform() === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');
        const ptyProcess = this.pty.spawn(shell, [], {
            name: 'xterm-256color',
            cols: 120,
            rows: 35,
            cwd,
            env: { ...process.env },
        });
        const session = {
            id: (0, uuid_1.v4)(),
            name,
            cwd,
            pid: ptyProcess.pid,
            pty: ptyProcess,
        };
        ptyProcess.onData((data) => {
            this.emit('terminal:data', { sessionId: session.id, data });
        });
        ptyProcess.onExit(({ exitCode }) => {
            this.emit('terminal:exit', { sessionId: session.id, exitCode });
            this.sessions.delete(session.id);
        });
        this.sessions.set(session.id, session);
        return session;
    }
    writeToSession(sessionId, data) {
        const session = this.sessions.get(sessionId);
        if (session?.pty) {
            session.pty.write(data);
        }
    }
    resizeSession(sessionId, cols, rows) {
        const session = this.sessions.get(sessionId);
        if (session?.pty) {
            session.pty.resize(cols, rows);
        }
    }
    killSession(sessionId) {
        const session = this.sessions.get(sessionId);
        if (session?.pty) {
            session.pty.kill();
        }
        this.sessions.delete(sessionId);
    }
    getSessions() {
        return Array.from(this.sessions.values()).map(({ pty: _pty, ...rest }) => rest);
    }
}
exports.TerminalService = TerminalService;
//# sourceMappingURL=TerminalService.js.map