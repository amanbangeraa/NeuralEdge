/**
 * ToolchainEnvironment Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { Platform, ToolchainEnvironmentVars } from './ToolchainProvider';
export declare class ToolchainEnvironment {
    static getPlatform(): Platform;
    static isSupported(supported: Platform[]): boolean;
    static getHomeDir(): string;
    static findInPath(executableName: string): string | null;
    static executeCommand(executable: string, args?: string[], timeoutMs?: number): Promise<{
        code: number;
        stdout: string;
        stderr: string;
    }>;
    static extractVersion(text: string): string | null;
    static mergeEnvironments(envs: ToolchainEnvironmentVars[]): Record<string, string>;
}
//# sourceMappingURL=ToolchainEnvironment.d.ts.map