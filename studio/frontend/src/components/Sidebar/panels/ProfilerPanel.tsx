import { BarChart2, Pause, Play, Camera } from 'lucide-react';
import { useStore } from '../../../store/useStore';
import { UsageBar } from '../../ui/UsageBar';
import {
  LineChart, Line, ResponsiveContainer, Tooltip, YAxis
} from 'recharts';

export function ProfilerPanel() {
  const { profilerMetrics: m, profilerHistory, profilerLive, setProfilerLive } = useStore();

  if (!m) {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <span className="ne-label">Profiler</span>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <BarChart2 size={28} className="text-text-muted mx-auto mb-2" />
            <p className="text-xs text-text-muted">Connect a device to start profiling</p>
          </div>
        </div>
      </div>
    );
  }

  const fpsHistory = profilerHistory.map(h => ({ fps: h.fps }));

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <div className="flex items-center gap-1.5">
          <span className="ne-label">Profiler</span>
          {profilerLive && (
            <span className="flex items-center gap-1 text-xs text-error">
              <span className="w-1.5 h-1.5 rounded-full bg-error animate-pulse" />
              Live
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setProfilerLive(!profilerLive)}
            className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
            title={profilerLive ? 'Pause' : 'Resume'}
          >
            {profilerLive ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <button
            className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
            title="Snapshot"
          >
            <Camera size={12} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Key metrics */}
        <div className="grid grid-cols-3 gap-2">
          <div className="ne-card py-2 text-center">
            <div className="text-xl font-bold text-text-primary">{m.fps.toFixed(0)}</div>
            <div className="text-xs text-text-muted">FPS</div>
          </div>
          <div className="ne-card py-2 text-center">
            <div className="text-xl font-bold text-text-primary">{m.inferenceLatencyMs.toFixed(1)}</div>
            <div className="text-xs text-text-muted">ms</div>
          </div>
          <div className="ne-card py-2 text-center">
            <div className="text-xl font-bold text-text-primary">{m.cpuUsage.toFixed(0)}%</div>
            <div className="text-xs text-text-muted">CPU</div>
          </div>
        </div>

        {/* FPS sparkline */}
        {fpsHistory.length > 2 && (
          <div className="ne-card py-2">
            <p className="text-xs text-text-muted mb-1">FPS History</p>
            <ResponsiveContainer width="100%" height={50}>
              <LineChart data={fpsHistory}>
                <YAxis domain={['auto', 'auto']} hide />
                <Tooltip
                  contentStyle={{ background: '#1B1F2A', border: '1px solid #252A36', borderRadius: 4, fontSize: 11 }}
                  labelStyle={{ display: 'none' }}
                  formatter={(v: any) => [`${Number(v).toFixed(1)} FPS`, '']}
                />
                <Line
                  type="monotone"
                  dataKey="fps"
                  stroke="#5E9BFF"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* FPGA utilization */}
        <div className="ne-card space-y-2">
          <p className="text-xs text-text-secondary font-medium flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-fpga inline-block" />
            FPGA / Accelerator
          </p>
          <UsageBar used={m.fpgaUtil} total={100} label="Util" color="fpga" />
          <UsageBar used={m.bramUtil} total={100} label="BRAM" color="fpga" />
          <UsageBar used={m.dspUtil} total={100} label="DSP" color="fpga" />
          <div className="text-xs text-text-muted">
            UART/SPI: <span className="text-text-secondary">{m.uartTransferMs.toFixed(1)}ms</span>
          </div>
        </div>

        {/* Memory */}
        <div className="ne-card space-y-2">
          <p className="text-xs text-text-secondary font-medium">Memory</p>
          <UsageBar
            used={m.heapUsedBytes}
            total={m.heapTotalBytes}
            label="Heap"
            showBytes
            color="accent"
          />
          <UsageBar
            used={m.stackUsedBytes}
            total={m.stackTotalBytes}
            label="Stack"
            showBytes
            color="model"
          />
        </div>
      </div>
    </div>
  );
}
