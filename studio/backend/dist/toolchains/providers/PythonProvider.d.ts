/**
 * PythonProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { BaseProvider } from './BaseProvider';
import { ToolchainEnvironmentVars } from '../ToolchainProvider';
export declare class PythonProvider extends BaseProvider {
    id(): string;
    displayName(): string;
    description(): string;
    category(): 'languages' | 'embedded' | 'fpga' | 'build_tools';
    primaryExecutableName(): string;
    protected packageMap(): {
        linuxApt: string;
        linuxDnf: string;
        linuxPacman: string;
        macBrew: string;
        winWinget: string;
        winChoco: string;
    };
    environment(): ToolchainEnvironmentVars;
}
//# sourceMappingURL=PythonProvider.d.ts.map