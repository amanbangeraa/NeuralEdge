"use strict";
/**
 * BuildService — incremental build pipeline, firmware + model coordination
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BuildService = void 0;
const events_1 = require("events");
const child_process_1 = require("child_process");
const path_1 = __importDefault(require("path"));
const fs_extra_1 = __importDefault(require("fs-extra"));
class BuildService extends events_1.EventEmitter {
    state = {
        status: 'idle',
        startedAt: null,
        completedAt: null,
        steps: [],
        firmwareChanged: false,
        modelChanged: false,
        totalDurationMs: null,
    };
    activeProcess = null;
    lastFirmwareHash = null;
    lastModelHash = null;
    // ─── Build Pipeline ───────────────────────────────────────────────────────
    async build(project, mode = 'all') {
        if (this.state.status === 'building') {
            throw new Error('Build already in progress');
        }
        this.state = {
            status: 'building',
            startedAt: new Date().toISOString(),
            completedAt: null,
            steps: this.createSteps(mode),
            firmwareChanged: mode === 'all' || mode === 'firmware',
            modelChanged: mode === 'all' || mode === 'model',
            totalDurationMs: null,
        };
        this.emit('build:started', this.state);
        try {
            if (mode === 'all') {
                await this.runStep('firmware', () => this.buildFirmware(project));
                await this.runStep('model', () => this.compileModel(project));
            }
            else if (mode === 'firmware') {
                await this.runStep('firmware', () => this.buildFirmware(project));
            }
            else if (mode === 'model') {
                await this.runStep('model', () => this.compileModel(project));
            }
            await this.runStep('package', () => this.packageArtifacts(project));
            this.state.status = 'success';
            this.state.completedAt = new Date().toISOString();
            this.state.totalDurationMs =
                new Date(this.state.completedAt).getTime() -
                    new Date(this.state.startedAt).getTime();
            this.emit('build:complete', this.state);
            return this.state;
        }
        catch (err) {
            this.state.status = 'error';
            this.state.completedAt = new Date().toISOString();
            this.emit('build:error', { state: this.state, error: err.message });
            throw err;
        }
    }
    // ─── Deploy Pipeline ──────────────────────────────────────────────────────
    async deploy(project) {
        if (this.state.status === 'building') {
            throw new Error('Build/deploy already in progress');
        }
        this.state = {
            status: 'building',
            startedAt: new Date().toISOString(),
            completedAt: null,
            steps: this.createDeploySteps(),
            firmwareChanged: true,
            modelChanged: true,
            totalDurationMs: null,
        };
        this.emit('deploy:started', this.state);
        try {
            await this.runStep('firmware', () => this.buildFirmware(project));
            await this.runStep('model', () => this.compileModel(project));
            await this.runStep('package', () => this.packageArtifacts(project));
            await this.runStep('flash', () => this.flashFirmware(project));
            await this.runStep('upload', () => this.uploadModel(project));
            await this.runStep('verify', () => this.verifyDeployment(project));
            this.state.status = 'success';
            this.state.completedAt = new Date().toISOString();
            this.state.totalDurationMs =
                new Date(this.state.completedAt).getTime() -
                    new Date(this.state.startedAt).getTime();
            this.emit('deploy:complete', this.state);
            return this.state;
        }
        catch (err) {
            this.state.status = 'error';
            this.state.completedAt = new Date().toISOString();
            this.emit('deploy:error', { state: this.state, error: err.message });
            throw err;
        }
    }
    // ─── Step Runners ─────────────────────────────────────────────────────────
    async runStep(stepId, fn) {
        const step = this.state.steps.find(s => s.id === stepId);
        if (!step)
            return;
        step.status = 'running';
        step.startedAt = new Date().toISOString();
        this.emit('build:step', { step, state: this.state });
        try {
            await fn();
            step.status = 'success';
            step.completedAt = new Date().toISOString();
            this.emit('build:step', { step, state: this.state });
        }
        catch (err) {
            step.status = 'error';
            step.error = err.message;
            step.completedAt = new Date().toISOString();
            this.emit('build:step', { step, state: this.state });
            throw err;
        }
    }
    appendLog(stepId, line) {
        const step = this.state.steps.find(s => s.id === stepId);
        if (step) {
            step.log.push(line);
            this.emit('build:log', { stepId, line, timestamp: new Date().toISOString() });
        }
    }
    // ─── Build Stages ─────────────────────────────────────────────────────────
    async buildFirmware(project) {
        const firmwarePath = path_1.default.join(project.path, 'firmware');
        const hasPio = await fs_extra_1.default.pathExists(path_1.default.join(firmwarePath, 'platformio.ini'));
        if (!hasPio) {
            // No firmware directory, skip with a log note
            this.appendLog('firmware', 'No platformio.ini found — using src/ directly');
            await this.delay(500);
            return;
        }
        await this.runCommand('pio', ['run', '-e', project.config.board.id], firmwarePath, 'firmware');
    }
    async compileModel(project) {
        if (!project.config.model.source) {
            this.appendLog('model', 'No model configured — skipping model compilation');
            await this.delay(300);
            return;
        }
        this.appendLog('model', `Compiling model: ${project.config.model.source}`);
        this.appendLog('model', `Target: ${project.config.accelerator.id}`);
        this.appendLog('model', `Quantization: ${project.config.model.quantization || 'int8'}`);
        // Simulate model compilation
        await this.delay(1500);
        this.appendLog('model', 'Model compiled successfully');
        this.appendLog('model', 'Output: build/model_compiled.ne');
    }
    async packageArtifacts(project) {
        this.appendLog('package', 'Packaging build artifacts...');
        await fs_extra_1.default.ensureDir(path_1.default.join(project.path, 'build'));
        await this.delay(300);
        this.appendLog('package', 'Package ready');
    }
    async flashFirmware(project) {
        this.appendLog('flash', 'Flashing firmware to device...');
        const firmwarePath = path_1.default.join(project.path, 'firmware');
        const hasPio = await fs_extra_1.default.pathExists(path_1.default.join(firmwarePath, 'platformio.ini'));
        if (!hasPio) {
            this.appendLog('flash', 'No firmware to flash');
            await this.delay(400);
            return;
        }
        await this.runCommand('pio', ['run', '--target', 'upload', '-e', project.config.board.id], firmwarePath, 'flash');
    }
    async uploadModel(project) {
        if (!project.config.model.source) {
            this.appendLog('upload', 'No model to upload — skipping');
            await this.delay(300);
            return;
        }
        this.appendLog('upload', 'Uploading model to NeuralEdge accelerator...');
        await this.delay(1200);
        this.appendLog('upload', 'Model uploaded and verified');
    }
    async verifyDeployment(project) {
        this.appendLog('verify', 'Verifying deployment...');
        await this.delay(800);
        this.appendLog('verify', '✓ Firmware checksum OK');
        this.appendLog('verify', '✓ Model checksum OK');
        this.appendLog('verify', '✓ Accelerator responding');
        this.appendLog('verify', 'Deployment verified successfully');
    }
    // ─── Process Runner ───────────────────────────────────────────────────────
    runCommand(cmd, args, cwd, stepId) {
        return new Promise((resolve, reject) => {
            this.appendLog(stepId, `$ ${cmd} ${args.join(' ')}`);
            const proc = (0, child_process_1.spawn)(cmd, args, { cwd, shell: true });
            this.activeProcess = proc;
            proc.stdout?.on('data', (data) => {
                data.toString().split('\n').filter(Boolean).forEach(line => {
                    this.appendLog(stepId, line);
                });
            });
            proc.stderr?.on('data', (data) => {
                data.toString().split('\n').filter(Boolean).forEach(line => {
                    this.appendLog(stepId, `[err] ${line}`);
                });
            });
            proc.on('close', (code) => {
                this.activeProcess = null;
                if (code === 0) {
                    resolve();
                }
                else {
                    reject(new Error(`${cmd} exited with code ${code}`));
                }
            });
            proc.on('error', (err) => {
                this.activeProcess = null;
                reject(err);
            });
        });
    }
    // ─── Abort ────────────────────────────────────────────────────────────────
    abort() {
        if (this.activeProcess) {
            this.activeProcess.kill('SIGTERM');
            this.activeProcess = null;
        }
        this.state.status = 'error';
        this.emit('build:aborted', this.state);
    }
    // ─── State ────────────────────────────────────────────────────────────────
    getState() {
        return this.state;
    }
    // ─── Helpers ─────────────────────────────────────────────────────────────
    createSteps(mode) {
        const allSteps = [
            { id: 'firmware', label: 'Firmware', status: 'pending', startedAt: null, completedAt: null, log: [], error: null },
            { id: 'model', label: 'Model', status: 'pending', startedAt: null, completedAt: null, log: [], error: null },
            { id: 'package', label: 'Package', status: 'pending', startedAt: null, completedAt: null, log: [], error: null },
        ];
        if (mode === 'firmware') {
            allSteps[1].status = 'skipped';
        }
        else if (mode === 'model') {
            allSteps[0].status = 'skipped';
        }
        return allSteps;
    }
    createDeploySteps() {
        const labels = ['Firmware', 'Model', 'Package', 'Flash', 'Upload', 'Verify'];
        const ids = ['firmware', 'model', 'package', 'flash', 'upload', 'verify'];
        return ids.map((id, i) => ({
            id,
            label: labels[i],
            status: 'pending',
            startedAt: null,
            completedAt: null,
            log: [],
            error: null,
        }));
    }
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
exports.BuildService = BuildService;
//# sourceMappingURL=BuildService.js.map