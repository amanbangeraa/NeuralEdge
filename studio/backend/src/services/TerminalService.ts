/**
 * TerminalService — manages PTY terminal sessions
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import * as os from 'os';

interface TerminalSession {
  id: string;
  name: string;
  cwd: string;
  pid?: number;
  pty?: any; // node-pty IPty
}

export class TerminalService extends EventEmitter {
  private sessions: Map<string, TerminalSession> = new Map();
  private pty: typeof import('node-pty') | null = null;

  constructor() {
    super();
    this.loadPty();
  }

  private async loadPty(): Promise<void> {
    try {
      this.pty = await import('node-pty');
    } catch {
      console.warn('[TerminalService] node-pty not available — terminal will use fallback');
    }
  }

  async createSession(name: string = 'Terminal', cwd: string = os.homedir()): Promise<TerminalSession> {
    if (!this.pty) {
      // Fallback session without PTY
      const session: TerminalSession = { id: uuidv4(), name, cwd };
      this.sessions.set(session.id, session);
      return session;
    }

    const shell = os.platform() === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');

    const ptyProcess = this.pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: 120,
      rows: 35,
      cwd,
      env: { ...process.env } as Record<string, string>,
    });

    const session: TerminalSession = {
      id: uuidv4(),
      name,
      cwd,
      pid: ptyProcess.pid,
      pty: ptyProcess,
    };

    ptyProcess.onData((data: string) => {
      this.emit('terminal:data', { sessionId: session.id, data });
    });

    ptyProcess.onExit(({ exitCode }: { exitCode: number }) => {
      this.emit('terminal:exit', { sessionId: session.id, exitCode });
      this.sessions.delete(session.id);
    });

    this.sessions.set(session.id, session);
    return session;
  }

  writeToSession(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (session?.pty) {
      session.pty.write(data);
    }
  }

  resizeSession(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId);
    if (session?.pty) {
      session.pty.resize(cols, rows);
    }
  }

  killSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session?.pty) {
      session.pty.kill();
    }
    this.sessions.delete(sessionId);
  }

  getSessions(): TerminalSession[] {
    return Array.from(this.sessions.values()).map(({ pty: _pty, ...rest }) => rest);
  }
}
