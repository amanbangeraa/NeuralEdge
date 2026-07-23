/**
 * BaseProvider Abstract Class
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { IToolchainProvider, Platform, ToolchainEnvironmentVars, ToolchainInfo, ValidationResult } from '../ToolchainProvider';
export declare abstract class BaseProvider implements IToolchainProvider {
    abstract id(): string;
    abstract displayName(): string;
    abstract description(): string;
    abstract category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';
    abstract primaryExecutableName(): string;
    supportedPlatforms(): Platform[];
    defaultExecutable(): string | null;
    environment(): ToolchainEnvironmentVars;
    validate(): Promise<ValidationResult>;
    version(): Promise<string | null>;
    detect(): Promise<ToolchainInfo>;
    install(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo>;
    update(onProgress?: (progress: number, stage: string) => void): Promise<ToolchainInfo>;
    uninstall(): Promise<boolean>;
    protected packageMap(): {
        linuxApt?: string;
        linuxDnf?: string;
        linuxPacman?: string;
        macBrew?: string;
        winWinget?: string;
        winChoco?: string;
        pipPackage?: string;
    };
}
//# sourceMappingURL=BaseProvider.d.ts.map