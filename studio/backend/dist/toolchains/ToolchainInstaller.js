"use strict";
/**
 * ToolchainInstaller Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainInstaller = void 0;
const child_process_1 = require("child_process");
const ToolchainEnvironment_1 = require("./ToolchainEnvironment");
class ToolchainInstaller {
    static async executePackageManagerInstall(packageNameMap, onProgress) {
        const platform = ToolchainEnvironment_1.ToolchainEnvironment.getPlatform();
        onProgress?.(10, 'Selecting optimal package manager for operating system...');
        let cmd = null;
        if (platform === 'linux') {
            if (await ToolchainInstaller.hasCommand('apt-get') && packageNameMap.linuxApt) {
                cmd = `sudo apt-get update -qq && sudo apt-get install -y ${packageNameMap.linuxApt}`;
            }
            else if (await ToolchainInstaller.hasCommand('dnf') && packageNameMap.linuxDnf) {
                cmd = `sudo dnf install -y ${packageNameMap.linuxDnf}`;
            }
            else if (await ToolchainInstaller.hasCommand('pacman') && packageNameMap.linuxPacman) {
                cmd = `sudo pacman -S --noconfirm ${packageNameMap.linuxPacman}`;
            }
            else if (await ToolchainInstaller.hasCommand('pip3') && packageNameMap.pipPackage) {
                cmd = `pip3 install --user ${packageNameMap.pipPackage}`;
            }
        }
        else if (platform === 'darwin') {
            if (await ToolchainInstaller.hasCommand('brew') && packageNameMap.macBrew) {
                cmd = `brew install ${packageNameMap.macBrew}`;
            }
            else if (await ToolchainInstaller.hasCommand('pip3') && packageNameMap.pipPackage) {
                cmd = `pip3 install --user ${packageNameMap.pipPackage}`;
            }
        }
        else if (platform === 'win32') {
            if (await ToolchainInstaller.hasCommand('winget') && packageNameMap.winWinget) {
                cmd = `winget install --id ${packageNameMap.winWinget} --accept-source-agreements --accept-package-agreements`;
            }
            else if (await ToolchainInstaller.hasCommand('choco') && packageNameMap.winChoco) {
                cmd = `choco install ${packageNameMap.winChoco} -y`;
            }
            else if (await ToolchainInstaller.hasCommand('pip') && packageNameMap.pipPackage) {
                cmd = `pip install --user ${packageNameMap.pipPackage}`;
            }
        }
        if (!cmd) {
            throw new Error(`No compatible package manager found on ${platform} for this toolchain.`);
        }
        onProgress?.(30, `Executing installation command: ${cmd}`);
        return new Promise((resolve, reject) => {
            const proc = (0, child_process_1.exec)(cmd, { env: process.env }, (error, stdout, stderr) => {
                if (error) {
                    return reject(new Error(`Installation failed: ${stderr || error.message}`));
                }
                onProgress?.(95, 'Package manager completed installation sequence.');
                resolve(true);
            });
            // Stream progress logging
            proc.stdout?.on('data', (data) => {
                const line = data.toString().trim();
                if (line) {
                    onProgress?.(60, line.substring(0, 80));
                }
            });
        });
    }
    static async executeShellScript(command, onProgress) {
        onProgress?.(20, 'Executing custom toolchain installer script...');
        return new Promise((resolve, reject) => {
            const proc = (0, child_process_1.exec)(command, { env: process.env }, (error, stdout, stderr) => {
                if (error) {
                    return reject(new Error(`Script execution failed: ${stderr || error.message}`));
                }
                onProgress?.(95, 'Installer script completed successfully.');
                resolve(true);
            });
            proc.stdout?.on('data', (data) => {
                const line = data.toString().trim();
                if (line) {
                    onProgress?.(50, line.substring(0, 80));
                }
            });
        });
    }
    static async hasCommand(cmd) {
        const checkCmd = process.platform === 'win32' ? `where ${cmd}` : `which ${cmd}`;
        return new Promise((resolve) => {
            (0, child_process_1.exec)(checkCmd, (err) => {
                resolve(!err);
            });
        });
    }
}
exports.ToolchainInstaller = ToolchainInstaller;
//# sourceMappingURL=ToolchainInstaller.js.map