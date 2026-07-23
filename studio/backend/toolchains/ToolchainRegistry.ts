/**
 * ToolchainRegistry Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { IToolchainProvider } from './ToolchainProvider';

export class ToolchainRegistry {
  private providers: Map<string, IToolchainProvider> = new Map();

  public registerProvider(provider: IToolchainProvider): void {
    const id = provider.id();
    if (this.providers.has(id)) {
      console.warn(`[ToolchainRegistry] Overwriting existing provider for ID: ${id}`);
    }
    this.providers.set(id, provider);
  }

  public unregisterProvider(id: string): boolean {
    return this.providers.delete(id);
  }

  public getProvider(id: string): IToolchainProvider | undefined {
    return this.providers.get(id);
  }

  public getAllProviders(): IToolchainProvider[] {
    return Array.from(this.providers.values());
  }

  public getProvidersByCategory(category: 'languages' | 'embedded' | 'fpga' | 'build_tools'): IToolchainProvider[] {
    return this.getAllProviders().filter(p => p.category() === category);
  }

  public hasProvider(id: string): boolean {
    return this.providers.has(id);
  }
}
