/**
 * NeuralEdge Studio — Shared Type Definitions
 */

// ─── Project ────────────────────────────────────────────────────────────────

export type ProjectType =
  | 'object_detection'
  | 'face_recognition'
  | 'gesture_recognition'
  | 'keyword_spotting'
  | 'industrial_monitoring'
  | 'vision'
  | 'thermal_webui'
  | 'blank';

export type ProjectLanguage = 'cpp' | 'python' | 'rust';
export type ProjectFramework = 'arduino' | 'esp-idf' | 'zephyr' | 'bare-metal';

export interface ProjectConfig {
  project: {
    name: string;
    version: string;
    type: ProjectType;
    language: ProjectLanguage;
    description?: string;
    created: string;
    modified: string;
  };
  board: {
    id: string;
    displayName: string;
    framework: ProjectFramework;
    uploadPort: string | null;
    buildFlags: string[];
  };
  accelerator: {
    id: string;
    displayName: string;
    backend: 'fpga_offload' | 'tflite_micro' | 'onnx_runtime' | 'none';
    connection: 'spi' | 'uart' | 'usb' | 'none';
  };
  model: {
    source: string | null;
    compiled: string | null;
    format: 'tflite' | 'onnx' | 'tensorflow' | null;
    quantization: 'int8' | 'fp16' | 'fp32' | null;
  };
  build: {
    flags: string[];
    optimization: 'speed' | 'balanced' | 'size';
    incremental: boolean;
  };
  toolchains: Record<string, string>;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  config: ProjectConfig;
  lastOpened: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  type: ProjectType;
  lastOpened: string;
  hasDevice: boolean;
  hasModel: boolean;
}

// ─── Device ──────────────────────────────────────────────────────────────────

export type DeviceStatus = 'connected' | 'disconnected' | 'flashing' | 'uploading' | 'error';
export type AcceleratorStatus = 'nominal' | 'warning' | 'error' | 'not_detected' | 'busy';

export interface MCUDevice {
  id: string;
  displayName: string;
  board: string;
  port: string;
  baudRate: number;
  firmwareVersion: string | null;
  status: DeviceStatus;
  ramUsed: number;
  ramTotal: number;
  flashUsed: number;
  flashTotal: number;
  wifiConnected: boolean;
  wifiIp: string | null;
  wifiSsid: string | null;
  lastSeen: string;
}

export interface AcceleratorDevice {
  id: string;
  displayName: string;
  linkType: 'spi' | 'uart' | 'usb';
  linkSpeed: number;
  runtimeVersion: string | null;
  status: AcceleratorStatus;
  clockMhz: number;
  temperatureC: number | null;
  dspUsage: number;
  bramUsage: number;
  currentModel: string | null;
  health: string;
}

export interface ConnectedDevices {
  mcu: MCUDevice | null;
  accelerator: AcceleratorDevice | null;
}

// ─── Model ───────────────────────────────────────────────────────────────────

export type ModelFormat = 'tflite' | 'onnx' | 'tensorflow' | 'pytorch';
export type ModelStatus =
  | 'imported'
  | 'compiling'
  | 'compiled'
  | 'optimizing'
  | 'benchmarking'
  | 'deploying'
  | 'deployed'
  | 'error';

export interface ModelTensor {
  name: string;
  shape: number[];
  dtype: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  format: ModelFormat;
  sourcePath: string;
  compiledPath: string | null;
  status: ModelStatus;
  inputTensors: ModelTensor[];
  outputTensors: ModelTensor[];
  fileSizeBytes: number;
  compiledSizeBytes: number | null;
  estimatedLatencyMs: number | null;
  estimatedFps: number | null;
  estimatedFpgaUtil: number | null;
  quantization: 'int8' | 'fp16' | 'fp32' | 'mixed' | null;
  backend: string | null;
  deployed: boolean;
  createdAt: string;
  benchmarkResults: BenchmarkResult | null;
}

export interface BenchmarkResult {
  latencyMs: number | null;
  fps: number | null;
  fpgaUtil: number | null;
  bramUtil: number | null;
  dspUtil: number | null;
  memoryBytes: number;
  timestamp: string;
}

export interface CompileOptions {
  modelId: string;
  targetAccelerator: string;
  quantization: 'int8' | 'fp16' | 'fp32';
  optimization: 'speed' | 'balanced' | 'size';
}

// ─── Build ───────────────────────────────────────────────────────────────────

export type BuildStepStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped';

export interface BuildStep {
  id: string;
  label: string;
  status: BuildStepStatus;
  startedAt: string | null;
  completedAt: string | null;
  log: string[];
  error: string | null;
}

export type BuildStatus = 'idle' | 'building' | 'success' | 'error';

export interface BuildState {
  status: BuildStatus;
  startedAt: string | null;
  completedAt: string | null;
  steps: BuildStep[];
  firmwareChanged: boolean;
  modelChanged: boolean;
  totalDurationMs: number | null;
}

// ─── Profiler ────────────────────────────────────────────────────────────────

export interface ProfilerMetrics {
  fps: number;
  inferenceLatencyMs: number;
  cpuUsage: number;
  fpgaUtil: number;
  bramUtil: number;
  dspUtil: number;
  uartTransferMs: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  stackUsedBytes: number;
  stackTotalBytes: number;
  timestamp: string;
}

export interface LayerTiming {
  layerName: string;
  opType: string;
  durationMs: number;
  percentage: number;
}

export interface ProfilerSnapshot {
  metrics: ProfilerMetrics;
  layerTimings: LayerTiming[];
  sessionId: string;
}

// ─── Training ────────────────────────────────────────────────────────────────

export type TrainingStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';

export interface TrainingConfig {
  modelName: string;
  datasetPath: string;
  epochs: number;
  batchSize: number;
  learningRate: number;
  architecture: string;
  outputPath: string;
}

export interface TrainingProgress {
  status: TrainingStatus;
  currentEpoch: number;
  totalEpochs: number;
  trainLoss: number;
  trainAccuracy: number;
  valLoss: number;
  valAccuracy: number;
  elapsedSeconds: number;
  estimatedRemainingSeconds: number;
  history: EpochRecord[];
}

export interface EpochRecord {
  epoch: number;
  trainLoss: number;
  trainAccuracy: number;
  valLoss: number;
  valAccuracy: number;
  durationSeconds: number;
}

// ─── File System ─────────────────────────────────────────────────────────────

export interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  extension?: string;
  size?: number;
  modified?: string;
  children?: FileNode[];
}

// ─── WebSocket Events ────────────────────────────────────────────────────────

export type WSEventType =
  | 'device:connected'
  | 'device:disconnected'
  | 'device:status'
  | 'serial:data'
  | 'serial:error'
  | 'build:progress'
  | 'build:step'
  | 'build:log'
  | 'build:complete'
  | 'build:error'
  | 'deploy:progress'
  | 'deploy:complete'
  | 'deploy:error'
  | 'profiler:metrics'
  | 'profiler:snapshot'
  | 'model:compile:progress'
  | 'model:compile:complete'
  | 'model:compile:error'
  | 'training:progress'
  | 'training:complete'
  | 'training:error'
  | 'terminal:data'
  | 'fpga:status'
  | 'notification';

export interface WSMessage<T = unknown> {
  type: WSEventType;
  payload: T;
  timestamp: string;
  sessionId?: string;
}

// ─── API Responses ───────────────────────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// ─── Boards ──────────────────────────────────────────────────────────────────

export interface BoardDefinition {
  id: string;
  displayName: string;
  vendor: string;
  mcu: string;
  frameworks: ProjectFramework[];
  ram: number;
  flash: number;
  features: string[];
  platformioBoard: string;
}
