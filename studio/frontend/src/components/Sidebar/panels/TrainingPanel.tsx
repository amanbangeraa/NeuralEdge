import { useState, useEffect, useRef } from 'react';
import { Play, Pause, Square, Download } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';
import {
  LineChart, Line, ResponsiveContainer, CartesianGrid, YAxis, Tooltip,
} from 'recharts';

interface EpochRecord {
  epoch: number;
  trainLoss: number;
  valLoss: number;
  trainAcc: number;
  valAcc: number;
}

export function TrainingPanel() {
  const { addToast, activeProject } = useStore();
  const [status, setStatus]         = useState<'idle' | 'running' | 'paused' | 'completed' | 'error'>('idle');
  const [currentEpoch, setCurrentEpoch] = useState(0);
  const [history, setHistory]       = useState<EpochRecord[]>([]);
  const [errorMsg, setErrorMsg]     = useState<string | null>(null);
  const [config, setConfig]         = useState({
    epochs: 20,
    batchSize: 32,
    lr: '0.001',
    architecture: 'mlp' as 'mlp' | 'cnn',
  });

  // Streaming training via backend → host.py train
  const wsRef = useRef<WebSocket | null>(null);

  // Clean up WebSocket on unmount
  useEffect(() => {
    return () => { wsRef.current?.close(); };
  }, []);

  const handleStart = async () => {
    if (!activeProject) return addToast('Open a project first', 'warning');
    setStatus('running');
    setCurrentEpoch(0);
    setHistory([]);
    setErrorMsg(null);

    try {
      // POST to backend: triggers host.py train and streams epochs via WebSocket
      const res = await fetch('/api/build/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          model: config.architecture,
          epochs: config.epochs,
          batchSize: config.batchSize,
          lr: parseFloat(config.lr),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(d.error ?? 'Training start failed');
      }
    } catch (e: any) {
      setStatus('error');
      setErrorMsg(e.message);
      addToast(e.message, 'error');
      return;
    }

    // Connect to the WebSocket feed for real epoch data
    const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'training:progress') {
          const p = msg.payload;
          setCurrentEpoch(p.currentEpoch ?? 0);
          if (p.history && Array.isArray(p.history)) {
            setHistory(
              p.history.map((r: any) => ({
                epoch:     r.epoch,
                trainLoss: r.trainLoss,
                valLoss:   r.valLoss,
                trainAcc:  r.trainAccuracy,
                valAcc:    r.valAccuracy,
              }))
            );
          }
        }
        if (msg.type === 'training:complete') {
          setStatus('completed');
          addToast('Training complete', 'success');
          ws.close();
        }
        if (msg.type === 'training:error') {
          setStatus('error');
          setErrorMsg(msg.payload?.error ?? 'Training failed');
          addToast(msg.payload?.error ?? 'Training failed', 'error');
          ws.close();
        }
      } catch {}
    });

    ws.addEventListener('error', () => {
      setStatus('error');
      setErrorMsg('WebSocket connection lost');
      addToast('Lost connection to training stream', 'error');
    });
  };

  const handleStop = async () => {
    wsRef.current?.close();
    wsRef.current = null;
    setStatus('idle');
    if (activeProject) {
      await fetch('/api/build/abort', { method: 'POST' }).catch(() => {});
    }
  };

  const latest  = history[history.length - 1];
  const progress = config.epochs > 0 ? (currentEpoch / config.epochs) * 100 : 0;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Training</span>
        {status === 'completed' && (
          <span className="text-xs text-success flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-success" /> Complete
          </span>
        )}
        {status === 'error' && (
          <span className="text-xs text-error flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-error" /> Error
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {errorMsg && (
          <p className="text-xs text-error bg-error/10 rounded px-2 py-1">{errorMsg}</p>
        )}

        {/* Config — only editable when idle */}
        {(status === 'idle' || status === 'error') && (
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
                  onChange={e => setConfig(c => ({ ...c, architecture: e.target.value as 'mlp' | 'cnn' }))}
                  className="ne-input w-full text-xs py-1"
                >
                  <option value="mlp">MLP</option>
                  <option value="cnn">CNN</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Progress */}
        {(status === 'running' || status === 'paused' || status === 'completed') && (
          <div className="ne-card space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">
                Epoch {currentEpoch} / {config.epochs}
              </span>
              <span className={clsx(
                'font-medium',
                status === 'running'   ? 'text-accent'   :
                status === 'paused'    ? 'text-warning'   :
                                         'text-success'
              )}>
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </span>
            </div>
            <div className="h-1.5 bg-bg-deep rounded-full overflow-hidden">
              <div
                className="h-full bg-accent rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            {latest && (
              <div className="grid grid-cols-2 gap-2 text-xs text-text-muted pt-1">
                <span>Train Loss: <span className="text-text-secondary">{latest.trainLoss.toFixed(4)}</span></span>
                <span>Val Loss:   <span className="text-text-secondary">{latest.valLoss.toFixed(4)}</span></span>
                <span>Train Acc:  <span className="text-success">{(latest.trainAcc * 100).toFixed(1)}%</span></span>
                <span>Val Acc:    <span className="text-model">{(latest.valAcc * 100).toFixed(1)}%</span></span>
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
                    formatter={(v: any, n: string) => [Number(v).toFixed(4), n]}
                  />
                  <Line type="monotone" dataKey="trainLoss" name="Train" stroke="#5E9BFF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="valLoss"   name="Val"   stroke="#F87171" strokeWidth={1.5} dot={false} isAnimationActive={false} />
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
                    formatter={(v: any, n: string) => [`${(Number(v) * 100).toFixed(1)}%`, n]}
                  />
                  <Line type="monotone" dataKey="trainAcc" name="Train" stroke="#34D399" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="valAcc"   name="Val"   stroke="#A78BFA" strokeWidth={1.5} dot={false} isAnimationActive={false} />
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
        {status === 'idle' || status === 'error' || status === 'completed' ? (
          <button onClick={handleStart} className="ne-btn-primary text-xs flex-1">
            <Play size={11} /> {status === 'completed' ? 'Retrain' : 'Start Training'}
          </button>
        ) : (
          <button onClick={handleStop} className="ne-btn-ghost text-xs flex-1 text-error">
            <Square size={11} /> Stop
          </button>
        )}
      </div>
    </div>
  );
}
