import { useState } from 'react';
import { Play, Pause, Square, Download, GraduationCap } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';
import {
  LineChart, Line, ResponsiveContainer, CartesianGrid, YAxis, Tooltip, Legend
} from 'recharts';

interface EpochRecord {
  epoch: number;
  trainLoss: number;
  valLoss: number;
  trainAcc: number;
  valAcc: number;
}

// Simulate training state in component for now
function generateHistory(epochs: number): EpochRecord[] {
  const records: EpochRecord[] = [];
  let tl = 2.3, vl = 2.5, ta = 0.12, va = 0.10;
  for (let i = 1; i <= epochs; i++) {
    tl = Math.max(0.05, tl * (0.88 + Math.random() * 0.05));
    vl = Math.max(0.08, vl * (0.90 + Math.random() * 0.05));
    ta = Math.min(0.99, ta + (0.04 + Math.random() * 0.02));
    va = Math.min(0.97, va + (0.035 + Math.random() * 0.02));
    records.push({
      epoch: i,
      trainLoss: parseFloat(tl.toFixed(4)),
      valLoss: parseFloat(vl.toFixed(4)),
      trainAcc: parseFloat(ta.toFixed(4)),
      valAcc: parseFloat(va.toFixed(4)),
    });
  }
  return records;
}

export function TrainingPanel() {
  const { addToast, activeProject } = useStore();
  const [status, setStatus] = useState<'idle' | 'running' | 'paused' | 'completed'>('idle');
  const [currentEpoch, setCurrentEpoch] = useState(0);
  const [totalEpochs] = useState(20);
  const [history, setHistory] = useState<EpochRecord[]>([]);
  const [config, setConfig] = useState({
    epochs: 20,
    batchSize: 32,
    lr: '0.001',
    architecture: 'mlp',
  });
  const timerRef = { current: null as ReturnType<typeof setInterval> | null };

  const handleStart = () => {
    if (!activeProject) return addToast('Open a project first', 'warning');
    setStatus('running');
    setCurrentEpoch(0);
    setHistory([]);

    // Simulate epoch progression
    let epoch = 0;
    const fullHistory = generateHistory(config.epochs);
    timerRef.current = setInterval(() => {
      epoch++;
      setCurrentEpoch(epoch);
      setHistory(fullHistory.slice(0, epoch));
      if (epoch >= config.epochs) {
        clearInterval(timerRef.current!);
        setStatus('completed');
        addToast('Training complete', 'success');
      }
    }, 400);
  };

  const handleStop = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setStatus('idle');
  };

  const handlePause = () => {
    setStatus(s => {
      if (s === 'running') {
        if (timerRef.current) clearInterval(timerRef.current);
        return 'paused';
      }
      return s;
    });
  };

  const latest = history[history.length - 1];
  const progress = totalEpochs > 0 ? (currentEpoch / config.epochs) * 100 : 0;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Training</span>
        {status === 'completed' && (
          <span className="text-xs text-success flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-success" /> Complete
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Config */}
        {status === 'idle' && (
          <div className="ne-card space-y-2">
            <p className="text-xs text-text-secondary font-medium">Configuration</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="ne-label block mb-1">Epochs</label>
                <input
                  type="number"
                  value={config.epochs}
                  onChange={e => setConfig(c => ({ ...c, epochs: parseInt(e.target.value) || 20 }))}
                  className="ne-input w-full text-xs py-1"
                  min={1} max={1000}
                />
              </div>
              <div>
                <label className="ne-label block mb-1">Batch Size</label>
                <input
                  type="number"
                  value={config.batchSize}
                  onChange={e => setConfig(c => ({ ...c, batchSize: parseInt(e.target.value) || 32 }))}
                  className="ne-input w-full text-xs py-1"
                  min={1}
                />
              </div>
              <div>
                <label className="ne-label block mb-1">Learning Rate</label>
                <input
                  value={config.lr}
                  onChange={e => setConfig(c => ({ ...c, lr: e.target.value }))}
                  className="ne-input w-full text-xs py-1"
                />
              </div>
              <div>
                <label className="ne-label block mb-1">Architecture</label>
                <select
                  value={config.architecture}
                  onChange={e => setConfig(c => ({ ...c, architecture: e.target.value }))}
                  className="ne-input w-full text-xs py-1"
                >
                  <option value="mlp">MLP</option>
                  <option value="cnn">CNN</option>
                  <option value="mobilenet">MobileNet</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Progress */}
        {status !== 'idle' && (
          <div className="ne-card space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">
                Epoch {currentEpoch} / {config.epochs}
              </span>
              <span className={clsx(
                'font-medium',
                status === 'running' ? 'text-accent' :
                status === 'paused' ? 'text-warning' :
                'text-success'
              )}>
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </span>
            </div>
            <div className="h-1.5 bg-bg-deep rounded-full overflow-hidden">
              <div
                className="h-full bg-accent rounded-full transition-all duration-400"
                style={{ width: `${progress}%` }}
              />
            </div>
            {latest && (
              <div className="grid grid-cols-2 gap-2 text-xs text-text-muted pt-1">
                <span>Train Loss: <span className="text-text-secondary">{latest.trainLoss.toFixed(4)}</span></span>
                <span>Val Loss: <span className="text-text-secondary">{latest.valLoss.toFixed(4)}</span></span>
                <span>Train Acc: <span className="text-success">{(latest.trainAcc * 100).toFixed(1)}%</span></span>
                <span>Val Acc: <span className="text-model">{(latest.valAcc * 100).toFixed(1)}%</span></span>
              </div>
            )}
          </div>
        )}

        {/* Charts */}
        {history.length > 1 && (
          <>
            <div className="ne-card">
              <p className="text-xs text-text-muted mb-2">Loss</p>
              <ResponsiveContainer width="100%" height={80}>
                <LineChart data={history}>
                  <CartesianGrid stroke="#252A36" strokeDasharray="2 2" />
                  <YAxis domain={['auto', 'auto']} tick={{ fill: '#4E5566', fontSize: 9 }} width={24} />
                  <Tooltip
                    contentStyle={{ background: '#1B1F2A', border: '1px solid #252A36', fontSize: 10 }}
                    formatter={(v: any, name: string) => [Number(v).toFixed(4), name]}
                  />
                  <Line type="monotone" dataKey="trainLoss" name="Train" stroke="#5E9BFF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="valLoss" name="Val" stroke="#F87171" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="ne-card">
              <p className="text-xs text-text-muted mb-2">Accuracy</p>
              <ResponsiveContainer width="100%" height={80}>
                <LineChart data={history}>
                  <CartesianGrid stroke="#252A36" strokeDasharray="2 2" />
                  <YAxis domain={[0, 1]} tick={{ fill: '#4E5566', fontSize: 9 }} width={24} tickFormatter={v => `${(v * 100).toFixed(0)}%`} />
                  <Tooltip
                    contentStyle={{ background: '#1B1F2A', border: '1px solid #252A36', fontSize: 10 }}
                    formatter={(v: any, name: string) => [`${(Number(v) * 100).toFixed(1)}%`, name]}
                  />
                  <Line type="monotone" dataKey="trainAcc" name="Train" stroke="#34D399" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="valAcc" name="Val" stroke="#A78BFA" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}

        {/* Export */}
        {status === 'completed' && (
          <div className="ne-card space-y-2">
            <p className="text-xs text-text-secondary font-medium">Export Model</p>
            <div className="flex gap-1.5">
              <button className="ne-btn-primary text-xs flex-1">
                <Download size={11} /> Export TFLite
              </button>
              <button className="ne-btn-ghost text-xs flex-1">
                Export ONNX
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex gap-2 p-3 border-t border-border">
        {status === 'idle' || status === 'completed' ? (
          <button onClick={handleStart} className="ne-btn-primary text-xs flex-1">
            <Play size={11} /> {status === 'completed' ? 'Retrain' : 'Start Training'}
          </button>
        ) : (
          <>
            <button onClick={handlePause} className="ne-btn-ghost text-xs flex-1">
              <Pause size={11} /> {status === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button onClick={handleStop} className="ne-btn-danger text-xs flex-1">
              <Square size={11} /> Stop
            </button>
          </>
        )}
      </div>
    </div>
  );
}
