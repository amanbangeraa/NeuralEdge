"use strict";
/**
 * PlatformIOProvider Implementation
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
exports.PlatformIOProvider = void 0;
const BaseProvider_1 = require("./BaseProvider");
const ToolchainEnvironment_1 = require("../ToolchainEnvironment");
const ToolchainInstaller_1 = require("../ToolchainInstaller");
const path = __importStar(require("path"));
class PlatformIOProvider extends BaseProvider_1.BaseProvider {
    id() { return 'platformio'; }
    displayName() { return 'PlatformIO Core CLI'; }
    description() { return 'Professional collaborative platform for embedded development, firmware compilation, and MCU board deployment.'; }
    category() { return 'embedded'; }
    primaryExecutableName() { return 'pio'; }
    async install(onProgress) {
        await ToolchainInstaller_1.ToolchainInstaller.executePackageManagerInstall({ pipPackage: 'platformio' }, onProgress);
        return await this.detect();
    }
    environment() {
        const pioDir = path.join(ToolchainEnvironment_1.ToolchainEnvironment.getHomeDir(), '.platformio');
        const penvBin = process.platform === 'win32'
            ? path.join(pioDir, 'penv', 'Scripts')
            : path.join(pioDir, 'penv', 'bin');
        return {
            PATH: [penvBin],
            PLATFORMIO_CORE_DIR: pioDir,
        };
    }
}
exports.PlatformIOProvider = PlatformIOProvider;
//# sourceMappingURL=PlatformIOProvider.js.map