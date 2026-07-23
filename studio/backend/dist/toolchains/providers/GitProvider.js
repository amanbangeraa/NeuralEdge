"use strict";
/**
 * GitProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.GitProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class GitProvider extends BaseProvider_1.BaseProvider {
    id() { return 'git'; }
    displayName() { return 'Git Version Control'; }
    description() { return 'Distributed version control system required for downloading firmware components and submodules.'; }
    category() { return 'build_tools'; }
    primaryExecutableName() { return 'git'; }
    packageMap() {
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
exports.GitProvider = GitProvider;
//# sourceMappingURL=GitProvider.js.map