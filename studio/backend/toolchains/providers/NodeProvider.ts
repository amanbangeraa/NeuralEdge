/**
 * NodeProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class NodeProvider extends BaseProvider {
  public id(): string { return 'node'; }
  public displayName(): string { return 'Node.js Runtime & npm'; }
  public description(): string { return 'JavaScript / TypeScript runtime environment and npm package manager.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'languages'; }
  public primaryExecutableName(): string { return 'node'; }

  protected packageMap() {
    return {
      linuxApt: 'nodejs npm',
      linuxDnf: 'nodejs npm',
      linuxPacman: 'nodejs npm',
      macBrew: 'node',
      winWinget: 'OpenJS.NodeJS',
      winChoco: 'nodejs',
    };
  }
}
