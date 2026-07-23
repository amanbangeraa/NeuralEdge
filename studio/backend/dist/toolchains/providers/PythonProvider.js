"use strict";
/**
 * PythonProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PythonProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
const ToolchainEnvironment_1 = require("../ToolchainEnvironment");
class PythonProvider extends BaseProvider_1.BaseProvider {
    id() { return 'python'; }
    displayName() { return 'Python 3 Runtime & SDK'; }
    description() { return 'Python 3 programming language runtime, package installer (pip), and virtual environment ecosystem.'; }
    category() { return 'languages'; }
    primaryExecutableName() { return process.platform === 'win32' ? 'python' : 'python3'; }
    packageMap() {
        return {
            linuxApt: 'python3 python3-pip python3-venv',
            linuxDnf: 'python3 python3-pip',
            linuxPacman: 'python python-pip',
            macBrew: 'python@3.12',
            winWinget: 'Python.Python.3.12',
            winChoco: 'python3',
        };
    }
    environment() {
        const exe = this.defaultExecutable();
        const env = { PATH: [] };
        if (exe) {
            const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));
            env.PATH = [dir];
            env.PYTHON_EXECUTABLE = exe;
            const pipExe = ToolchainEnvironment_1.ToolchainEnvironment.findInPath(process.platform === 'win32' ? 'pip' : 'pip3');
            if (pipExe) {
                env.PIP_EXECUTABLE = pipExe;
            }
        }
        return env;
    }
}
exports.PythonProvider = PythonProvider;
//# sourceMappingURL=PythonProvider.js.map