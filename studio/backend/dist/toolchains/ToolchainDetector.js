"use strict";
/**
 * ToolchainDetector Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainDetector = void 0;
class ToolchainDetector {
    registry;
    constructor(registry) {
        this.registry = registry;
    }
    async detectAll() {
        const results = new Map();
        const providers = this.registry.getAllProviders();
        const detectionPromises = providers.map(async (provider) => {
            try {
                const info = await provider.detect();
                results.set(provider.id(), info);
            }
            catch (err) {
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
    async detectOne(id) {
        const provider = this.registry.getProvider(id);
        if (!provider)
            return null;
        return await provider.detect();
    }
}
exports.ToolchainDetector = ToolchainDetector;
//# sourceMappingURL=ToolchainDetector.js.map