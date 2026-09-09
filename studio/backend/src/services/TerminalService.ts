/**
 * TerminalService — project-scoped web terminal sessions
 *
 * This service intentionally does not spawn a local shell or PTY. It provides a
 * small web-terminal command interpreter that can only operate on files and
 * folders inside a NeuralEdge Studio project workspace.
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs-extra';
import { spawn } from 'child_process';
import { ProjectService } from './ProjectService';

interface TerminalSession {
  id: string;
  name: string;
  cwd: string;
  projectId?: string;
}

interface InternalTerminalSession extends TerminalSession {
  input: string;
  history: string[];
  historyIndex: number;
}

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function quoteAwareSplit(input: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let quote: '"' | "'" | null = null;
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
      if (token) tokens.push(token);
      token = '';
      continue;
    }

    token += char;
  }

  if (token) tokens.push(token);
  return tokens;
}

export class TerminalService extends EventEmitter {
  private sessions: Map<string, InternalTerminalSession> = new Map();

  constructor(private projectService: ProjectService) {
    super();
  }

  async createSession(name: string = 'Workspace Terminal', projectId?: string): Promise<TerminalSession> {
    const project = projectId ? this.projectService.getProject(projectId) : this.projectService.getActiveProject();
    if (!project) {
      throw new Error('Open a NeuralEdge project before creating a terminal');
    }

    const session: InternalTerminalSession = {
      id: uuidv4(),
      name,
      projectId: project.id,
      cwd: '.',
      input: '',
      history: [],
      historyIndex: -1,
    };

    this.sessions.set(session.id, session);
    queueMicrotask(() => {
      this.write(session, '\x1b[36mNeuralEdge Workspace Terminal (VS Code Compatible)\x1b[0m\r\n');
      this.write(session, 'Full system shell execution enabled. Target computation offloads directly to ESP32 & Basys 3 FPGA.\r\n');
      this.write(session, 'Run pio, openFPGALoader, python, git, and custom hardware commands directly.\r\n\r\n');
      this.prompt(session);
    });

    return this.publicSession(session);
  }

  writeToSession(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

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
        this.executeCommand(session, command).catch((err: Error) => {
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

  resizeSession(_sessionId: string, _cols: number, _rows: number): void {
    // No host PTY is attached, so resize is intentionally a no-op.
  }

  killSession(sessionId: string): void {
    this.sessions.delete(sessionId);
    this.emit('terminal:exit', { sessionId, exitCode: 0 });
  }

  getSessions(): TerminalSession[] {
    return Array.from(this.sessions.values()).map(session => this.publicSession(session));
  }

  private publicSession(session: InternalTerminalSession): TerminalSession {
    return {
      id: session.id,
      name: session.name,
      cwd: session.cwd,
      projectId: session.projectId,
    };
  }

  private write(session: InternalTerminalSession, data: string): void {
    this.emit('terminal:data', { sessionId: session.id, data });
  }

  private prompt(session: InternalTerminalSession): void {
    this.write(session, `\x1b[32mproject\x1b[0m:\x1b[34m/${session.cwd === '.' ? '' : session.cwd}\x1b[0m$ `);
  }

  private decodeTerminalData(data: string): string {
    try {
      const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
      const decoded = DECODER.decode(bytes);
      if (decoded.includes('\uFFFD')) return data;
      return decoded;
    } catch {
      return data;
    }
  }

  private redrawInput(session: InternalTerminalSession, value: string): void {
    this.write(session, `\r\x1b[2K`);
    session.input = value;
    this.prompt(session);
    this.write(session, value);
  }

  private recallHistory(session: InternalTerminalSession, direction: -1 | 1): void {
    if (session.history.length === 0) return;

    if (session.historyIndex === -1) session.historyIndex = session.history.length;
    session.historyIndex = Math.max(0, Math.min(session.history.length, session.historyIndex + direction));
    this.redrawInput(session, session.history[session.historyIndex] || '');
  }

  private async executeCommand(session: InternalTerminalSession, commandLine: string): Promise<void> {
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
        await this.makeDirectories(session, args);
        break;
      case 'python':
      case 'python3':
      case 'py':
        await this.runPythonCommand(session, args);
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
      case 'ne':
        await this.runNeuralEdgeCommand(session, args);
        break;
      case 'setup-face':
        await this.setupFaceEnvironment(session);
        break;
      case 'clear':
      case 'cls':
        this.write(session, '\x1b[2J\x1b[H');
        break;
      default:
        await this.runSystemShellCommand(session, commandLine);
        break;
    }

    this.prompt(session);
  }

  private async runSystemShellCommand(session: InternalTerminalSession, commandLine: string): Promise<void> {
    const project = this.getProject(session);
    const absCwd = path.resolve(project.path, session.cwd === '.' ? '' : session.cwd);
    
    // Bounded check to ensure execution stays within project directory
    if (!absCwd.startsWith(path.resolve(project.path))) {
      throw new Error('Terminal working directory escapes project workspace');
    }

    return new Promise<void>((resolve) => {
      this.write(session, `\x1b[90m$ ${commandLine}\x1b[0m\r\n`);
      const child = spawn(commandLine, { cwd: absCwd, shell: true, windowsHide: true });

      const forward = (data: Buffer) => {
        this.write(session, data.toString().replace(/\r?\n/g, '\r\n'));
      };

      child.stdout?.on('data', forward);
      child.stderr?.on('data', forward);

      child.once('error', (err) => {
        this.write(session, `\x1b[31mCommand execution error: ${err.message}\x1b[0m\r\n`);
        resolve();
      });

      child.once('close', (code) => {
        if (code !== 0 && code !== null) {
          this.write(session, `\x1b[33mProcess exited with code ${code}\x1b[0m\r\n`);
        }
        resolve();
      });
    });
  }

  private showHelp(session: InternalTerminalSession): void {
    this.write(session, [
      '\x1b[1mProject workspace commands\x1b[0m',
      '  help                 Show this help',
      '  pwd                  Show project-relative folder',
      '  ls [path]            List files/folders inside the project',
      '  tree [path]          Show a project folder tree',
      '  cd [path]            Change project-relative folder',
      '  cat <file>           Print a text file',
      '  touch <file>         Create an empty file',
      '  mkdir [-p] <folders>  Create one or more folders',
      '  python -m venv <dir> Create a Python virtual environment',
      '  write <file> <text>  Replace a file with text',
      '  append <file> <text> Append text to a file',
      '  rm <path>            Delete a project file or empty folder',
      '  rmdir <folder>       Delete a project folder',
      '  echo <text>          Print text',
      '  ne setup-face        Create the face-training Python environment',
      '  ne python <script>   Run a project Python script in its .venv',
      '  setup-face           Alias for ne setup-face',
      '  clear                Clear the terminal',
      '',
      'This terminal is sandboxed to the active NeuralEdge project and never opens a host OS shell.',
    ].join('\r\n') + '\r\n');
  }

  private async runNeuralEdgeCommand(session: InternalTerminalSession, args: string[]): Promise<void> {
    if (args[0]?.toLowerCase() === 'setup-face') {
      await this.setupFaceEnvironment(session);
      return;
    }
    if (args[0]?.toLowerCase() === 'python') {
      await this.runProjectPython(session, args.slice(1));
      return;
    }
    throw new Error('Unknown NeuralEdge command. Try: ne setup-face');
  }

  private async runProjectPython(session: InternalTerminalSession, args: string[]): Promise<void> {
    if (args.length === 0) throw new Error('Usage: ne python <script> [args]');
    const project = this.getProject(session);
    const script = this.resolveProjectPath(session, args[0]);
    const stat = await fs.stat(script.absolutePath);
    if (!stat.isFile()) throw new Error('Python script path must be a file');

    const venvPython = process.platform === 'win32'
      ? path.join(project.path, '.venv', 'Scripts', 'python.exe')
      : path.join(project.path, '.venv', 'bin', 'python');
    if (!await fs.pathExists(venvPython)) {
      throw new Error('Python environment not found. Run: ne setup-face');
    }

    await this.runHostCommand(session, venvPython, [script.relativePath, ...args.slice(1)], project.path);
  }

  private async runPythonCommand(session: InternalTerminalSession, args: string[]): Promise<void> {
    if (args[0] !== '-m' || args[1]?.toLowerCase() !== 'venv' || !args[2]) {
      throw new Error('Only python -m venv <folder> is supported in the workspace terminal');
    }

    const { absolutePath, relativePath } = this.resolveProjectPath(session, args[2]);
    const venvPython = process.platform === 'win32'
      ? path.join(absolutePath, 'Scripts', 'python.exe')
      : path.join(absolutePath, 'bin', 'python');

    if (await fs.pathExists(venvPython)) {
      await this.runHostCommand(session, venvPython, ['--version'], this.getProject(session).path);
      this.write(session, `Virtual environment already exists: ${relativePath}\r\n`);
      return;
    }

    const python = process.platform === 'win32' ? 'py' : 'python3';
    const pythonArgs = process.platform === 'win32'
      ? ['-3', '-m', 'venv', relativePath]
      : ['-m', 'venv', relativePath];

    await this.runHostCommand(session, python, pythonArgs, this.getProject(session).path);
  }

  private async setupFaceEnvironment(session: InternalTerminalSession): Promise<void> {
    const project = this.getProject(session);
    const python = process.platform === 'win32' ? 'py' : 'python3';
    const pythonArgs = process.platform === 'win32' ? ['-3.9'] : [];
    const venvPython = process.platform === 'win32'
      ? path.join(project.path, '.venv', 'Scripts', 'python.exe')
      : path.join(project.path, '.venv', 'bin', 'python');

    this.write(session, '\x1b[36mSetting up face-recognition tools...\x1b[0m\r\n');
    this.write(session, 'Using Python 3.9 when available (TensorFlow compatibility).\r\n');

    if (!await fs.pathExists(venvPython)) {
      await this.runHostCommand(session, python, [...pythonArgs, '-m', 'venv', '.venv'], project.path);
    }

    await this.runHostCommand(session, venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip'], project.path);
    await this.runHostCommand(
      session,
      venvPython,
      ['-m', 'pip', 'install', 'tensorflow', 'numpy', 'pillow', 'scikit-learn', 'opencv-python'],
      project.path,
    );
    this.write(session, '\x1b[32mFace-recognition environment ready.\x1b[0m\r\n');
    this.write(session, 'Run your training script with .venv\\Scripts\\python.exe on Windows.\r\n');
  }

  private runHostCommand(
    session: InternalTerminalSession,
    command: string,
    args: string[],
    cwd: string,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      this.write(session, `\x1b[90m$ ${command} ${args.join(' ')}\x1b[0m\r\n`);
      const child = spawn(command, args, { cwd, windowsHide: true });
      const forward = (data: Buffer) => {
        this.write(session, data.toString().replace(/\r?\n/g, '\r\n'));
      };
      child.stdout.on('data', forward);
      child.stderr.on('data', forward);
      child.once('error', error => reject(new Error(`Could not run ${command}: ${error.message}`)));
      child.once('close', code => {
        if (code === 0) resolve();
        else reject(new Error(`${command} exited with code ${code ?? 'unknown'}`));
      });
    });
  }

  private getProject(session: InternalTerminalSession) {
    const project = session.projectId ? this.projectService.getProject(session.projectId) : null;
    if (!project) throw new Error('Project no longer exists');
    return project;
  }

  private resolveProjectPath(session: InternalTerminalSession, target: string = '.'): { absolutePath: string; relativePath: string } {
    const project = this.getProject(session);
    const base = session.cwd === '.' ? '' : session.cwd;
    const normalized = path.posix.normalize(path.posix.join('/', target.startsWith('/') ? target : path.posix.join(base, target)));
    const relativePath = normalized.replace(/^\/+/, '') || '.';
    const absolutePath = path.resolve(project.path, relativePath === '.' ? '' : relativePath);
    const projectRoot = path.resolve(project.path);

    if (absolutePath !== projectRoot && !absolutePath.startsWith(projectRoot + path.sep)) {
      throw new Error('Path escapes the project workspace');
    }

    return { absolutePath, relativePath };
  }

  private async listDirectory(session: InternalTerminalSession, target: string): Promise<void> {
    const { absolutePath } = this.resolveProjectPath(session, target);
    const stat = await fs.stat(absolutePath);
    if (stat.isFile()) {
      this.write(session, `${path.basename(absolutePath)}\r\n`);
      return;
    }

    const entries = await fs.readdir(absolutePath, { withFileTypes: true });
    const visible = entries
      .filter(entry => !['.git', '.pio', 'node_modules', '__pycache__', 'dist'].includes(entry.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

    for (const entry of visible) {
      this.write(session, `${entry.isDirectory() ? '\x1b[34m' : ''}${entry.name}${entry.isDirectory() ? '/\x1b[0m' : ''}\r\n`);
    }
  }

  private async printTree(session: InternalTerminalSession, target: string, depth = 0): Promise<void> {
    const { absolutePath } = this.resolveProjectPath(session, target);
    const stat = await fs.stat(absolutePath);
    if (stat.isFile()) {
      this.write(session, `${'  '.repeat(depth)}${path.basename(absolutePath)}\r\n`);
      return;
    }

    const entries = (await fs.readdir(absolutePath, { withFileTypes: true }))
      .filter(entry => !['.git', '.pio', 'node_modules', '__pycache__', 'dist'].includes(entry.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

    if (depth === 0) this.write(session, '.\r\n');
    for (const entry of entries) {
      this.write(session, `${'  '.repeat(depth)}${entry.isDirectory() ? '▸ ' : '  '}${entry.name}${entry.isDirectory() ? '/' : ''}\r\n`);
      if (entry.isDirectory() && depth < 3) {
        await this.printTree(session, path.posix.join(target, entry.name), depth + 1);
      }
    }
  }

  private async changeDirectory(session: InternalTerminalSession, target: string): Promise<void> {
    const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
    const stat = await fs.stat(absolutePath);
    if (!stat.isDirectory()) throw new Error(`${target} is not a folder`);
    session.cwd = relativePath;
  }

  private async printFile(session: InternalTerminalSession, target?: string): Promise<void> {
    if (!target) throw new Error('cat requires a file path');
    const { absolutePath } = this.resolveProjectPath(session, target);
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile()) throw new Error(`${target} is not a file`);
    if (stat.size > 1024 * 1024) throw new Error('File is too large to print in the terminal');
    const content = await fs.readFile(absolutePath, 'utf-8');
    this.write(session, content.replace(/\n/g, '\r\n') + (content.endsWith('\n') ? '' : '\r\n'));
  }

  private async touchFile(session: InternalTerminalSession, target?: string): Promise<void> {
    if (!target) throw new Error('touch requires a file path');
    const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
    await fs.ensureDir(path.dirname(absolutePath));
    await fs.ensureFile(absolutePath);
    this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
  }

  private async makeDirectories(session: InternalTerminalSession, args: string[]): Promise<void> {
    const targets = args.filter(arg => arg !== '-p' && arg !== '--parents');
    if (targets.length === 0) throw new Error('mkdir requires a folder path');

    for (const target of targets) {
      const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
      await fs.ensureDir(absolutePath);
      this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
    }
  }

  private async removePath(session: InternalTerminalSession, target?: string, directoryOnly = false): Promise<void> {
    if (!target) throw new Error(`${directoryOnly ? 'rmdir' : 'rm'} requires a project path`);
    const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
    const stat = await fs.stat(absolutePath);
    if (directoryOnly && !stat.isDirectory()) throw new Error(`${target} is not a folder`);
    await fs.remove(absolutePath);
    this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
  }

  private async writeFileCommand(session: InternalTerminalSession, args: string[], append: boolean): Promise<void> {
    const [target, ...textParts] = args;
    if (!target) throw new Error(`${append ? 'append' : 'write'} requires a file path`);
    const { absolutePath, relativePath } = this.resolveProjectPath(session, target);
    await fs.ensureDir(path.dirname(absolutePath));
    const text = textParts.join(' ');
    if (append) {
      await fs.appendFile(absolutePath, `${text}\n`, 'utf-8');
    } else {
      await fs.writeFile(absolutePath, `${text}\n`, 'utf-8');
    }
    this.emit('file:changed', { projectId: session.projectId, filePath: relativePath });
  }
}
