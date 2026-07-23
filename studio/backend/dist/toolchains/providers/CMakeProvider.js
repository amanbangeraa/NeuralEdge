"use strict";
/**
 * CMakeProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CMakeProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class CMakeProvider extends BaseProvider_1.BaseProvider {
    id() { return 'cmake'; }
    displayName() { return 'CMake Build System'; }
    description() { return 'Cross-platform build system generator used for firmware and native SDK compilation.'; }
    category() { return 'build_tools'; }
    primaryExecutableName() { return 'cmake'; }
    packageMap() {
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
exports.CMakeProvider = CMakeProvider;
//# sourceMappingURL=CMakeProvider.js.map