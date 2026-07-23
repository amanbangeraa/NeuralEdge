/**
 * RustProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
import { ToolchainEnvironment } from '../ToolchainEnvironment';
import { ToolchainInstaller } from '../ToolchainInstaller';
import * as path from 'path';

export class RustProvider extends BaseProvider {
  public id(): string { return 'rust'; }
  public displayName(): string { return 'Rust & Cargo Compiler'; }
  public description(): string { return 'Systems programming language compiler (rustc), package manager (cargo), and toolchain (rustup).'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'languages'; }
  public primaryExecutableName(): string { return 'cargo'; }

  public async install(onProgress?: (progress: number, stage: string) => void): Promise<any> {
    if (process.platform === 'win32') {
      await ToolchainInstaller.executePackageManagerInstall({ winWinget: 'Rustlang.Rustup' }, onProgress);
    } else {
      await ToolchainInstaller.executeShellScript('curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y', onProgress);
    }
    return await this.detect();
  }

  public environment(): ToolchainEnvironmentVars {
    const cargoBin = path.join(ToolchainEnvironment.getHomeDir(), '.cargo', 'bin');
    return {
      PATH: [cargoBin],
      CARGO_HOME: path.join(ToolchainEnvironment.getHomeDir(), '.cargo'),
      RUSTUP_HOME: path.join(ToolchainEnvironment.getHomeDir(), '.rustup'),
    };
  }
}
