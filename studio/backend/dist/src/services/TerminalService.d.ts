/**
 * TerminalService — manages PTY terminal sessions
 */
import { EventEmitter } from 'events';
interface TerminalSession {
    id: string;
    name: string;
    cwd: string;
    pid?: number;
    pty?: any;
}
export declare class TerminalService extends EventEmitter {
    private sessions;
    private pty;
    constructor();
    private loadPty;
    createSession(name?: string, cwd?: string): Promise<TerminalSession>;
    writeToSession(sessionId: string, data: string): void;
    resizeSession(sessionId: string, cols: number, rows: number): void;
    killSession(sessionId: string): void;
    getSessions(): TerminalSession[];
}
export {};
//# sourceMappingURL=TerminalService.d.ts.map