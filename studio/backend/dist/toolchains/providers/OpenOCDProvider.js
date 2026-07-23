"use strict";
/**
 * OpenOCDProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.OpenOCDProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class OpenOCDProvider extends BaseProvider_1.BaseProvider {
    id() { return 'openocd'; }
    displayName() { return 'OpenOCD Debugger'; }
    description() { return 'Open On-Chip Debugger providing JTAG/SWD programming and debugging for ARM and ESP32 MCUs.'; }
    category() { return 'embedded'; }
    primaryExecutableName() { return 'openocd'; }
    packageMap() {
        return {
            linuxApt: 'openocd',
            linuxDnf: 'openocd',
            linuxPacman: 'openocd',
            macBrew: 'open-ocd',
            winWinget: 'OpenOCD.OpenOCD',
        };
    }
}
exports.OpenOCDProvider = OpenOCDProvider;
//# sourceMappingURL=OpenOCDProvider.js.map