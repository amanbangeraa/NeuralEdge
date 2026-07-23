/**
 * ToolchainRegistry Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { IToolchainProvider } from './ToolchainProvider';
export declare class ToolchainRegistry {
    private providers;
    registerProvider(provider: IToolchainProvider): void;
    unregisterProvider(id: string): boolean;
    getProvider(id: string): IToolchainProvider | undefined;
    getAllProviders(): IToolchainProvider[];
    getProvidersByCategory(category: 'languages' | 'embedded' | 'fpga' | 'build_tools'): IToolchainProvider[];
    hasProvider(id: string): boolean;
}
//# sourceMappingURL=ToolchainRegistry.d.ts.map