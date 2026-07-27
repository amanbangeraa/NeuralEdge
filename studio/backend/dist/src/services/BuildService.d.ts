/**
 * BuildService — incremental build pipeline, firmware + model coordination
 */
import { EventEmitter } from 'events';
import { BuildState, Project } from '../types';
export declare class BuildService extends EventEmitter {
    private state;
    private activeProcess;
    private lastFirmwareHash;
    private lastModelHash;
    build(project: Project, mode?: 'all' | 'firmware' | 'model'): Promise<BuildState>;
    deploy(project: Project): Promise<BuildState>;
    private runStep;
    private appendLog;
    private buildFirmware;
    private compileModel;
    private packageArtifacts;
    private flashFirmware;
    private uploadModel;
    private verifyDeployment;
    private runCommand;
    abort(): void;
    getState(): BuildState;
    private createSteps;
    private createDeploySteps;
    private delay;
    private commandExists;
}
//# sourceMappingURL=BuildService.d.ts.map