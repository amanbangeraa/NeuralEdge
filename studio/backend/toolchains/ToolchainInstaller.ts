/**
 * ToolchainInstaller Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { exec } from 'child_process';
import * as path from 'path';
import { ToolchainEnvironment } from './ToolchainEnvironment';

export class ToolchainInstaller {
  public static async executePackageManagerInstall(
    packageNameMap: {
      linuxApt?: string;
      linuxDnf?: string;
      linuxPacman?: string;
      macBrew?: string;
      winWinget?: string;
      winChoco?: string;
      pipPackage?: string;
    },
    onProgress?: (progress: number, stage: string) => void
  ): Promise<boolean> {
    const platform = ToolchainEnvironment.getPlatform();
    onProgress?.(10, 'Selecting optimal package manager for operating system...');

    let cmd: string | null = null;

    if (platform === 'linux') {
      if (await ToolchainInstaller.hasCommand('apt-get') && packageNameMap.linuxApt) {
        cmd = `sudo apt-get update -qq && sudo apt-get install -y ${packageNameMap.linuxApt}`;
      } else if (await ToolchainInstaller.hasCommand('dnf') && packageNameMap.linuxDnf) {
        cmd = `sudo dnf install -y ${packageNameMap.linuxDnf}`;
      } else if (await ToolchainInstaller.hasCommand('pacman') && packageNameMap.linuxPacman) {
        cmd = `sudo pacman -S --noconfirm ${packageNameMap.linuxPacman}`;
      } else if (await ToolchainInstaller.hasCommand('pip3') && packageNameMap.pipPackage) {
        cmd = `pip3 install --user ${packageNameMap.pipPackage}`;
      }
    } else if (platform === 'darwin') {
      if (await ToolchainInstaller.hasCommand('brew') && packageNameMap.macBrew) {
        cmd = `brew install ${packageNameMap.macBrew}`;
      } else if (await ToolchainInstaller.hasCommand('pip3') && packageNameMap.pipPackage) {
        cmd = `pip3 install --user ${packageNameMap.pipPackage}`;
      }
    } else if (platform === 'win32') {
      if (await ToolchainInstaller.hasCommand('winget') && packageNameMap.winWinget) {
        cmd = `winget install --id ${packageNameMap.winWinget} --accept-source-agreements --accept-package-agreements`;
      } else if (await ToolchainInstaller.hasCommand('choco') && packageNameMap.winChoco) {
        cmd = `choco install ${packageNameMap.winChoco} -y`;
      } else if (await ToolchainInstaller.hasCommand('pip') && packageNameMap.pipPackage) {
        cmd = `pip install --user ${packageNameMap.pipPackage}`;
      }
    }

    if (!cmd) {
      throw new Error(`No compatible package manager found on ${platform} for this toolchain.`);
    }

    onProgress?.(30, `Executing installation command: ${cmd}`);

    return new Promise((resolve, reject) => {
      const proc = exec(cmd, { env: process.env }, (error, stdout, stderr) => {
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

  public static async executeShellScript(
    command: string,
    onProgress?: (progress: number, stage: string) => void
  ): Promise<boolean> {
    onProgress?.(20, 'Executing custom toolchain installer script...');
    return new Promise((resolve, reject) => {
      const proc = exec(command, { env: process.env }, (error, stdout, stderr) => {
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

  private static async hasCommand(cmd: string): Promise<boolean> {
    const checkCmd = process.platform === 'win32' ? `where ${cmd}` : `which ${cmd}`;
    return new Promise((resolve) => {
      exec(checkCmd, (err) => {
        resolve(!err);
      });
    });
  }
}
