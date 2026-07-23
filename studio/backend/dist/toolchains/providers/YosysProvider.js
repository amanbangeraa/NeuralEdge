"use strict";
/**
 * YosysProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.YosysProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class YosysProvider extends BaseProvider_1.BaseProvider {
    id() { return 'yosys'; }
    displayName() { return 'Yosys Open Synthesis Suite'; }
    description() { return 'Open-source framework for Verilog RTL synthesis and logic optimization.'; }
    category() { return 'fpga'; }
    primaryExecutableName() { return 'yosys'; }
    packageMap() {
        return {
            linuxApt: 'yosys',
            linuxDnf: 'yosys',
            linuxPacman: 'yosys',
            macBrew: 'yosys',
        };
    }
}
exports.YosysProvider = YosysProvider;
//# sourceMappingURL=YosysProvider.js.map