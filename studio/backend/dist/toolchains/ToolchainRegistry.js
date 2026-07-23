"use strict";
/**
 * ToolchainRegistry Component
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainRegistry = void 0;
class ToolchainRegistry {
    providers = new Map();
    registerProvider(provider) {
        const id = provider.id();
        if (this.providers.has(id)) {
            console.warn(`[ToolchainRegistry] Overwriting existing provider for ID: ${id}`);
        }
        this.providers.set(id, provider);
    }
    unregisterProvider(id) {
        return this.providers.delete(id);
    }
    getProvider(id) {
        return this.providers.get(id);
    }
    getAllProviders() {
        return Array.from(this.providers.values());
    }
    getProvidersByCategory(category) {
        return this.getAllProviders().filter(p => p.category() === category);
    }
    hasProvider(id) {
        return this.providers.has(id);
    }
}
exports.ToolchainRegistry = ToolchainRegistry;
//# sourceMappingURL=ToolchainRegistry.js.map