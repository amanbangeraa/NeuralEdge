/**
 * ModelService — model import, compile, optimize, benchmark, deploy
 */

import { EventEmitter } from 'events';
import path from 'path';
import fs from 'fs-extra';
import { v4 as uuidv4 } from 'uuid';
import {
  ModelInfo,
  ModelFormat,
  ModelStatus,
  CompileOptions,
  BenchmarkResult,
  ModelTensor,
} from '../types';

export class ModelService extends EventEmitter {
  private models: Map<string, ModelInfo> = new Map();

  // ─── Import ───────────────────────────────────────────────────────────────

  async importModel(filePath: string, projectModelsDir: string): Promise<ModelInfo> {
    if (!await fs.pathExists(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const ext = path.extname(filePath).toLowerCase().replace('.', '');
    const format = this.detectFormat(ext);
    const stat = await fs.stat(filePath);
    const name = path.basename(filePath);

    // Copy to project models dir
    await fs.ensureDir(projectModelsDir);
    const destPath = path.join(projectModelsDir, name);
    await fs.copy(filePath, destPath);

    // Parse model metadata
    const { inputTensors, outputTensors } = await this.parseModelMetadata(destPath, format);

    const model: ModelInfo = {
      id: uuidv4(),
      name,
      format,
      sourcePath: destPath,
      compiledPath: null,
      status: 'imported',
      inputTensors,
      outputTensors,
      fileSizeBytes: stat.size,
      compiledSizeBytes: null,
      estimatedLatencyMs: null,
      estimatedFps: null,
      estimatedFpgaUtil: null,
      quantization: this.detectQuantization(name),
      backend: null,
      deployed: false,
      createdAt: new Date().toISOString(),
      benchmarkResults: null,
    };

    // Estimate performance without compilation
    model.estimatedLatencyMs = this.estimateLatency(model);
    model.estimatedFps = model.estimatedLatencyMs
      ? Math.round(1000 / model.estimatedLatencyMs)
      : null;
    model.estimatedFpgaUtil = this.estimateFpgaUtil(model);

    this.models.set(model.id, model);
    this.emit('model:imported', model);

    return model;
  }

  // ─── Compile ──────────────────────────────────────────────────────────────

  async compileModel(options: CompileOptions): Promise<ModelInfo> {
    const model = this.models.get(options.modelId);
    if (!model) throw new Error(`Model not found: ${options.modelId}`);

    model.status = 'compiling';
    this.emit('model:compile:started', model);

    try {
      // Simulate compilation pipeline with progress events
      await this.simulateCompilation(model, options);

      const compiledPath = model.sourcePath.replace(/\.[^.]+$/, '_compiled.ne');
      model.compiledPath = compiledPath;
      model.compiledSizeBytes = Math.round(model.fileSizeBytes * 0.72);
      model.quantization = options.quantization;
      model.backend = options.targetAccelerator;
      model.status = 'compiled';

      // Update estimates post-compilation
      model.estimatedLatencyMs = this.estimateLatency(model, options.optimization);
      model.estimatedFps = Math.round(1000 / model.estimatedLatencyMs);
      model.estimatedFpgaUtil = this.estimateFpgaUtil(model);

      this.models.set(model.id, model);
      this.emit('model:compile:complete', model);

      return model;
    } catch (err: any) {
      model.status = 'error';
      this.emit('model:compile:error', { model, error: err.message });
      throw err;
    }
  }

  private async simulateCompilation(model: ModelInfo, options: CompileOptions): Promise<void> {
    const stages = [
      { msg: 'Parsing model graph...', progress: 10 },
      { msg: 'Validating operators...', progress: 20 },
      { msg: `Applying ${options.quantization} quantization...`, progress: 40 },
      { msg: 'Optimizing layer fusion...', progress: 55 },
      { msg: 'Generating NPU instruction set...', progress: 70 },
      { msg: 'Allocating BRAM resources...', progress: 82 },
      { msg: 'Writing .ne binary...', progress: 92 },
      { msg: 'Compilation complete', progress: 100 },
    ];

    for (const stage of stages) {
      await this.delay(300 + Math.random() * 400);
      this.emit('model:compile:progress', {
        modelId: model.id,
        progress: stage.progress,
        message: stage.msg,
      });
    }
  }

  // ─── Optimize ─────────────────────────────────────────────────────────────

  async optimizeModel(modelId: string, profile: 'speed' | 'balanced' | 'size'): Promise<ModelInfo> {
    const model = this.models.get(modelId);
    if (!model) throw new Error('Model not found');

    model.status = 'optimizing';
    this.emit('model:optimizing', model);

    await this.delay(2000);

    const multipliers = { speed: 0.85, balanced: 0.92, size: 1.1 };
    model.estimatedLatencyMs = Math.round((model.estimatedLatencyMs || 20) * multipliers[profile]);
    model.estimatedFps = Math.round(1000 / model.estimatedLatencyMs);
    model.compiledSizeBytes = Math.round((model.compiledSizeBytes || model.fileSizeBytes) * (profile === 'size' ? 0.7 : 0.95));
    model.status = 'compiled';

    this.models.set(model.id, model);
    this.emit('model:optimized', model);
    return model;
  }

  // ─── Benchmark ────────────────────────────────────────────────────────────

  async benchmarkModel(modelId: string): Promise<BenchmarkResult> {
    const model = this.models.get(modelId);
    if (!model) throw new Error('Model not found');

    model.status = 'benchmarking';
    this.emit('model:benchmarking', model);

    await this.delay(3000);

    const result: BenchmarkResult = {
      latencyMs: model.estimatedLatencyMs || 20,
      fps: model.estimatedFps || 50,
      fpgaUtil: model.estimatedFpgaUtil || 65,
      bramUtil: 50 + Math.random() * 20,
      dspUtil: 45 + Math.random() * 20,
      memoryBytes: 45000 + Math.floor(Math.random() * 10000),
      timestamp: new Date().toISOString(),
    };

    model.benchmarkResults = result;
    model.status = 'compiled';

    this.models.set(model.id, model);
    this.emit('model:benchmarked', { model, result });
    return result;
  }

  // ─── Deploy ───────────────────────────────────────────────────────────────

  async deployModel(modelId: string): Promise<ModelInfo> {
    const model = this.models.get(modelId);
    if (!model) throw new Error('Model not found');
    if (model.status !== 'compiled') throw new Error('Model must be compiled before deploying');

    model.status = 'deploying';
    this.emit('model:deploying', model);

    await this.delay(1500);

    model.deployed = true;
    model.status = 'deployed';

    this.models.set(model.id, model);
    this.emit('model:deployed', model);
    return model;
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  getModels(): ModelInfo[] {
    return Array.from(this.models.values());
  }

  getModel(id: string): ModelInfo | undefined {
    return this.models.get(id);
  }

  deleteModel(id: string): boolean {
    const model = this.models.get(id);
    if (!model) return false;
    fs.remove(model.sourcePath).catch(() => {});
    if (model.compiledPath) fs.remove(model.compiledPath).catch(() => {});
    this.models.delete(id);
    this.emit('model:deleted', { id });
    return true;
  }

  // ─── Metadata Parsing ─────────────────────────────────────────────────────

  private async parseModelMetadata(
    filePath: string,
    format: ModelFormat
  ): Promise<{ inputTensors: ModelTensor[]; outputTensors: ModelTensor[] }> {
    // In production this would read the flatbuffer/protobuf
    // For now, return plausible defaults based on filename patterns
    const name = path.basename(filePath).toLowerCase();

    if (name.includes('yolo') || name.includes('detect')) {
      return {
        inputTensors: [{ name: 'input', shape: [1, 96, 96, 3], dtype: 'uint8' }],
        outputTensors: [{ name: 'output', shape: [1, 10, 6], dtype: 'float32' }],
      };
    }

    if (name.includes('face')) {
      return {
        inputTensors: [{ name: 'input', shape: [1, 64, 64, 3], dtype: 'uint8' }],
        outputTensors: [{ name: 'embeddings', shape: [1, 128], dtype: 'float32' }],
      };
    }

    if (name.includes('mnist') || name.includes('mlp')) {
      return {
        inputTensors: [{ name: 'input', shape: [1, 784], dtype: 'float32' }],
        outputTensors: [{ name: 'logits', shape: [1, 10], dtype: 'float32' }],
      };
    }

    // Default
    return {
      inputTensors: [{ name: 'input', shape: [1, 224, 224, 3], dtype: 'uint8' }],
      outputTensors: [{ name: 'output', shape: [1, 1000], dtype: 'float32' }],
    };
  }

  private detectFormat(ext: string): ModelFormat {
    const map: Record<string, ModelFormat> = {
      tflite: 'tflite',
      onnx: 'onnx',
      pb: 'tensorflow',
      pt: 'pytorch',
      pth: 'pytorch',
    };
    return map[ext] || 'onnx';
  }

  private detectQuantization(name: string): 'int8' | 'fp16' | 'fp32' | 'mixed' | null {
    if (name.includes('int8') || name.includes('quant')) return 'int8';
    if (name.includes('fp16') || name.includes('half')) return 'fp16';
    if (name.includes('fp32') || name.includes('float')) return 'fp32';
    return null;
  }

  private estimateLatency(model: ModelInfo, optimization?: string): number {
    const baseLatency = model.fileSizeBytes / 100000 * 15;
    const mult = optimization === 'speed' ? 0.8 : optimization === 'size' ? 1.1 : 1.0;
    return Math.max(5, Math.round(baseLatency * mult * 10) / 10);
  }

  private estimateFpgaUtil(model: ModelInfo): number {
    const base = (model.fileSizeBytes / 1000000) * 40;
    return Math.min(95, Math.max(20, Math.round(base)));
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
