import { useStore } from '../../../store/useStore';
import { UsageBar } from '../../ui/UsageBar';
import { LineChart, Line, ResponsiveContainer, CartesianGrid, YAxis, Tooltip } from 'recharts';

export function ProfilerTab() {
  const { profilerMetrics: m, profilerHistory } = useStore();

  if (!m) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-xs">
        Connect a device and run firmware to see profiler data
      </div>
    );
  }

  const latencyHistory = profilerHistory.slice(-60).map(h => ({
    lat: h.inferenceLatencyMs,
    fps: h.fps,
  }));

  return (
    <div className="flex gap-4 h-full p-3 overflow-auto">
      {/* Metrics */}
      <div className="flex flex-col gap-3 min-w-48">
        <div className="grid grid-cols-3 gap-2">
          <div className="ne-card text-center py-1.5">
            <div className="text-lg font-bold text-text-primary">{m.fps.toFixed(0)}</div>
            <div className="text-xs text-text-muted">FPS</div>
          </div>
          <div className="ne-card text-center py-1.5">
            <div className="text-lg font-bold text-text-primary">{m.inferenceLatencyMs.toFixed(1)}</div>
            <div className="text-xs text-text-muted">ms</div>
          </div>
          <div className="ne-card text-center py-1.5">
            <div className="text-lg font-bold text-text-primary">{m.cpuUsage.toFixed(0)}%</div>
            <div className="text-xs text-text-muted">CPU</div>
          </div>
        </div>

        <div className="ne-card space-y-2">
          <p className="text-xs text-text-muted font-medium">FPGA</p>
          <UsageBar used={m.fpgaUtil} total={100} label="Util" color="fpga" />
          <UsageBar used={m.bramUtil} total={100} label="BRAM" color="fpga" />
          <UsageBar used={m.dspUtil} total={100} label="DSP" color="fpga" />
        </div>

        <div className="ne-card space-y-2">
          <p className="text-xs text-text-muted font-medium">Memory</p>
          <UsageBar used={m.heapUsedBytes} total={m.heapTotalBytes} label="Heap" showBytes />
          <UsageBar used={m.stackUsedBytes} total={m.stackTotalBytes} label="Stack" showBytes color="model" />
        </div>

        <div className="ne-card">
          <p className="text-xs text-text-muted">UART/SPI</p>
          <p className="text-sm text-fpga font-medium">{m.uartTransferMs.toFixed(1)}ms</p>
        </div>
      </div>

      {/* Charts */}
      {latencyHistory.length > 2 && (
        <div className="flex-1 min-w-0 space-y-3">
          <div className="ne-card">
            <p className="text-xs text-text-muted mb-2">Inference Latency (ms)</p>
            <ResponsiveContainer width="100%" height={70}>
              <LineChart data={latencyHistory}>
                <CartesianGrid stroke="#252A36" strokeDasharray="3 3" />
                <YAxis domain={['auto', 'auto']} tick={{ fill: '#4E5566', fontSize: 10 }} width={28} />
                <Tooltip
                  contentStyle={{ background: '#1B1F2A', border: '1px solid #252A36', fontSize: 11 }}
                  formatter={(v: any) => [`${Number(v).toFixed(2)}ms`, 'Latency']}
                />
                <Line type="monotone" dataKey="lat" stroke="#A78BFA" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="ne-card">
            <p className="text-xs text-text-muted mb-2">FPS</p>
            <ResponsiveContainer width="100%" height={70}>
              <LineChart data={latencyHistory}>
                <CartesianGrid stroke="#252A36" strokeDasharray="3 3" />
                <YAxis domain={['auto', 'auto']} tick={{ fill: '#4E5566', fontSize: 10 }} width={28} />
                <Tooltip
                  contentStyle={{ background: '#1B1F2A', border: '1px solid #252A36', fontSize: 11 }}
                  formatter={(v: any) => [`${Number(v).toFixed(1)}`, 'FPS']}
                />
                <Line type="monotone" dataKey="fps" stroke="#5E9BFF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
