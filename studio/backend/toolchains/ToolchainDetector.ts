/**
 * ToolchainDetector Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { IToolchainProvider, ToolchainInfo } from './ToolchainProvider';
import { ToolchainRegistry } from './ToolchainRegistry';

export class ToolchainDetector {
  private registry: ToolchainRegistry;

  constructor(registry: ToolchainRegistry) {
    this.registry = registry;
  }

  public async detectAll(): Promise<Map<string, ToolchainInfo>> {
    const results = new Map<string, ToolchainInfo>();
    const providers = this.registry.getAllProviders();

    const detectionPromises = providers.map(async (provider) => {
      try {
        const info = await provider.detect();
        results.set(provider.id(), info);
      } catch (err: any) {
        results.set(provider.id(), {
          id: provider.id(),
          displayName: provider.displayName(),
          description: provider.description(),
          category: provider.category(),
          version: null,
          status: 'broken',
          executablePath: null,
          location: null,
          environment: provider.environment(),
          supportedPlatforms: provider.supportedPlatforms(),
          error: `Detection exception: ${err.message}`,
        });
      }
    });

    await Promise.all(detectionPromises);
    return results;
  }

  public async detectOne(id: string): Promise<ToolchainInfo | null> {
    const provider = this.registry.getProvider(id);
    if (!provider) return null;
    return await provider.detect();
  }
}
