/**
 * PlatformIOProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
import { ToolchainEnvironment } from '../ToolchainEnvironment';
import { ToolchainInstaller } from '../ToolchainInstaller';
import * as path from 'path';

export class PlatformIOProvider extends BaseProvider {
  public id(): string { return 'platformio'; }
  public displayName(): string { return 'PlatformIO Core CLI'; }
  public description(): string { return 'Professional collaborative platform for embedded development, firmware compilation, and MCU board deployment.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'embedded'; }
  public primaryExecutableName(): string { return 'pio'; }

  public async install(onProgress?: (progress: number, stage: string) => void): Promise<any> {
    await ToolchainInstaller.executePackageManagerInstall({ pipPackage: 'platformio' }, onProgress);
    return await this.detect();
  }

  public environment(): ToolchainEnvironmentVars {
    const pioDir = path.join(ToolchainEnvironment.getHomeDir(), '.platformio');
    const penvBin = process.platform === 'win32'
      ? path.join(pioDir, 'penv', 'Scripts')
      : path.join(pioDir, 'penv', 'bin');

    return {
      PATH: [penvBin],
      PLATFORMIO_CORE_DIR: pioDir,
    };
  }
}
