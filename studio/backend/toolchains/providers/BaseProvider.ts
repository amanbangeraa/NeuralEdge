/**
 * BaseProvider Abstract Class
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { IToolchainProvider, Platform, ToolchainEnvironmentVars, ToolchainInfo, ToolchainStatus, ValidationResult } from '../ToolchainProvider';
import { ToolchainEnvironment } from '../ToolchainEnvironment';
import { ToolchainValidator } from '../ToolchainValidator';
import { ToolchainInstaller } from '../ToolchainInstaller';

export abstract class BaseProvider implements IToolchainProvider {
  abstract id(): string;
  abstract displayName(): string;
  abstract description(): string;
  abstract category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';

  abstract primaryExecutableName(): string;

  public supportedPlatforms(): Platform[] {
    return ['win32', 'linux', 'darwin'];
  }

  public defaultExecutable(): string | null {
    return ToolchainEnvironment.findInPath(this.primaryExecutableName());
  }

  public environment(): ToolchainEnvironmentVars {
    const exe = this.defaultExecutable();
    if (exe) {
      const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));
      return { PATH: [dir] };
    }
    return { PATH: [] };
  }

  public async validate(): Promise<ValidationResult> {
    const exe = this.defaultExecutable();
    return ToolchainValidator.validateExecutable(exe);
  }

  public async version(): Promise<string | null> {
    const res = await this.validate();
    return res.valid ? res.version : null;
  }

  public async detect(): Promise<ToolchainInfo> {
    if (!ToolchainEnvironment.isSupported(this.supportedPlatforms())) {
      return {
        id: this.id(),
        displayName: this.displayName(),
        description: this.description(),
        category: this.category(),
        version: null,
        status: 'not_installed',
        executablePath: null,
        location: null,
        environment: {},
        supportedPlatforms: this.supportedPlatforms(),
        error: `Platform ${process.platform} is not supported.`,
      };
    }

    const exe = this.defaultExecutable();
    if (!exe) {
      return {
        id: this.id(),
        displayName: this.displayName(),
        description: this.description(),
        category: this.category(),
        version: null,
        status: 'not_installed',
        executablePath: null,
        location: null,
        environment: this.environment(),
        supportedPlatforms: this.supportedPlatforms(),
      };
    }

    const validation = await this.validate();
    const status: ToolchainStatus = validation.valid ? 'installed' : 'broken';

    const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));

    return {
      id: this.id(),
      displayName: this.displayName(),
      description: this.description(),
      category: this.category(),
      version: validation.version,
      status,
      executablePath: exe,
      location: dir,
      environment: this.environment(),
      supportedPlatforms: this.supportedPlatforms(),
      error: validation.error,
    };
  }

  public async install(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo> {
    const packages = this.packageMap();
    await ToolchainInstaller.executePackageManagerInstall(packages, onProgress);
    return await this.detect();
  }

  public async update(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo> {
    return await this.install(onProgress);
  }

  public async uninstall(): Promise<boolean> {
    return false;
  }

  protected packageMap(): {
    linuxApt?: string;
    linuxDnf?: string;
    linuxPacman?: string;
    macBrew?: string;
    winWinget?: string;
    winChoco?: string;
    pipPackage?: string;
  } {
    return {};
  }
}
