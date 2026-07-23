/**
 * ToolchainValidator Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import { ToolchainEnvironment } from './ToolchainEnvironment';
import { ValidationResult } from './ToolchainProvider';

export class ToolchainValidator {
  public static async validateExecutable(
    executablePath: string | null,
    versionArgs: string[] = ['--version'],
    expectedPattern?: RegExp
  ): Promise<ValidationResult> {
    if (!executablePath) {
      return {
        valid: false,
        version: null,
        error: 'Executable path is not resolved or binary does not exist.',
      };
    }

    try {
      const res = await ToolchainEnvironment.executeCommand(executablePath, versionArgs);
      const combinedOutput = `${res.stdout}\n${res.stderr}`.trim();

      if (res.code !== 0 && !combinedOutput) {
        return {
          valid: false,
          version: null,
          error: `Executable exit code ${res.code}: ${res.stderr || 'No output produced'}`,
        };
      }

      let version = ToolchainEnvironment.extractVersion(combinedOutput);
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
    } catch (err: any) {
      return {
        valid: false,
        version: null,
        error: `Validation command execution failed: ${err.message}`,
      };
    }
  }
}
