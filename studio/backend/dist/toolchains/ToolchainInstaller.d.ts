/**
 * ToolchainInstaller Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
export declare class ToolchainInstaller {
    static executePackageManagerInstall(packageNameMap: {
        linuxApt?: string;
        linuxDnf?: string;
        linuxPacman?: string;
        macBrew?: string;
        winWinget?: string;
        winChoco?: string;
        pipPackage?: string;
    }, onProgress?: (progress: number, stage: string) => void): Promise<boolean>;
    static executeShellScript(command: string, onProgress?: (progress: number, stage: string) => void): Promise<boolean>;
    private static hasCommand;
}
//# sourceMappingURL=ToolchainInstaller.d.ts.map