/**
 * NinjaProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class NinjaProvider extends BaseProvider {
  public id(): string { return 'ninja'; }
  public displayName(): string { return 'Ninja Build Tool'; }
  public description(): string { return 'Small, hyper-fast build system designed for speed in large C/C++ firmware projects.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'build_tools'; }
  public primaryExecutableName(): string { return 'ninja'; }

  protected packageMap() {
    return {
      linuxApt: 'ninja-build',
      linuxDnf: 'ninja-build',
      linuxPacman: 'ninja',
      macBrew: 'ninja',
      winWinget: 'Ninja-build.Ninja',
      winChoco: 'ninja',
    };
  }
}
