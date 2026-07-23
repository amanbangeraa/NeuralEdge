/**
 * ToolchainEnvironment Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { exec, execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Platform, ToolchainEnvironmentVars } from './ToolchainProvider';

export class ToolchainEnvironment {
  public static getPlatform(): Platform {
    const p = process.platform;
    if (p === 'win32' || p === 'darwin') return p;
    return 'linux';
  }

  public static isSupported(supported: Platform[]): boolean {
    return supported.includes(ToolchainEnvironment.getPlatform());
  }

  public static getHomeDir(): string {
    return os.homedir();
  }

  public static findInPath(executableName: string): string | null {
    const isWin = process.platform === 'win32';
    const names = isWin
      ? [executableName, `${executableName}.exe`, `${executableName}.cmd`, `${executableName}.bat`]
      : [executableName];

    const pathEnv = process.env.PATH || '';
    const pathDirs = pathEnv.split(path.delimiter);

    // Add standard paths if not present in PATH
    const extraDirs: string[] = [];
    if (!isWin) {
      extraDirs.push(
        '/usr/bin',
        '/usr/local/bin',
        '/opt/homebrew/bin',
        path.join(os.homedir(), '.local', 'bin'),
        path.join(os.homedir(), '.cargo', 'bin'),
        path.join(os.homedir(), '.platformio', 'penv', 'bin'),
        path.join(os.homedir(), '.espressif', 'tools')
      );
    } else {
      const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
      extraDirs.push(
        path.join(localAppData, 'Programs', 'Python'),
        path.join(programFiles, 'Git', 'cmd'),
        path.join(programFiles, 'CMake', 'bin'),
        path.join(os.homedir(), '.cargo', 'bin')
      );
    }

    const searchDirs = Array.from(new Set([...pathDirs, ...extraDirs]));

    for (const dir of searchDirs) {
      for (const name of names) {
        const fullPath = path.join(dir, name);
        if (fs.existsSync(fullPath)) {
          try {
            const stat = fs.statSync(fullPath);
            if (stat.isFile()) {
              return fullPath;
            }
          } catch {
            // Ignore permission error
          }
        }
      }
    }

    return null;
  }

  public static async executeCommand(
    executable: string,
    args: string[] = ['--version'],
    timeoutMs: number = 8000
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = execFile(
        executable,
        args,
        { timeout: timeoutMs, env: process.env },
        (error, stdout, stderr) => {
          if (error) {
            resolve({
              code: (typeof error.code === 'number' ? error.code : 1),
              stdout: stdout ? stdout.toString() : '',
              stderr: stderr ? stderr.toString() : error.message,
            });
          } else {
            resolve({
              code: 0,
              stdout: stdout ? stdout.toString() : '',
              stderr: stderr ? stderr.toString() : '',
            });
          }
        }
      );
    });
  }

  public static extractVersion(text: string): string | null {
    const versionRegex = /(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?|\d+\.\d+)/;
    const match = text.match(versionRegex);
    return match ? match[1] : null;
  }

  public static mergeEnvironments(envs: ToolchainEnvironmentVars[]): Record<string, string> {
    const merged: Record<string, string> = { ...(process.env as Record<string, string>) };
    const paths: string[] = (process.env.PATH || '').split(path.delimiter);

    for (const env of envs) {
      if (env.PATH && Array.isArray(env.PATH)) {
        for (const p of env.PATH) {
          if (p && !paths.includes(p)) {
            paths.unshift(p);
          }
        }
      }
      for (const [key, value] of Object.entries(env)) {
        if (key === 'PATH') continue;
        if (typeof value === 'string') {
          merged[key] = value;
        } else if (Array.isArray(value)) {
          merged[key] = value.join(path.delimiter);
        }
      }
    }

    merged.PATH = paths.join(path.delimiter);
    return merged;
  }
}
