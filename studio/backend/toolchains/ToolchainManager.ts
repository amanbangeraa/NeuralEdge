/**
 * ToolchainManager Subsystem Main Class & Event Emitter
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { EventEmitter } from 'events';
import { IToolchainProvider, ToolchainInfo } from './ToolchainProvider';
import { ToolchainRegistry } from './ToolchainRegistry';
import { ToolchainDetector } from './ToolchainDetector';
import { ToolchainEnvironment } from './ToolchainEnvironment';

// Providers
import { PythonProvider } from './providers/PythonProvider';
import { NodeProvider } from './providers/NodeProvider';
import { RustProvider } from './providers/RustProvider';
import { GitProvider } from './providers/GitProvider';
import { PlatformIOProvider } from './providers/PlatformIOProvider';
import { EspIdfProvider } from './providers/EspIdfProvider';
import { VivadoProvider } from './providers/VivadoProvider';
import { YosysProvider } from './providers/YosysProvider';
import { OpenOCDProvider } from './providers/OpenOCDProvider';
import { CMakeProvider } from './providers/CMakeProvider';
import { NinjaProvider } from './providers/NinjaProvider';
import { GccProvider } from './providers/GccProvider';
import { ClangProvider } from './providers/ClangProvider';

export class ToolchainManager extends EventEmitter {
  private registry: ToolchainRegistry;
  private detector: ToolchainDetector;
  private cache: Map<string, ToolchainInfo> = new Map();
  private activeOperations: Set<string> = new Set();

  constructor(registry?: ToolchainRegistry) {
    super();
    this.registry = registry || new ToolchainRegistry();
    this.detector = new ToolchainDetector(this.registry);

    // Register built-in providers by default
    this.registerDefaultProviders();
  }

  private registerDefaultProviders(): void {
    const defaultProviders: IToolchainProvider[] = [
      new PythonProvider(),
      new NodeProvider(),
      new RustProvider(),
      new GitProvider(),
      new PlatformIOProvider(),
      new EspIdfProvider(),
      new VivadoProvider(),
      new YosysProvider(),
      new OpenOCDProvider(),
      new CMakeProvider(),
      new NinjaProvider(),
      new GccProvider(),
      new ClangProvider(),
    ];

    for (const provider of defaultProviders) {
      this.registry.registerProvider(provider);
    }
  }

  public getRegistry(): ToolchainRegistry {
    return this.registry;
  }

  /**
   * Automatically detect all toolchains at startup or refresh.
   */
  public async refresh(): Promise<ToolchainInfo[]> {
    const detected = await this.detector.detectAll();
    this.cache = detected;

    for (const info of this.cache.values()) {
      if (info.status === 'installed') {
        this.emit('ToolchainValidated', info);
      } else if (info.status === 'broken') {
        this.emit('ToolchainBroken', info);
      }
    }

    return this.getAllToolchains();
  }

  public getAllToolchains(): ToolchainInfo[] {
    return Array.from(this.cache.values());
  }

  public getInstalledToolchains(): ToolchainInfo[] {
    return this.getAllToolchains().filter(t => t.status === 'installed' || t.status === 'update_available' || t.status === 'configured');
  }

  public getToolchain(id: string): ToolchainInfo | undefined {
    return this.cache.get(id);
  }

  /**
   * Install a toolchain asynchronously without freezing the process/UI.
   */
  public async installToolchain(id: string): Promise<ToolchainInfo> {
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
        } else {
          this.emit('ToolchainInstallProgress', { id, progress, stage });
        }
      });

      this.cache.set(id, updatedInfo);
      this.emit('ToolchainInstalled', updatedInfo);
      return updatedInfo;
    } catch (err: any) {
      const brokenInfo: ToolchainInfo = {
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
    } finally {
      this.activeOperations.delete(id);
    }
  }

  /**
   * Update an existing toolchain.
   */
  public async updateToolchain(id: string): Promise<ToolchainInfo> {
    const info = await this.installToolchain(id);
    this.emit('ToolchainUpdated', info);
    return info;
  }

  /**
   * Remove/Uninstall a toolchain.
   */
  public async removeToolchain(id: string): Promise<boolean> {
    const provider = this.registry.getProvider(id);
    if (!provider) return false;

    const success = await provider.uninstall();
    const refreshed = await provider.detect();
    this.cache.set(id, refreshed);

    this.emit('ToolchainRemoved', { id, success });
    return success;
  }

  /**
   * Validate a specific toolchain.
   */
  public async validateToolchain(id: string): Promise<ToolchainInfo> {
    const provider = this.registry.getProvider(id);
    if (!provider) {
      throw new Error(`Toolchain provider not found: ${id}`);
    }

    const info = await provider.detect();
    this.cache.set(id, info);

    if (info.status === 'installed') {
      this.emit('ToolchainValidated', info);
    } else if (info.status === 'broken') {
      this.emit('ToolchainBroken', info);
    }

    return info;
  }

  /**
   * Get combined environment variables from all installed toolchains for Terminal, Editor, Build System, SDK.
   */
  public getMergedEnvironment(): Record<string, string> {
    const envs = this.getInstalledToolchains().map(t => t.environment);
    return ToolchainEnvironment.mergeEnvironments(envs);
  }
}
