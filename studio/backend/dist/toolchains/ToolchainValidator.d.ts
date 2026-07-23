/**
 * ToolchainValidator Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
import { ValidationResult } from './ToolchainProvider';
export declare class ToolchainValidator {
    static validateExecutable(executablePath: string | null, versionArgs?: string[], expectedPattern?: RegExp): Promise<ValidationResult>;
}
//# sourceMappingURL=ToolchainValidator.d.ts.map