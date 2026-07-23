/**
 * ToolchainProvider Interface & Type Definitions
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
export type Platform = 'win32' | 'linux' | 'darwin';
export type ToolchainStatus = 'not_installed' | 'installed' | 'update_available' | 'broken' | 'downloading' | 'installing' | 'validating' | 'configured';
export interface ToolchainEnvironmentVars {
    PATH?: string[];
    [key: string]: string | string[] | undefined;
}
export interface ValidationResult {
    valid: boolean;
    version: string | null;
    error?: string;
}
export interface ToolchainInfo {
    id: string;
    displayName: string;
    description: string;
    category: 'languages' | 'embedded' | 'fpga' | 'build_tools';
    version: string | null;
    status: ToolchainStatus;
    executablePath: string | null;
    location: string | null;
    environment: ToolchainEnvironmentVars;
    supportedPlatforms: Platform[];
    error?: string;
    downloadProgress?: number;
    installProgress?: number;
}
export interface IToolchainProvider {
    id(): string;
    displayName(): string;
    description(): string;
    category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';
    detect(): Promise<ToolchainInfo>;
    install(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo>;
    update(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo>;
    uninstall(): Promise<boolean>;
    validate(): Promise<ValidationResult>;
    version(): Promise<string | null>;
    defaultExecutable(): string | null;
    environment(): ToolchainEnvironmentVars;
    supportedPlatforms(): Platform[];
}
//# sourceMappingURL=ToolchainProvider.d.ts.map