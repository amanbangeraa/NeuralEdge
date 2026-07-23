"use strict";
/**
 * NodeProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NodeProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
class NodeProvider extends BaseProvider_1.BaseProvider {
    id() { return 'node'; }
    displayName() { return 'Node.js Runtime & npm'; }
    description() { return 'JavaScript / TypeScript runtime environment and npm package manager.'; }
    category() { return 'languages'; }
    primaryExecutableName() { return 'node'; }
    packageMap() {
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
exports.NodeProvider = NodeProvider;
//# sourceMappingURL=NodeProvider.js.map