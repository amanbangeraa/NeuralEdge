/**
 * YosysProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class YosysProvider extends BaseProvider {
  public id(): string { return 'yosys'; }
  public displayName(): string { return 'Yosys Open Synthesis Suite'; }
  public description(): string { return 'Open-source framework for Verilog RTL synthesis and logic optimization.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'fpga'; }
  public primaryExecutableName(): string { return 'yosys'; }

  protected packageMap() {
    return {
      linuxApt: 'yosys',
      linuxDnf: 'yosys',
      linuxPacman: 'yosys',
      macBrew: 'yosys',
    };
  }
}
