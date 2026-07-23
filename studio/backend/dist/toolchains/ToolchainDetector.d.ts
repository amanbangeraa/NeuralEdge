/**
 * ToolchainDetector Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { ToolchainInfo } from './ToolchainProvider';
import { ToolchainRegistry } from './ToolchainRegistry';
export declare class ToolchainDetector {
    private registry;
    constructor(registry: ToolchainRegistry);
    detectAll(): Promise<Map<string, ToolchainInfo>>;
    detectOne(id: string): Promise<ToolchainInfo | null>;
}
//# sourceMappingURL=ToolchainDetector.d.ts.map