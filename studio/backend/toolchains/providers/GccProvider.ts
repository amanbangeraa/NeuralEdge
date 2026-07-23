/**
 * GccProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class GccProvider extends BaseProvider {
  public id(): string { return 'gcc'; }
  public displayName(): string { return 'GNU Compiler Collection (GCC)'; }
  public description(): string { return 'GCC C/C++ cross-compilers for host and embedded cross-compilation target architectures.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'build_tools'; }
  public primaryExecutableName(): string { return process.platform === 'win32' ? 'gcc' : 'gcc'; }

  protected packageMap() {
    return {
      linuxApt: 'build-essential gcc g++',
      linuxDnf: 'gcc gcc-c++',
      linuxPacman: 'gcc',
      macBrew: 'gcc',
      winChoco: 'mingw',
    };
  }
}
