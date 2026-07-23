"use strict";
/**
 * EspIdfProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EspIdfProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
const ToolchainEnvironment_1 = require("../ToolchainEnvironment");
class EspIdfProvider extends BaseProvider_1.BaseProvider {
    id() { return 'esp-idf'; }
    displayName() { return 'Espressif ESP-IDF Framework'; }
    description() { return 'Official IoT Development Framework for ESP32, ESP32-S3, and ESP32-C3 SoCs.'; }
    category() { return 'embedded'; }
    primaryExecutableName() { return 'idf.py'; }
    environment() {
        const idfPath = process.env.IDF_PATH || `${ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir()}/esp/esp-idf`;
        const toolsDir = `${ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir()}/.espressif`;
        return {
            PATH: [`${idfPath}/tools`, `${toolsDir}/tools/xtensa-esp32-elf/esp-12.2.0_20230208/xtensa-esp32-elf/bin`],
            IDF_PATH: idfPath,
            IDF_TOOLS_PATH: toolsDir,
        };
    }
}
exports.EspIdfProvider = EspIdfProvider;
//# sourceMappingURL=EspIdfProvider.js.map