"use strict";
/**
 * NinjaProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NinjaProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class NinjaProvider extends BaseProvider_1.BaseProvider {
    id() { return 'ninja'; }
    displayName() { return 'Ninja Build Tool'; }
    description() { return 'Small, hyper-fast build system designed for speed in large C/C++ firmware projects.'; }
    category() { return 'build_tools'; }
    primaryExecutableName() { return 'ninja'; }
    packageMap() {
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
exports.NinjaProvider = NinjaProvider;
//# sourceMappingURL=NinjaProvider.js.map