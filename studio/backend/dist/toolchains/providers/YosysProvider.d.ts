/**
 * YosysProvider Implementation
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { BaseProvider } from './BaseProvider';
export declare class YosysProvider extends BaseProvider {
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
    };
}
//# sourceMappingURL=YosysProvider.d.ts.map