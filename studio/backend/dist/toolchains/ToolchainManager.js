"use strict";
/**
 * ToolchainManager Subsystem Main Class & Event Emitter
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainManager = void 0;
const events_1 = require("events");
const ToolchainRegistry_1 = require("./ToolchainRegistry");
const ToolchainDetector_1 = require("./ToolchainDetector");
const ToolchainEnvironment_1 = require("./ToolchainEnvironment");
// Providers
const PythonProvider_1 = require("./providers/PythonProvider");
const NodeProvider_1 = require("./providers/NodeProvider");
const RustProvider_1 = require("./providers/RustProvider");
const GitProvider_1 = require("./providers/GitProvider");
const PlatformIOProvider_1 = require("./providers/PlatformIOProvider");
const EspIdfProvider_1 = require("./providers/EspIdfProvider");
const VivadoProvider_1 = require("./providers/VivadoProvider");
const YosysProvider_1 = require("./providers/YosysProvider");
const OpenOCDProvider_1 = require("./providers/OpenOCDProvider");
const CMakeProvider_1 = require("./providers/CMakeProvider");
const NinjaProvider_1 = require("./providers/NinjaProvider");
const GccProvider_1 = require("./providers/GccProvider");
const ClangProvider_1 = require("./providers/ClangProvider");
class ToolchainManager extends events_1.EventEmitter {
    registry;
    detector;
    cache = new Map();
    activeOperations = new Set();
    constructor(registry) {
        super();
        this.registry = registry || new ToolchainRegistry_1.ToolchainRegistry();
        this.detector = new ToolchainDetector_1.ToolchainDetector(this.registry);
        // Register built-in providers by default
        this.registerDefaultProviders();
    }
    registerDefaultProviders() {
        const defaultProviders = [
            new PythonProvider_1.PythonProvider(),
            new NodeProvider_1.NodeProvider(),
            new RustProvider_1.RustProvider(),
            new GitProvider_1.GitProvider(),
            new PlatformIOProvider_1.PlatformIOProvider(),
            new EspIdfProvider_1.EspIdfProvider(),
            new VivadoProvider_1.VivadoProvider(),
            new YosysProvider_1.YosysProvider(),
            new OpenOCDProvider_1.OpenOCDProvider(),
            new CMakeProvider_1.CMakeProvider(),
            new NinjaProvider_1.NinjaProvider(),
            new GccProvider_1.GccProvider(),
            new ClangProvider_1.ClangProvider(),
        ];
        for (const provider of defaultProviders) {
            this.registry.registerProvider(provider);
        }
    }
    getRegistry() {
        return this.registry;
    }
    /**
     * Automatically detect all toolchains at startup or refresh.
     */
    async refresh() {
        const detected = await this.detector.detectAll();
        this.cache = detected;
        for (const info of this.cache.values()) {
            if (info.status === 'installed') {
                this.emit('ToolchainValidated', info);
            }
            else if (info.status === 'broken') {
                this.emit('ToolchainBroken', info);
            }
        }
        return this.getAllToolchains();
    }
    getAllToolchains() {
        return Array.from(this.cache.values());
    }
    getInstalledToolchains() {
        return this.getAllToolchains().filter(t => t.status === 'installed' || t.status === 'update_available' || t.status === 'configured');
    }
    getToolchain(id) {
        return this.cache.get(id);
    }
    /**
     * Install a toolchain asynchronously without freezing the process/UI.
     */
    async installToolchain(id) {
        const provider = this.registry.getProvider(id);
        if (!provider) {
            throw new Error(`Toolchain provider not found: ${id}`);
        }
        if (this.activeOperations.has(id)) {
            throw new Error(`Operation already in progress for toolchain: ${id}`);
        }
        this.activeOperations.add(id);
        try {
            // Update cache status to downloading/installing
            const current = this.cache.get(id);
            if (current) {
                current.status = 'installing';
                current.installProgress = 0;
                this.cache.set(id, current);
            }
            const updatedInfo = await provider.install((progress, stage) => {
                const info = this.cache.get(id);
                if (info) {
                    info.status = progress < 50 ? 'downloading' : 'installing';
                    info.downloadProgress = progress < 50 ? progress * 2 : 100;
                    info.installProgress = progress;
                    this.cache.set(id, info);
                }
                if (progress < 50) {
                    this.emit('ToolchainDownloadProgress', { id, progress, stage });
                }
                else {
                    this.emit('ToolchainInstallProgress', { id, progress, stage });
                }
            });
            this.cache.set(id, updatedInfo);
            this.emit('ToolchainInstalled', updatedInfo);
            return updatedInfo;
        }
        catch (err) {
            const brokenInfo = {
                ...(this.cache.get(id) || {
                    id,
                    displayName: provider.displayName(),
                    description: provider.description(),
                    category: provider.category(),
                    version: null,
                    status: 'broken',
                    executablePath: null,
                    location: null,
                    environment: {},
                    supportedPlatforms: provider.supportedPlatforms(),
                }),
                status: 'broken',
                error: err.message,
            };
            this.cache.set(id, brokenInfo);
            this.emit('ToolchainBroken', brokenInfo);
            throw err;
        }
        finally {
            this.activeOperations.delete(id);
        }
    }
    /**
     * Update an existing toolchain.
     */
    async updateToolchain(id) {
        const info = await this.installToolchain(id);
        this.emit('ToolchainUpdated', info);
        return info;
    }
    /**
     * Remove/Uninstall a toolchain.
     */
    async removeToolchain(id) {
        const provider = this.registry.getProvider(id);
        if (!provider)
            return false;
        const success = await provider.uninstall();
        const refreshed = await provider.detect();
        this.cache.set(id, refreshed);
        this.emit('ToolchainRemoved', { id, success });
        return success;
    }
    /**
     * Validate a specific toolchain.
     */
    async validateToolchain(id) {
        const provider = this.registry.getProvider(id);
        if (!provider) {
            throw new Error(`Toolchain provider not found: ${id}`);
        }
        const info = await provider.detect();
        this.cache.set(id, info);
        if (info.status === 'installed') {
            this.emit('ToolchainValidated', info);
        }
        else if (info.status === 'broken') {
            this.emit('ToolchainBroken', info);
        }
        return info;
    }
    /**
     * Get combined environment variables from all installed toolchains for Terminal, Editor, Build System, SDK.
     */
    getMergedEnvironment() {
        const envs = this.getInstalledToolchains().map(t => t.environment);
        return ToolchainEnvironment_1.ToolchainEnvironment.mergeEnvironments(envs);
    }
}
exports.ToolchainManager = ToolchainManager;
//# sourceMappingURL=ToolchainManager.js.map