import { useStore } from '../../../store/useStore';

export function FPGAMonitorTab() {
  const { accelerator } = useStore();

  if (!accelerator) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-xs">
        No accelerator connected
      </div>
    );
  }

  const registers = [
    { reg: '0x00', name: 'STATUS',       value: accelerator.status === 'nominal' ? '0x0001' : '0x0000', desc: 'System status' },
    { reg: '0x01', name: 'CLK_DIV',      value: `0x${(200 / accelerator.clockMhz).toString(16).padStart(4, '0')}`, desc: 'Clock divider' },
    { reg: '0x02', name: 'DSP_UTIL',     value: `0x${Math.round(accelerator.dspUsage).toString(16).padStart(4, '0')}`, desc: 'DSP utilization %' },
    { reg: '0x03', name: 'BRAM_UTIL',    value: `0x${Math.round(accelerator.bramUsage).toString(16).padStart(4, '0')}`, desc: 'BRAM utilization %' },
    { reg: '0x04', name: 'TEMP',         value: `0x${Math.round(accelerator.temperatureC || 0).toString(16).padStart(4, '0')}`, desc: 'Die temperature (°C)' },
    { reg: '0x05', name: 'MODEL_ID',     value: '0xAE01', desc: 'Loaded model ID' },
    { reg: '0x06', name: 'RUNTIME_VER',  value: '0x0201', desc: 'Runtime version' },
    { reg: '0x07', name: 'UART_STATUS',  value: '0x0006', desc: 'UART ACK status' },
    { reg: '0x08', name: 'SPI_STATUS',   value: '0x0001', desc: 'SPI link status' },
    { reg: '0x09', name: 'LAST_OP',      value: '0x0003', desc: 'Last operation code' },
  ];

  return (
    <div className="h-full overflow-auto p-3">
      <div className="ne-card">
        <p className="text-xs text-text-muted mb-3 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-fpga inline-block" />
          {accelerator.displayName} — Register Map
        </p>
        <table className="w-full text-xs font-mono">
          <thead>
            <tr className="text-text-muted border-b border-border">
              <th className="text-left py-1 pr-4">Reg</th>
              <th className="text-left py-1 pr-4">Name</th>
              <th className="text-left py-1 pr-4">Value</th>
              <th className="text-left py-1">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {registers.map(r => (
              <tr key={r.reg} className="hover:bg-bg-raised/50">
                <td className="py-1 pr-4 text-text-muted">{r.reg}</td>
                <td className="py-1 pr-4 text-fpga">{r.name}</td>
                <td className="py-1 pr-4 text-text-primary">{r.value}</td>
                <td className="py-1 text-text-muted">{r.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
