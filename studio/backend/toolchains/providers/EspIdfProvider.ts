/**
 * EspIdfProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
import { ToolchainEnvironment } from '../ToolchainEnvironment';

export class EspIdfProvider extends BaseProvider {
  public id(): string { return 'esp-idf'; }
  public displayName(): string { return 'Espressif ESP-IDF Framework'; }
  public description(): string { return 'Official IoT Development Framework for ESP32, ESP32-S3, and ESP32-C3 SoCs.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'embedded'; }
  public primaryExecutableName(): string { return 'idf.py'; }

  public environment(): ToolchainEnvironmentVars {
    const idfPath = process.env.IDF_PATH || `${ToolchainEnvironment.getHomeDir()}/esp/esp-idf`;
    const toolsDir = `${ToolchainEnvironment.getHomeDir()}/.espressif`;
    return {
      PATH: [`${idfPath}/tools`, `${toolsDir}/tools/xtensa-esp32-elf/esp-12.2.0_20230208/xtensa-esp32-elf/bin`],
      IDF_PATH: idfPath,
      IDF_TOOLS_PATH: toolsDir,
    };
  }
}
