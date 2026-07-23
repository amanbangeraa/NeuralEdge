/**
 * ModelService — model import, compile, optimize, benchmark, deploy
 */
import { EventEmitter } from 'events';
import { ModelInfo, CompileOptions, BenchmarkResult } from '../types';
export declare class ModelService extends EventEmitter {
    private models;
    importModel(filePath: string, projectModelsDir: string): Promise<ModelInfo>;
    compileModel(options: CompileOptions): Promise<ModelInfo>;
    private simulateCompilation;
    optimizeModel(modelId: string, profile: 'speed' | 'balanced' | 'size'): Promise<ModelInfo>;
    benchmarkModel(modelId: string): Promise<BenchmarkResult>;
    deployModel(modelId: string): Promise<ModelInfo>;
    getModels(): ModelInfo[];
    getModel(id: string): ModelInfo | undefined;
    deleteModel(id: string): boolean;
    private parseModelMetadata;
    private detectFormat;
    private detectQuantization;
    private estimateLatency;
    private estimateFpgaUtil;
    private delay;
}
//# sourceMappingURL=ModelService.d.ts.map