"use strict";
/**
 * TerminalService — project-scoped web terminal sessions
 *
 * This service intentionally does not spawn a local shell or PTY. It provides a
 * small web-terminal command interpreter that can only operate on files and
 * folders inside a NeuralEdge Studio project workspace.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TerminalService = void 0;
const events_1 = require("events");
const uuid_1 = require("uuid");
const path_1 = __importDefault(require("path"));
const fs_extra_1 = __importDefault(require("fs-extra"));
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();
function quoteAwareSplit(input) {
    const tokens = [];
    let token = '';
    let quote = null;
    let escaped = false;
    for (const char of input) {
        if (escaped) {
            token += char;
            escaped = false;
            continue;
        }
        if (char === '\\') {
            escaped = true;
            continue;
        }
        if ((char === '"' || char === "'") && (!quote || quote === char)) {
            quote = quote ? null : char;
            continue;
        }
        if (/\s/.test(char) && !quote) {
            if (token)
                tokens.push(token);
            token = '';
            continue;
        }
        token += char;
    }
    if (token)
        tokens.push(token);
    return tokens;
}
class TerminalService extends events_1.EventEmitter {
    projectService;
    sessions = new Map();
    constructor(projectService) {
        super();
        this.projectService = projectService;
    }
    async createSession(name = 'Workspace Terminal', projectId) {
        const project = projectId ? this.projectService.getProject(projectId) : this.projectService.getActiveProject();
        if (!project) {
            throw new Error('Open a NeuralEdge project before creating a terminal');
        }
        const session = {
            id: (0, uuid_1.v4)(),
            name,
            projectId: project.id,
            cwd: '.',
            input: '',
            history: [],
            historyIndex: -1,
        };
        this.sessions.set(session.id, session);
        queueMicrotask(() => {
            this.write(session, '\x1b[36mNeuralEdge Workspace Terminal\x1b[0m\r\n');
            this.write(session, 'Project-scoped terminal: no host shell, no local machine access.\r\n');
            this.write(session, 'Type \x1b[33mhelp\x1b[0m to list project file commands.\r\n\r\n');
            this.prompt(session);
        });
        return this.publicSession(session);
    }
    writeToSession(sessionId, data) {
        const session = this.sessions.get(sessionId);
        if (!session)
            return;
        const text = this.decodeTerminalData(data);
        for (let i = 0; i < text.length; i += 1) {
            const char = text[i];
            const next = text[i + 1];
            const third = text[i + 2];
            if (char === '\u001b' && next === '[') {
                if (third === 'A') {
                    this.recallHistory(session, -1);
                    i += 2;
                    continue;
                }
                if (third === 'B') {
                    this.recallHistory(session, 1);
                    i += 2;
                    continue;
                }
            }
            if (char === '\r' || char === '\n') {
                this.write(session, '\r\n');
                const command = session.input.trim();
                if (command) {
                    session.history.push(command);
                    session.historyIndex = session.history.length;
                }
                session.input = '';
                this.executeCommand(session, command).catch((err) => {
                    this.write(session, `\x1b[31m${err.message}\x1b[0m\r\n`);
                    this.prompt(session);
                });
                continue;
            }
            if (char === '\u0003') {
                session.input = '';
                this.write(session, '^C\r\n');
                this.prompt(session);
                continue;
            }
            if (char === '\u007f' || char === '\b') {
                if (session.input.length > 0) {
                    session.input = session.input.slice(0, -1);
                    this.write(session, '\b \b');
                }
                continue;
            }
            if (char >= ' ' && char !== '\u007f') {
                session.input += char;
                this.write(session, char);
            }
        }
    }
    resizeSession(_sessionId, _cols, _rows) {
        // No host PTY is attached, so resize is intentionally a no-op.
    }
    killSession(sessionId) {
        this.sessions.delete(sessionId);
        this.emit('terminal:exit', { sessionId, exitCode: 0 });
    }
    getSessions() {
        return Array.from(this.sessions.values()).map(session => this.publicSession(session));
    }
    publicSession(session) {
        return {
            id: session.id,
            name: session.name,
            cwd: session.cwd,
            projectId: session.projectId,
        };
    }
    write(session, data) {
        this.emit('terminal:data', { sessionId: session.id, data });
    }
    prompt(session) {
        this.write(session, `\x1b[32mproject\x1b[0m:\x1b[34m/${session.cwd === '.' ? '' : session.cwd}\x1b[0m$ `);
    }
    decodeTerminalData(data) {
        try {
            const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
            const decoded = DECODER.decode(bytes);
            if (decoded.includes('\uFFFD'))
                return data;
            return decoded;
        }
        catch {
            return data;
        }
    }
    redrawInput(session, value) {
        this.write(session, `\r\x1b[2K`);
        session.input = value;
        this.prompt(session);
        this.write(session, value);
    }
    recallHistory(session, direction) {
        if (session.history.length === 0)
            return;
        if (session.historyIndex === -1)
            session.historyIndex = session.history.length;
        session.historyIndex = Math.max(0, Math.min(session.history.length, session.historyIndex + direction));
        this.redrawInput(session, session.history[session.historyIndex] || '');
    }
    async executeCommand(session, commandLine) {
        if (!commandLine) {
            this.prompt(session);
            return;
        }
        const [command, ...args] = quoteAwareSplit(commandLine);
        const cmd = command.toLowerCase();
        switch (cmd) {
            case 'help':
                this.showHelp(session);
                break;
            case 'pwd':
                this.write(session, `/${session.cwd === '.' ? '' : session.cwd}\r\n`);
                break;
            case 'ls':
            case 'dir':
                await this.listDirectory(session, args[0] || session.cwd);
                break;
            case 'tree':
                await this.printTree(session, args[0] || session.cwd);
                break;
            case 'cd':
                await this.changeDirectory(session, args[0] || '.');
                break;
            case 'cat':
            case 'type':
                await this.printFile(session, args[0]);
                break;
            case 'touch':
                await this.touchFile(session, args[0]);
                break;
            case 'mkdir':
                await this.makeDirectory(session, args[0]);
                break;
            case 'rm':
            case 'del':
                await this.removePath(session, args[0], false);
                break;
            case 'rmdir':
                await this.removePath(session, args[0], true);
                break;
            case 'write':
                await this.writeFileCommand(session, args, false);
                break;
            case 'append':
                await this.writeFileCommand(session, args, true);
                break;
            case 'echo':
                this.write(session, `${args.join(' ')}\r\n`);
                break;
            case 'clear':
            case 'cls':
                this.write(session, '\x1b[2J\x1b[H');
                break;
            default:
                this.write(session, `\x1b[31mUnknown command:\x1b[0m ${command}. Type help.\r\n`);
                break;
        }
        this.prompt(session);
    }
    showHelp(session) {
        this.write(session, [
            '\x1b[1mProject workspace commands\x1b[0m',
            '  help                 Show this help',
            '  pwd                  Show project-relative folder',
            '  ls [path]            List files/folders inside the project',
            '  tree [path]          Show a project folder tree',
            '  cd [path]            Change project-relative folder',
            '  cat <file>           Print a text file',
            '  touch <file>         Create an empty file',
            '  mkdir <folder>       Create a folder',
            '  write <file> <text>  Replace a file with text',
            '  append <file> <text> Append text to a file',
            '  rm <path>            Delete a project file or empty folder',
            '  rmdir <folder>       Delete a project folder',
            '  echo <text>          Print text',
            '  clear                Clear the terminal',
            '',
            'This terminal is sandboxed to the active NeuralEdge project and never opens a host OS shell.',
        ].join('\r\n') + '\r\n');
    }
    getProject(session) {
        const project = session.projectId ? this.projectService.getProject(session.projectId) : null;
        if (!project)
            throw new Error('Project no longer exists');
        return project;
    }
    resolveProjectPath(session, target = '.') {
        const project = this.getProject(session);
        const base = session.cwd === '.' ? '' : session.cwd;
        const normalized = path_1.default.posix.normalize(path_1.default.posix.join('/', target.startsWith('/') ? target : path_1.default.posix.join(base, target)));
        const relativePath = normalized.replace(/^\/+/, '') || '.';
        const absolutePath = path_1.default.resolve(project.path, relativePath === '.' ? '' : relativePath);
        const projectRoot = path_1.default.resolve(project.path);
        if (absolutePath !== projectRoot && !absolutePath.startsWith(projectRoot + path_1.default.sep)) {
            throw new Error('Path escapes the project workspace');
        }
        return { absolutePath, relativePath };
    }
    async listDirectory(session, target) {
        const { absolutePath } = this.resolveProjectPath(session, target);
        const stat = await fs_extra_1.default.stat(absolutePath);
        if (stat.isFile()) {
            this.write(session, `${path_1.default.basename(absolutePath)}\r\n`);
            return;
        }
        const entries = await fs_extra_1.default.readdir(absolutePath, { withFileTypes: true });
        const visible = entries
            .filter(entry => !['.git', '.pio', 'node_modules', '__pycache__', 'dist'].includes(entry.name))
            .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
        for (const entry of visible) {
            this.write(session, `${entry.isDirectory() ? '\x1b[34m' : ''}${entry.name}${entry.isDirectory() ? '/\x1b[0m' : ''}\r\n`);
        }
    }
    async printTree(session, target, depth = 0) {
        const { absolutePath } = this.resolveProjectPath(session, target);
        const stat = await fs_extra_1.default.stat(absolutePath);
        if (stat.isFile()) {
            this.write(session, `${'  '.repeat(depth)}${path_1.default.basename(absolutePath)}\r\n`);
            return;
        }
        const entries = (await fs_extra_1.default.readdir(absolutePath, { withFileTypes: true }))
            .filter(entry => !['.git', '.pio', 'node_modules', '__pycache__', 'dist'].includes(entry.name))
            .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
        if (depth === 0)
            this.write(session, '.\r\n');
        for (const entry of entries) {
            this.write(session, `${'  '.repeat(depth)}${entry.isDirectory() ? '▸ ' : '  '}${entry.name}${entry.isDirectory() ? '/' : ''}\r\n`);
            if (entry.isDirectory() && depth < 3) {
                await this.printTree(session, path_1.default.posix.join(target, entry.name), depth + 1);
            }
        }
    }
    async changeDirectory(session, target) {
        const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
        const stat = await fs_extra_1.default.stat(absolutePath);
        if (!stat.isDirectory())
            throw new Error(`${target} is not a folder`);
        session.cwd = relativePath;
    }
    async printFile(session, target) {
        if (!target)
            throw new Error('cat requires a file path');
        const { absolutePath } = this.resolveProjectPath(session, target);
        const stat = await fs_extra_1.default.stat(absolutePath);
        if (!stat.isFile())
            throw new Error(`${target} is not a file`);
        if (stat.size > 1024 * 1024)
            throw new Error('File is too large to print in the terminal');
        const content = await fs_extra_1.default.readFile(absolutePath, 'utf-8');
        this.write(session, content.replace(/\n/g, '\r\n') + (content.endsWith('\n') ? '' : '\r\n'));
    }
    async touchFile(session, target) {
        if (!target)
            throw new Error('touch requires a file path');
        const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
        await fs_extra_1.default.ensureDir(path_1.default.dirname(absolutePath));
        await fs_extra_1.default.ensureFile(absolutePath);
        this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
    }
    async makeDirectory(session, target) {
        if (!target)
            throw new Error('mkdir requires a folder path');
        const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
        await fs_extra_1.default.ensureDir(absolutePath);
        this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
    }
    async removePath(session, target, directoryOnly = false) {
        if (!target)
            throw new Error(`${directoryOnly ? 'rmdir' : 'rm'} requires a project path`);
        const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
        const stat = await fs_extra_1.default.stat(absolutePath);
        if (directoryOnly && !stat.isDirectory())
            throw new Error(`${target} is not a folder`);
        await fs_extra_1.default.remove(absolutePath);
        this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
    }
    async writeFileCommand(session, args, append) {
        const [target, ...textParts] = args;
        if (!target)
            throw new Error(`${append ? 'append' : 'write'} requires a file path`);
        const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
        await fs_extra_1.default.ensureDir(path_1.default.dirname(absolutePath));
        const text = textParts.join(' ');
        if (append) {
            await fs_extra_1.default.appendFile(absolutePath, `${text}\n`, 'utf-8');
        }
        else {
            await fs_extra_1.default.writeFile(absolutePath, `${text}\n`, 'utf-8');
        }
        this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
    }
}
exports.TerminalService = TerminalService;
//# sourceMappingURL=TerminalService.js.map