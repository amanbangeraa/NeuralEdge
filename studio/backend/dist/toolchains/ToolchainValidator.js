"use strict";
/**
 * ToolchainValidator Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainValidator = void 0;
const ToolchainEnvironment_1 = require("./ToolchainEnvironment");
class ToolchainValidator {
    static async validateExecutable(executablePath, versionArgs = ['--version'], expectedPattern) {
        if (!executablePath) {
            return {
                valid: false,
                version: null,
                error: 'Executable path is not resolved or binary does not exist.',
            };
        }
        try {
            const res = await ToolchainEnvironment_1.ToolchainEnvironment.executeCommand(executablePath, versionArgs);
            const combinedOutput = `${res.stdout}\n${res.stderr}`.trim();
            if (res.code !== 0 && !combinedOutput) {
                return {
                    valid: false,
                    version: null,
                    error: `Executable exit code ${res.code}: ${res.stderr || 'No output produced'}`,
                };
            }
            let version = ToolchainEnvironment_1.ToolchainEnvironment.extractVersion(combinedOutput);
            if (expectedPattern) {
                const match = combinedOutput.match(expectedPattern);
                if (match && match[1]) {
                    version = match[1];
                }
            }
            return {
                valid: true,
                version: version || 'Installed (version unknown)',
            };
        }
        catch (err) {
            return {
                valid: false,
                version: null,
                error: `Validation command execution failed: ${err.message}`,
            };
        }
    }
}
exports.ToolchainValidator = ToolchainValidator;
//# sourceMappingURL=ToolchainValidator.js.map