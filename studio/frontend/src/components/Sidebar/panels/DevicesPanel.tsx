import { useEffect, useState } from 'react';
import { Cpu, RefreshCw, Power, Activity, Wifi, Thermometer, Zap } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';
import { devicesApi } from '../../../api/client';
import { UsageBar } from '../../ui/UsageBar';
import { StatusDot } from '../../ui/StatusDot';

export function DevicesPanel() {
  const {
    mcu, accelerator, availablePorts,
    setAvailablePorts, addToast, setMCU, setAccelerator,
  } = useStore();

  const [scanning, setScanning]         = useState(false);
  const [selectedPort, setSelectedPort] = useState('');
  const [espHost, setEspHost]           = useState(mcu?.wifiIp || '');
  const [networkBusy, setNetworkBusy]   = useState(false);

  useEffect(() => {
    let cancelled = false;
    devicesApi.getPorts().then((ports: any[]) => {
      if (cancelled) return;
      setAvailablePorts(ports);
      if (!selectedPort && ports.length > 0) {
        const espPort = ports.find((p: any) =>
          /silicon labs|cp210|esp32|usb.*uart/i.test(
            `${p.manufacturer ?? ''} ${p.friendlyName ?? ''}`
          )
        );
        setSelectedPort((espPort ?? ports[0]).path);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [selectedPort, setAvailablePorts]);

  const handleScan = async () => {
    setScanning(true);
    try {
      const ports = await devicesApi.getPorts();
      setAvailablePorts(ports);
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleConnect = async () => {
    if (!selectedPort) return addToast('Select a port first', 'warning');
    try {
      const data = await devicesApi.connect(selectedPort);
      if (data.mcu) setMCU(data.mcu);
      if (data.accelerator) setAccelerator(data.accelerator);
      addToast(`Connected to ${selectedPort}`, 'success');
    } catch (err: any) {
      await handleScan();
      addToast(err.message, 'error');
    }
  };

  const handleNetworkConnect = async () => {
    if (!espHost.trim()) return addToast('Enter ESP32 IP address', 'warning');
    setNetworkBusy(true);
    try {
      const data = await devicesApi.connectNetwork(espHost.trim());
      if (data.mcu) setMCU(data.mcu);
      if (data.accelerator) setAccelerator(data.accelerator);
      addToast('ESP32 network device connected', 'success');
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setNetworkBusy(false);
    }
  };

  const handleNetworkStatus = async () => {
    if (!espHost.trim()) return addToast('Enter ESP32 IP address', 'warning');
    setNetworkBusy(true);
    try {
      const status = await devicesApi.getNetworkStatus(espHost.trim());
      addToast(
        `ESP32: backend=${status.active_backend ?? '?'} heap=${status.free_heap ?? '?'}B model=${status.active_model_id ?? 'none'}`,
        'success'
      );
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setNetworkBusy(false);
    }
  };

  const handleRestart = async () => {
    try {
      await devicesApi.restart();
      addToast('Device restarting…', 'info');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDisconnect = async () => {
    try {
      await devicesApi.disconnect();
      setMCU(null);
      setAccelerator(null);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Devices</span>
        <button
          onClick={handleScan}
          title="Scan ports"
          className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
        >
          <RefreshCw size={12} className={scanning ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">

        {/* Serial MCU card */}
        <div className="ne-card space-y-2">
          <div className="flex items-center gap-2">
            <Cpu size={14} className={mcu ? 'text-success' : 'text-text-muted'} />
            <span className="text-sm font-medium text-text-primary">MCU</span>
            <StatusDot status={mcu ? 'connected' : 'disconnected'} className="ml-auto" />
          </div>

          {mcu ? (
            <div className="space-y-2">
              <div>
                <p className="text-sm text-text-primary font-medium">{mcu.displayName}</p>
                <p className="text-xs text-text-muted">{mcu.port}</p>
                {mcu.firmwareVersion && (
                  <p className="text-xs text-text-muted">FW: {mcu.firmwareVersion}</p>
                )}
              </div>
              <UsageBar used={mcu.ramUsed} total={mcu.ramTotal} label="RAM" showBytes color="accent" />
              <UsageBar used={mcu.flashUsed} total={mcu.flashTotal} label="Flash" showBytes color="model" />
              {mcu.wifiConnected && (
                <div className="flex items-center gap-1.5 text-xs text-success">
                  <Wifi size={10} />
                  <span>{mcu.wifiIp}</span>
                </div>
              )}
              <div className="flex gap-1.5 mt-2 flex-wrap">
                <button onClick={handleRestart} className="ne-btn-ghost text-xs px-2 py-1">
                  <Power size={10} /> Restart
                </button>
                <button className="ne-btn-ghost text-xs px-2 py-1">
                  <Activity size={10} /> Monitor
                </button>
                <button onClick={handleDisconnect} className="ne-btn-ghost text-xs px-2 py-1 text-error">
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-text-muted">No device connected</p>
              {availablePorts.length > 0 && (
                <select
                  value={selectedPort}
                  onChange={e => setSelectedPort(e.target.value)}
                  className="ne-input w-full text-xs py-1"
                >
                  <option value="">Select port…</option>
                  {availablePorts.map((p: any) => (
                    <option key={p.path} value={p.path}>{p.path}</option>
                  ))}
                </select>
              )}
              <button onClick={handleConnect} className="ne-btn-primary text-xs w-full">
                Connect Serial
              </button>
            </div>
          )}
        </div>

        {/* WiFi / network card */}
        <div className="ne-card space-y-2">
          <div className="flex items-center gap-2">
            <Wifi size={14} className={mcu?.wifiConnected ? 'text-success' : 'text-text-muted'} />
            <span className="text-sm font-medium text-text-primary">ESP32 WiFi</span>
          </div>
          <input
            value={espHost}
            onChange={e => setEspHost(e.target.value)}
            className="ne-input w-full text-xs py-1"
            placeholder="192.168.x.x"
          />
          <div className="flex gap-1.5">
            <button
              onClick={handleNetworkConnect}
              disabled={networkBusy}
              className="ne-btn-primary text-xs flex-1"
            >
              {networkBusy ? 'Working…' : 'Connect IP'}
            </button>
            <button
              onClick={handleNetworkStatus}
              disabled={networkBusy}
              className="ne-btn-ghost text-xs flex-1"
            >
              Status
            </button>
          </div>
        </div>

        {/* Accelerator card */}
        <div className="ne-card space-y-2">
          <div className="flex items-center gap-2">
            <Zap size={14} className={accelerator ? 'text-fpga' : 'text-text-muted'} />
            <span className="text-sm font-medium text-text-primary">AI Accelerator</span>
            <StatusDot
              status={
                accelerator?.status === 'nominal' ? 'connected'
                : accelerator ? 'warning'
                : 'disconnected'
              }
              className="ml-auto"
            />
          </div>

          {accelerator ? (
            <div className="space-y-2">
              <div>
                <p className="text-sm text-text-primary font-medium">{accelerator.displayName}</p>
                <p className="text-xs text-text-muted">
                  {accelerator.linkType.toUpperCase()}
                  {accelerator.linkSpeed > 0 && ` · ${(accelerator.linkSpeed / 1_000_000).toFixed(0)}MHz`}
                </p>
                {accelerator.runtimeVersion && (
                  <p className="text-xs text-text-muted">Runtime: {accelerator.runtimeVersion}</p>
                )}
              </div>

              {accelerator.dspUsage > 0 && (
                <UsageBar used={accelerator.dspUsage} total={100} label="DSP" color="fpga" />
              )}
              {accelerator.bramUsage > 0 && (
                <UsageBar used={accelerator.bramUsage} total={100} label="BRAM" color="fpga" />
              )}

              <div className="flex items-center gap-3 text-xs text-text-muted">
                {accelerator.clockMhz > 0 && (
                  <span className="flex items-center gap-1">
                    <Activity size={10} className="text-fpga" />
                    {accelerator.clockMhz}MHz
                  </span>
                )}
                {accelerator.temperatureC !== null && (
                  <span className="flex items-center gap-1">
                    <Thermometer size={10} className="text-warning" />
                    {accelerator.temperatureC.toFixed(0)}°C
                  </span>
                )}
              </div>

              {accelerator.currentModel && (
                <div className="text-xs text-text-muted truncate">
                  Model: <span className="text-model">{accelerator.currentModel}</span>
                </div>
              )}

              <span className={clsx(
                'inline-block px-1.5 py-0.5 rounded text-xs',
                accelerator.status === 'nominal' ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'
              )}>
                ● {accelerator.health}
              </span>
            </div>
          ) : (
            <p className="text-xs text-text-muted">
              Not detected. Connect a serial or network device first.
            </p>
          )}
        </div>

      </div>
    </div>
  );
}
