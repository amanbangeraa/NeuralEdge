"use strict";
/**
 * RustProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.RustProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
const ToolchainEnvironment_1 = require("../ToolchainEnvironment");
const ToolchainInstaller_1 = require("../ToolchainInstaller");
const path = __importStar(require("path"));
class RustProvider extends BaseProvider_1.BaseProvider {
    id() { return 'rust'; }
    displayName() { return 'Rust & Cargo Compiler'; }
    description() { return 'Systems programming language compiler (rustc), package manager (cargo), and toolchain (rustup).'; }
    category() { return 'languages'; }
    primaryExecutableName() { return 'cargo'; }
    async install(onProgress) {
        if (process.platform === 'win32') {
            await ToolchainInstaller_1.ToolchainInstaller.executePackageManagerInstall({ winWinget: 'Rustlang.Rustup' }, onProgress);
        }
        else {
            await ToolchainInstaller_1.ToolchainInstaller.executeShellScript('curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y', onProgress);
        }
        return await this.detect();
    }
    environment() {
        const cargoBin = path.join(ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir(), '.cargo', 'bin');
        return {
            PATH: [cargoBin],
            CARGO_HOME: path.join(ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir(), '.cargo'),
            RUSTUP_HOME: path.join(ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir(), '.rustup'),
        };
    }
}
exports.RustProvider = RustProvider;
//# sourceMappingURL=RustProvider.js.map