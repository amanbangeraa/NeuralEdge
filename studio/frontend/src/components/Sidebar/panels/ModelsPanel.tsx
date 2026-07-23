import { useRef, useState } from 'react';
import {
  Brain, Upload, Trash2, Play, Cpu, BarChart2,
  CheckCircle, Clock, Loader2, Zap, AlertCircle
} from 'lucide-react';
import { clsx } from 'clsx';
import { useStore, ModelInfo } from '../../../store/useStore';
import { modelsApi } from '../../../api/client';

function formatBytes(b: number): string {
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)}KB`;
  return `${(b / 1024 / 1024).toFixed(1)}MB`;
}

const STATUS_CONFIG: Record<string, { icon: React.ReactNode; label: string; color: string }> = {
  imported:    { icon: <Clock size={10} />,                label: 'Not Compiled',  color: 'text-warning' },
  compiling:   { icon: <Loader2 size={10} className="animate-spin" />, label: 'Compiling', color: 'text-accent' },
  compiled:    { icon: <CheckCircle size={10} />,          label: 'Compiled',      color: 'text-success' },
  optimizing:  { icon: <Loader2 size={10} className="animate-spin" />, label: 'Optimizing', color: 'text-fpga' },
  benchmarking:{ icon: <Loader2 size={10} className="animate-spin" />, label: 'Benchmarking', color: 'text-fpga' },
  deploying:   { icon: <Loader2 size={10} className="animate-spin" />, label: 'Deploying',  color: 'text-accent' },
  deployed:    { icon: <Zap size={10} />,                  label: 'Deployed',      color: 'text-model' },
  error:       { icon: <AlertCircle size={10} />,          label: 'Error',         color: 'text-error' },
};

function ModelCard({ model }: { model: ModelInfo }) {
  const { updateModel, removeModel, addToast } = useStore();
  const [compileOpts, setCompileOpts] = useState({
    quantization: 'int8' as const,
    optimization: 'balanced' as const,
  });
  const [showOpts, setShowOpts] = useState(false);

  const sc = STATUS_CONFIG[model.status] || STATUS_CONFIG.imported;

  const handleCompile = async () => {
    try {
      const updated = await modelsApi.compile(model.id, compileOpts);
      updateModel(updated);
      addToast(`Compiling ${model.name}...`, 'info');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleBenchmark = async () => {
    try {
      await modelsApi.benchmark(model.id);
      addToast('Benchmark started', 'info');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeploy = async () => {
    try {
      const updated = await modelsApi.deploy(model.id);
      updateModel(updated);
      addToast(`${model.name} deployed`, 'success');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDelete = async () => {
    try {
      await modelsApi.delete(model.id);
      removeModel(model.id);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const input = model.inputTensors[0];
  const output = model.outputTensors[0];

  return (
    <div className={clsx(
      'ne-card space-y-2 border',
      model.deployed ? 'border-model/30' : 'border-border'
    )}>
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Brain size={13} className={model.deployed ? 'text-model' : 'text-fpga'} />
          <span className="text-sm text-text-primary font-medium truncate">{model.name}</span>
        </div>
        <span className={clsx('flex items-center gap-1 text-xs flex-shrink-0', sc.color)}>
          {sc.icon} {sc.label}
        </span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-text-muted">
        <span>Format: <span className="text-text-secondary">{model.format.toUpperCase()}</span></span>
        <span>Size: <span className="text-text-secondary">{formatBytes(model.fileSizeBytes)}</span></span>
        {input && <span>In: <span className="text-text-secondary">{input.shape.join('×')}</span></span>}
        {output && <span>Out: <span className="text-text-secondary">{output.shape.join('×')}</span></span>}
        {model.estimatedLatencyMs && (
          <span>Latency: <span className="text-text-secondary">{model.estimatedLatencyMs}ms</span></span>
        )}
        {model.estimatedFps && (
          <span>~FPS: <span className="text-text-secondary">{model.estimatedFps}</span></span>
        )}
        {model.estimatedFpgaUtil && (
          <span className="col-span-2">
            FPGA: <span className="text-fpga">{model.estimatedFpgaUtil}%</span>
          </span>
        )}
      </div>

      {/* Compile Options (toggle) */}
      {model.status === 'imported' && showOpts && (
        <div className="pt-1 border-t border-border space-y-1.5">
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="ne-label block mb-0.5">Quantization</label>
              <select
                value={compileOpts.quantization}
                onChange={e => setCompileOpts(o => ({ ...o, quantization: e.target.value as any }))}
                className="ne-input w-full text-xs py-1"
              >
                <option value="int8">INT8</option>
                <option value="fp16">FP16</option>
                <option value="fp32">FP32</option>
              </select>
            </div>
            <div className="flex-1">
              <label className="ne-label block mb-0.5">Optimization</label>
              <select
                value={compileOpts.optimization}
                onChange={e => setCompileOpts(o => ({ ...o, optimization: e.target.value as any }))}
                className="ne-input w-full text-xs py-1"
              >
                <option value="speed">Speed</option>
                <option value="balanced">Balanced</option>
                <option value="size">Size</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-1.5 flex-wrap pt-1">
        {model.status === 'imported' && (
          <>
            <button
              onClick={() => setShowOpts(o => !o)}
              className="ne-btn-ghost text-xs px-2 py-1"
            >
              <Cpu size={10} />
              {showOpts ? 'Hide opts' : 'Options'}
            </button>
            <button onClick={handleCompile} className="ne-btn-primary text-xs px-2 py-1">
              <Play size={10} /> Compile
            </button>
          </>
        )}
        {model.status === 'compiled' && (
          <>
            <button onClick={handleBenchmark} className="ne-btn-ghost text-xs px-2 py-1">
              <BarChart2 size={10} /> Benchmark
            </button>
            <button onClick={handleDeploy} className="ne-btn-primary text-xs px-2 py-1">
              <Zap size={10} /> Deploy
            </button>
          </>
        )}
        {model.status === 'deployed' && (
          <button onClick={handleDeploy} className="ne-btn-ghost text-xs px-2 py-1">
            <Zap size={10} /> Redeploy
          </button>
        )}
        <button onClick={handleDelete} className="ne-btn-ghost text-xs px-2 py-1 text-error ml-auto">
          <Trash2 size={10} />
        </button>
      </div>
    </div>
  );
}

export function ModelsPanel() {
  const { models, setModels, activeProject, addToast, updateModel } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const model = await modelsApi.import(file, activeProject?.path);
      updateModel(model);
      addToast(`Imported: ${model.name}`, 'success');
    } catch (err: any) {
      addToast(`Import failed: ${err.message}`, 'error');
    }
    e.target.value = '';
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">AI Models</span>
        <button
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-accent hover:bg-accent/10 transition-colors"
        >
          <Upload size={11} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".tflite,.onnx,.pb,.pt,.pth"
          className="hidden"
          onChange={handleImport}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {models.length === 0 ? (
          <div className="text-center py-6">
            <Brain size={28} className="text-text-muted mx-auto mb-2" />
            <p className="text-xs text-text-muted mb-3">No models imported</p>
            <button
              onClick={() => fileRef.current?.click()}
              className="ne-btn-primary text-xs"
            >
              <Upload size={11} /> Import Model
            </button>
          </div>
        ) : (
          models.map(m => <ModelCard key={m.id} model={m} />)
        )}
      </div>
    </div>
  );
}
