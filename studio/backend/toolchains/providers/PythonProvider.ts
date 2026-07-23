/**
 * PythonProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
import { ToolchainEnvironment } from '../ToolchainEnvironment';

export class PythonProvider extends BaseProvider {
  public id(): string { return 'python'; }
  public displayName(): string { return 'Python 3 Runtime & SDK'; }
  public description(): string { return 'Python 3 programming language runtime, package installer (pip), and virtual environment ecosystem.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'languages'; }
  public primaryExecutableName(): string { return process.platform === 'win32' ? 'python' : 'python3'; }

  protected packageMap() {
    return {
      linuxApt: 'python3 python3-pip python3-venv',
      linuxDnf: 'python3 python3-pip',
      linuxPacman: 'python python-pip',
      macBrew: 'python@3.12',
      winWinget: 'Python.Python.3.12',
      winChoco: 'python3',
    };
  }

  public environment(): ToolchainEnvironmentVars {
    const exe = this.defaultExecutable();
    const env: ToolchainEnvironmentVars = { PATH: [] };

    if (exe) {
      const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));
      env.PATH = [dir];
      env.PYTHON_EXECUTABLE = exe;

      const pipExe = ToolchainEnvironment.findInPath(process.platform === 'win32' ? 'pip' : 'pip3');
      if (pipExe) {
        env.PIP_EXECUTABLE = pipExe;
      }
    }
    return env;
  }
}
