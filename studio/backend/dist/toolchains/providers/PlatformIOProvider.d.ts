/**
 * PlatformIOProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
export declare class PlatformIOProvider extends BaseProvider {
    id(): string;
    displayName(): string;
    description(): string;
    category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';
    primaryExecutableName(): string;
    install(onProgress?: (progress: number, stage: string) => void): Promise<any>;
    environment(): ToolchainEnvironmentVars;
}
//# sourceMappingURL=PlatformIOProvider.d.ts.map