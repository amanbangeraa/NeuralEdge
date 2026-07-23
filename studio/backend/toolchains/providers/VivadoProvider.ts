/**
 * VivadoProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';

export class VivadoProvider extends BaseProvider {
  public id(): string { return 'vivado'; }
  public displayName(): string { return 'AMD Xilinx Vivado Design Suite'; }
  public description(): string { return 'FPGA synthesis, implementation, and bitstream generation suite for Basys3 and Artix-7 accelerators.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'fpga'; }
  public primaryExecutableName(): string { return 'vivado'; }

  public environment(): ToolchainEnvironmentVars {
    const vivadoRoot = process.env.XILINX_VIVADO || '/tools/Xilinx/Vivado/2023.2';
    return {
      PATH: [`${vivadoRoot}/bin`],
      XILINX_VIVADO: vivadoRoot,
    };
  }
}
