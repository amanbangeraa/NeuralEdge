/**
 * ClangProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class ClangProvider extends BaseProvider {
  public id(): string { return 'clang'; }
  public displayName(): string { return 'Clang / LLVM Compiler'; }
  public description(): string { return 'LLVM-based C/C++ compiler toolchain providing fast compilation and advanced static code analysis.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'build_tools'; }
  public primaryExecutableName(): string { return 'clang'; }

  protected packageMap() {
    return {
      linuxApt: 'clang',
      linuxDnf: 'clang',
      linuxPacman: 'clang',
      macBrew: 'llvm',
      winWinget: 'LLVM.LLVM',
      winChoco: 'llvm',
    };
  }
}
