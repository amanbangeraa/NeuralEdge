"use strict";
/**
 * VivadoProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VivadoProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class VivadoProvider extends BaseProvider_1.BaseProvider {
    id() { return 'vivado'; }
    displayName() { return 'AMD Xilinx Vivado Design Suite'; }
    description() { return 'FPGA synthesis, implementation, and bitstream generation suite for Basys3 and Artix-7 accelerators.'; }
    category() { return 'fpga'; }
    primaryExecutableName() { return 'vivado'; }
    environment() {
        const vivadoRoot = process.env.XILINX_VIVADO || '/tools/Xilinx/Vivado/2023.2';
        return {
            PATH: [`${vivadoRoot}/bin`],
            XILINX_VIVADO: vivadoRoot,
        };
    }
}
exports.VivadoProvider = VivadoProvider;
//# sourceMappingURL=VivadoProvider.js.map