"use strict";
/**
 * BaseProvider Abstract Class
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseProvider = void 0;
const ToolchainEnvironment_1 = require("../ToolchainEnvironment");
const ToolchainValidator_1 = require("../ToolchainValidator");
const ToolchainInstaller_1 = require("../ToolchainInstaller");
class BaseProvider {
    supportedPlatforms() {
        return ['win32', 'linux', 'darwin'];
    }
    defaultExecutable() {
        return ToolchainEnvironment_1.ToolchainEnvironment.findInPath(this.primaryExecutableName());
    }
    environment() {
        const exe = this.defaultExecutable();
        if (exe) {
            const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));
            return { PATH: [dir] };
        }
        return { PATH: [] };
    }
    async validate() {
        const exe = this.defaultExecutable();
        return ToolchainValidator_1.ToolchainValidator.validateExecutable(exe);
    }
    async version() {
        const res = await this.validate();
        return res.valid ? res.version : null;
    }
    async detect() {
        if (!ToolchainEnvironment_1.ToolchainEnvironment.isSupported(this.supportedPlatforms())) {
            return {
                id: this.id(),
                displayName: this.displayName(),
                description: this.description(),
                category: this.category(),
                version: null,
                status: 'not_installed',
                executablePath: null,
                location: null,
                environment: {},
                supportedPlatforms: this.supportedPlatforms(),
                error: `Platform ${process.platform} is not supported.`,
            };
        }
        const exe = this.defaultExecutable();
        if (!exe) {
            return {
                id: this.id(),
                displayName: this.displayName(),
                description: this.description(),
                category: this.category(),
                version: null,
                status: 'not_installed',
                executablePath: null,
                location: null,
                environment: this.environment(),
                supportedPlatforms: this.supportedPlatforms(),
            };
        }
        const validation = await this.validate();
        const status = validation.valid ? 'installed' : 'broken';
        const dir = exe.substring(0, exe.lastIndexOf(process.platform === 'win32' ? '\\' : '/'));
        return {
            id: this.id(),
            displayName: this.displayName(),
            description: this.description(),
            category: this.category(),
            version: validation.version,
            status,
            executablePath: exe,
            location: dir,
            environment: this.environment(),
            supportedPlatforms: this.supportedPlatforms(),
            error: validation.error,
        };
    }
    async install(onProgress) {
        const packages = this.packageMap();
        await ToolchainInstaller_1.ToolchainInstaller.executePackageManagerInstall(packages, onProgress);
        return await this.detect();
    }
    async update(onProgress) {
        return await this.install(onProgress);
    }
    async uninstall() {
        return false;
    }
    packageMap() {
        return {};
    }
}
exports.BaseProvider = BaseProvider;
//# sourceMappingURL=BaseProvider.js.map