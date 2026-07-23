/**
 * VivadoProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
export declare class VivadoProvider extends BaseProvider {
    id(): string;
    displayName(): string;
    description(): string;
    category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';
    primaryExecutableName(): string;
    environment(): ToolchainEnvironmentVars;
}
//# sourceMappingURL=VivadoProvider.d.ts.map