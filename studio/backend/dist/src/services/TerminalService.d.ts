/**
 * TerminalService — project-scoped web terminal sessions
 *
 * This service intentionally does not spawn a local shell or PTY. It provides a
 * small web-terminal command interpreter that can only operate on files and
 * folders inside a NeuralEdge Studio project workspace.
 */
import { EventEmitter } from 'events';
import { ProjectService } from './ProjectService';
interface TerminalSession {
    id: string;
    name: string;
    cwd: string;
    projectId?: string;
}
export declare class TerminalService extends EventEmitter {
    private projectService;
    private sessions;
    constructor(projectService: ProjectService);
    createSession(name?: string, projectId?: string): Promise<TerminalSession>;
    writeToSession(sessionId: string, data: string): void;
    resizeSession(_sessionId: string, _cols: number, _rows: number): void;
    killSession(sessionId: string): void;
    getSessions(): TerminalSession[];
    private publicSession;
    private write;
    private prompt;
    private decodeTerminalData;
    private redrawInput;
    private recallHistory;
    private executeCommand;
    private showHelp;
    private getProject;
    private resolveProjectPath;
    private listDirectory;
    private printTree;
    private changeDirectory;
    private printFile;
    private touchFile;
    private makeDirectory;
    private removePath;
    private writeFileCommand;
}
export {};
//# sourceMappingURL=TerminalService.d.ts.map