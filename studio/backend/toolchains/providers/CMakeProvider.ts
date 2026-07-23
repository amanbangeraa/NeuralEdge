/**
 * CMakeProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class CMakeProvider extends BaseProvider {
  public id(): string { return 'cmake'; }
  public displayName(): string { return 'CMake Build System'; }
  public description(): string { return 'Cross-platform build system generator used for firmware and native SDK compilation.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'build_tools'; }
  public primaryExecutableName(): string { return 'cmake'; }

  protected packageMap() {
    return {
      linuxApt: 'cmake',
      linuxDnf: 'cmake',
      linuxPacman: 'cmake',
      macBrew: 'cmake',
      winWinget: 'Kitware.CMake',
      winChoco: 'cmake',
    };
  }
}
