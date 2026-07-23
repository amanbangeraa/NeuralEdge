/**
 * GitProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { BaseProvider } from './BaseProvider';

export class GitProvider extends BaseProvider {
  public id(): string { return 'git'; }
  public displayName(): string { return 'Git Version Control'; }
  public description(): string { return 'Distributed version control system required for downloading firmware components and submodules.'; }
  public category(): 'languages' | 'embedded' | 'fpga' | 'build_tools' { return 'build_tools'; }
  public primaryExecutableName(): string { return 'git'; }

  protected packageMap() {
    return {
      linuxApt: 'git',
      linuxDnf: 'git',
      linuxPacman: 'git',
      macBrew: 'git',
      winWinget: 'Git.Git',
      winChoco: 'git',
    };
  }
}
