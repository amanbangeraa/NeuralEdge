"use strict";
/**
 * ClangProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClangProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class ClangProvider extends BaseProvider_1.BaseProvider {
    id() { return 'clang'; }
    displayName() { return 'Clang / LLVM Compiler'; }
    description() { return 'LLVM-based C/C++ compiler toolchain providing fast compilation and advanced static code analysis.'; }
    category() { return 'build_tools'; }
    primaryExecutableName() { return 'clang'; }
    packageMap() {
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
exports.ClangProvider = ClangProvider;
//# sourceMappingURL=ClangProvider.js.map