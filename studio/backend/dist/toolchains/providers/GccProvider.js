"use strict";
/**
 * GccProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.GccProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class GccProvider extends BaseProvider_1.BaseProvider {
    id() { return 'gcc'; }
    displayName() { return 'GNU Compiler Collection (GCC)'; }
    description() { return 'GCC C/C++ cross-compilers for host and embedded cross-compilation target architectures.'; }
    category() { return 'build_tools'; }
    primaryExecutableName() { return process.platform === 'win32' ? 'gcc' : 'gcc'; }
    packageMap() {
        return {
            linuxApt: 'build-essential gcc g++',
            linuxDnf: 'gcc gcc-c++',
            linuxPacman: 'gcc',
            macBrew: 'gcc',
            winChoco: 'mingw',
        };
    }
}
exports.GccProvider = GccProvider;
//# sourceMappingURL=GccProvider.js.map