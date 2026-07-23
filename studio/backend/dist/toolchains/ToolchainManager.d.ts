/**
 * ToolchainManager Subsystem Main Class & Event Emitter
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { EventEmitter } from 'events';
import { ToolchainInfo } from './ToolchainProvider';
import { ToolchainRegistry } from './ToolchainRegistry';
export declare class ToolchainManager extends EventEmitter {
    private registry;
    private detector;
    private cache;
    private activeOperations;
    constructor(registry?: ToolchainRegistry);
    private registerDefaultProviders;
    getRegistry(): ToolchainRegistry;
    /**
     * Automatically detect all toolchains at startup or refresh.
     */
    refresh(): Promise<ToolchainInfo[]>;
    getAllToolchains(): ToolchainInfo[];
    getInstalledToolchains(): ToolchainInfo[];
    getToolchain(id: string): ToolchainInfo | undefined;
    /**
     * Install a toolchain asynchronously without freezing the process/UI.
     */
    installToolchain(id: string): Promise<ToolchainInfo>;
    /**
     * Update an existing toolchain.
     */
    updateToolchain(id: string): Promise<ToolchainInfo>;
    /**
     * Remove/Uninstall a toolchain.
     */
    removeToolchain(id: string): Promise<boolean>;
    /**
     * Validate a specific toolchain.
     */
    validateToolchain(id: string): Promise<ToolchainInfo>;
    /**
     * Get combined environment variables from all installed toolchains for Terminal, Editor, Build System, SDK.
     */
    getMergedEnvironment(): Record<string, string>;
}
//# sourceMappingURL=ToolchainManager.d.ts.map