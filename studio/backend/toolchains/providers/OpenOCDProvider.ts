/**
 * OpenOCDProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class OpenOCDProvider extends BaseProvider {
  public id(): string { return 'openocd'; }
  public displayName(): string { return 'OpenOCD Debugger'; }
  public description(): string { return 'Open On-Chip Debugger providing JTAG/SWD programming and debugging for ARM and ESP32 MCUs.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'embedded'; }
  public primaryExecutableName(): string { return 'openocd'; }

  protected packageMap() {
    return {
      linuxApt: 'openocd',
      linuxDnf: 'openocd',
      linuxPacman: 'openocd',
      macBrew: 'open-ocd',
      winWinget: 'OpenOCD.OpenOCD',
    };
  }
}
