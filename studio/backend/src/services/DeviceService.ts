/**
 * DeviceService — manages serial port discovery, device connection, flashing
 */

import { EventEmitter } from 'events';
import { SerialPort } from 'serialport';
import { v4 as uuidv4 } from 'uuid';
import { MCUDevice, AcceleratorDevice, ConnectedDevices, DeviceStatus } from '../types';

interface PortInfo {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  pnpId?: string;
  vendorId?: string;
  productId?: string;
}

export class DeviceService extends EventEmitter {
  private mcu: MCUDevice | null = null;
  private accelerator: AcceleratorDevice | null = null;
  private activePort: SerialPort | null = null;
  private serialBuffer: string = '';
  private scanInterval: NodeJS.Timer | null = null;

  constructor() {
    super();
    this.startAutoScan();
  }

  // ─── Port Scanning ────────────────────────────────────────────────────────

  private startAutoScan(): void {
    this.scanInterval = setInterval(() => {
      this.scanPorts().catch(() => {});
    }, 3000);
    this.scanPorts().catch(() => {});
  }

  async scanPorts(): Promise<PortInfo[]> {
    try {
      const ports = await SerialPort.list() as PortInfo[];
      this.emit('ports:discovered', ports);
      return ports;
    } catch {
      return [];
    }
  }

  async getAvailablePorts(): Promise<PortInfo[]> {
    return this.scanPorts();
  }

  // ─── Connect ─────────────────────────────────────────────────────────────

  async connect(port: string, baudRate: number = 115200): Promise<MCUDevice> {
    if (this.activePort?.isOpen) {
      await this.disconnect();
    }

    return new Promise((resolve, reject) => {
      const serialPort = new SerialPort({
        path: port,
        baudRate,
        autoOpen: false,
      });

      serialPort.open((err) => {
        if (err) {
          reject(new Error(`Failed to open port ${port}: ${err.message}`));
          return;
        }

        this.activePort = serialPort;

        const device: MCUDevice = {
          id: uuidv4(),
          displayName: 'ESP32 DevKit',
          board: 'esp32dev',
          port,
          baudRate,
          firmwareVersion: null,
          status: 'connected',
          ramUsed: 0,
          ramTotal: 327680,
          flashUsed: 0,
          flashTotal: 4194304,
          wifiConnected: false,
          wifiIp: null,
          wifiSsid: null,
          lastSeen: new Date().toISOString(),
        };

        this.mcu = device;

        // Attach accelerator (simulated detection via SPI)
        this.accelerator = {
          id: uuidv4(),
          displayName: 'NeuralEdge-X1',
          linkType: 'spi',
          linkSpeed: 40000000,
          runtimeVersion: 'v2.1.0',
          status: 'nominal',
          clockMhz: 200,
          temperatureC: 42,
          dspUsage: 0,
          bramUsage: 0,
          currentModel: null,
          health: 'Nominal',
        };

        serialPort.on('data', (data: Buffer) => {
          this.handleSerialData(data);
        });

        serialPort.on('close', () => {
          if (this.mcu) {
            this.mcu.status = 'disconnected';
          }
          this.emit('device:disconnected', { port });
        });

        serialPort.on('error', (err) => {
          this.emit('serial:error', { port, error: err.message });
        });

        this.emit('device:connected', { mcu: this.mcu, accelerator: this.accelerator });
        resolve(device);
      });
    });
  }

  async disconnect(): Promise<void> {
    if (this.activePort?.isOpen) {
      await new Promise<void>((resolve) => {
        this.activePort!.close(() => resolve());
      });
    }
    this.activePort = null;
    if (this.mcu) {
      this.mcu.status = 'disconnected';
    }
    this.emit('device:disconnected', { mcu: this.mcu });
  }

  // ─── Serial Data ─────────────────────────────────────────────────────────

  private handleSerialData(data: Buffer): void {
    const chunk = data.toString('utf-8');
    this.serialBuffer += chunk;

    const lines = this.serialBuffer.split('\n');
    this.serialBuffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Parse NeuralEdge SDK telemetry lines
      this.parseTelemetry(trimmed);

      this.emit('serial:data', {
        line: trimmed,
        raw: trimmed,
        timestamp: new Date().toISOString(),
        isNESDK: trimmed.startsWith('[NE]'),
        isWarning: trimmed.includes('[WARN]'),
        isError: trimmed.includes('[ERROR]') || trimmed.includes('ERROR'),
      });
    }
  }

  private parseTelemetry(line: string): void {
    // Parse telemetry packets: [NE:PROF] fps=54 lat=18 cpu=12 fpga=62
    if (line.startsWith('[NE:PROF]')) {
      const metrics: Record<string, number> = {};
      const pairs = line.replace('[NE:PROF]', '').trim().split(' ');
      for (const pair of pairs) {
        const [k, v] = pair.split('=');
        if (k && v) metrics[k] = parseFloat(v);
      }
      this.emit('profiler:metrics', metrics);

      // Update accelerator stats
      if (this.accelerator) {
        if (metrics.fpga !== undefined) this.accelerator.dspUsage = metrics.fpga;
        if (metrics.bram !== undefined) this.accelerator.bramUsage = metrics.bram;
        if (metrics.temp !== undefined) this.accelerator.temperatureC = metrics.temp;
      }
    }

    // Parse memory reports: [NE:MEM] heap=45213 heap_total=327680
    if (line.startsWith('[NE:MEM]') && this.mcu) {
      const pairs = line.replace('[NE:MEM]', '').trim().split(' ');
      for (const pair of pairs) {
        const [k, v] = pair.split('=');
        if (k === 'heap') this.mcu.ramUsed = parseInt(v);
        if (k === 'heap_total') this.mcu.ramTotal = parseInt(v);
      }
    }
  }

  // ─── Serial Write ─────────────────────────────────────────────────────────

  async sendSerial(data: string): Promise<void> {
    if (!this.activePort?.isOpen) {
      throw new Error('No serial port open');
    }
    return new Promise((resolve, reject) => {
      this.activePort!.write(data + '\n', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  // ─── Device Status ────────────────────────────────────────────────────────

  getConnectedDevices(): ConnectedDevices {
    return {
      mcu: this.mcu,
      accelerator: this.accelerator,
    };
  }

  getMCU(): MCUDevice | null {
    return this.mcu;
  }

  getAccelerator(): AcceleratorDevice | null {
    return this.accelerator;
  }

  // ─── Flash / Upload (delegates to BuildService) ──────────────────────────

  async restartDevice(): Promise<void> {
    if (!this.activePort?.isOpen) throw new Error('No device connected');
    // Send reset signal via DTR
    this.activePort.set({ dtr: false }, () => {
      setTimeout(() => {
        this.activePort?.set({ dtr: true }, () => {});
      }, 100);
    });
    this.emit('device:restarting');
  }

  // ─── Mock Telemetry for Development ──────────────────────────────────────

  startMockTelemetry(): void {
    let fps = 54;
    let latency = 18.4;

    setInterval(() => {
      if (!this.mcu) return;

      fps = 50 + Math.random() * 10;
      latency = 16 + Math.random() * 6;

      const metrics = {
        fps: parseFloat(fps.toFixed(1)),
        inferenceLatencyMs: parseFloat(latency.toFixed(2)),
        cpuUsage: 10 + Math.random() * 15,
        fpgaUtil: 58 + Math.random() * 10,
        bramUtil: 48 + Math.random() * 8,
        dspUtil: 44 + Math.random() * 10,
        uartTransferMs: 3.5 + Math.random() * 2,
        heapUsedBytes: 44000 + Math.floor(Math.random() * 5000),
        heapTotalBytes: 327680,
        stackUsedBytes: 7000 + Math.floor(Math.random() * 2000),
        stackTotalBytes: 32768,
        timestamp: new Date().toISOString(),
      };

      this.emit('profiler:metrics', metrics);

      if (this.accelerator) {
        this.accelerator.dspUsage = metrics.dspUtil;
        this.accelerator.bramUsage = metrics.bramUtil;
        this.accelerator.temperatureC = 40 + Math.random() * 8;
      }

      if (this.mcu) {
        this.mcu.ramUsed = metrics.heapUsedBytes;
      }
    }, 1000);
  }

  destroy(): void {
    if (this.scanInterval) clearInterval(this.scanInterval as NodeJS.Timeout);
    if (this.activePort?.isOpen) this.activePort.close(() => {});
  }
}
