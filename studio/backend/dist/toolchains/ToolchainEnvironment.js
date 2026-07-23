"use strict";
/**
 * ToolchainEnvironment Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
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
exports.ToolchainEnvironment = void 0;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
class ToolchainEnvironment {
    static getPlatform() {
        const p = process.platform;
        if (p === 'win32' || p === 'darwin')
            return p;
        return 'linux';
    }
    static isSupported(supported) {
        return supported.includes(ToolchainEnvironment.getPlatform());
    }
    static getHomeDir() {
        return os.homedir();
    }
    static findInPath(executableName) {
        const isWin = process.platform === 'win32';
        const names = isWin
            ? [executableName, `${executableName}.exe`, `${executableName}.cmd`, `${executableName}.bat`]
            : [executableName];
        const pathEnv = process.env.PATH || '';
        const pathDirs = pathEnv.split(path.delimiter);
        // Add standard paths if not present in PATH
        const extraDirs = [];
        if (!isWin) {
            extraDirs.push('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.cargo', 'bin'), path.join(os.homedir(), '.platformio', 'penv', 'bin'), path.join(os.homedir(), '.espressif', 'tools'));
        }
        else {
            const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
            const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
            extraDirs.push(path.join(localAppData, 'Programs', 'Python'), path.join(programFiles, 'Git', 'cmd'), path.join(programFiles, 'CMake', 'bin'), path.join(os.homedir(), '.cargo', 'bin'));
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
                    }
                    catch {
                        // Ignore permission error
                    }
                }
            }
        }
        return null;
    }
    static async executeCommand(executable, args = ['--version'], timeoutMs = 8000) {
        return new Promise((resolve) => {
            const child = (0, child_process_1.execFile)(executable, args, { timeout: timeoutMs, env: process.env }, (error, stdout, stderr) => {
                if (error) {
                    resolve({
                        code: (typeof error.code === 'number' ? error.code : 1),
                        stdout: stdout ? stdout.toString() : '',
                        stderr: stderr ? stderr.toString() : error.message,
                    });
                }
                else {
                    resolve({
                        code: 0,
                        stdout: stdout ? stdout.toString() : '',
                        stderr: stderr ? stderr.toString() : '',
                    });
                }
            });
        });
    }
    static extractVersion(text) {
        const versionRegex = /(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?|\d+\.\d+)/;
        const match = text.match(versionRegex);
        return match ? match[1] : null;
    }
    static mergeEnvironments(envs) {
        const merged = { ...process.env };
        const paths = (process.env.PATH || '').split(path.delimiter);
        for (const env of envs) {
            if (env.PATH && Array.isArray(env.PATH)) {
                for (const p of env.PATH) {
                    if (p && !paths.includes(p)) {
                        paths.unshift(p);
                    }
                }
            }
            for (const [key, value] of Object.entries(env)) {
                if (key === 'PATH')
                    continue;
                if (typeof value === 'string') {
                    merged[key] = value;
                }
                else if (Array.isArray(value)) {
                    merged[key] = value.join(path.delimiter);
                }
            }
        }
        merged.PATH = paths.join(path.delimiter);
        return merged;
    }
}
exports.ToolchainEnvironment = ToolchainEnvironment;
//# sourceMappingURL=ToolchainEnvironment.js.map