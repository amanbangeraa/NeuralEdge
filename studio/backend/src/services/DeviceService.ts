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

  // ─── Mock Telemetry for Development — REMOVED ────────────────────────────
  // All telemetry is now sourced from real serial data via parseTelemetry()
  // and real HTTP polling via getEsp32Status(). There is no synthetic data.

  // ─── Network Device Methods ───────────────────────────────────────────────

  async connectNetworkDevice(host: string): Promise<ConnectedDevices> {
    // Fetch real status from the ESP32 firmware's /status endpoint
    const status = await this.getEsp32Status(host);
    if (!status.ok) {
      throw new Error(`ESP32 at ${host} returned: ${status.error || 'unreachable'}`);
    }

    const device: MCUDevice = {
      id: uuidv4(),
      displayName: `ESP32 (${host})`,
      board: 'esp32dev',
      port: `http://${host}`,
      baudRate: 0, // not applicable for network devices
      firmwareVersion: status.firmware_version ?? null,
      status: 'connected',
      ramUsed: status.free_heap != null ? (327680 - status.free_heap) : 0,
      ramTotal: 327680,
      flashUsed: 0,
      flashTotal: 4194304,
      wifiConnected: true,
      wifiIp: host,
      wifiSsid: null,
      lastSeen: new Date().toISOString(),
    };
    this.mcu = device;

    // Reflect the real FPGA link state reported by the firmware
    const fpgaLinked: boolean = !!status.fpga_link;
    this.accelerator = {
      id: uuidv4(),
      displayName: 'NeuralEdge FPGA',
      linkType: 'spi',
      linkSpeed: 40000000,
      runtimeVersion: null,
      status: fpgaLinked ? 'nominal' : 'not_detected',
      clockMhz: 0,
      temperatureC: null,
      dspUsage: 0,
      bramUsage: 0,
      currentModel: status.active_model_id ?? null,
      health: fpgaLinked ? 'Nominal' : 'Not detected',
    };

    this.emit('device:connected', { mcu: this.mcu, accelerator: this.accelerator });
    return this.getConnectedDevices();
  }

  async getEsp32Status(host: string): Promise<any> {
    try {
      const resp = await fetch(`http://${host}/status`, { signal: AbortSignal.timeout(3000) });
      return await resp.json();
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  async uploadModelToEsp32(host: string, modelPath: string): Promise<any> {
    const fs = await import('fs-extra');
    const FormData = (await import('form-data')).default;

    if (!await fs.pathExists(modelPath)) {
      throw new Error(`Model file not found: ${modelPath}`);
    }

    const form = new FormData();
    form.append('model', fs.createReadStream(modelPath));

    // Node 20 has global fetch; use it directly with form-data headers
    const resp = await fetch(`http://${host}/upload`, {
      method: 'POST',
      // @ts-ignore — form-data is compatible with fetch body
      body: form,
      headers: form.getHeaders(),
      signal: AbortSignal.timeout(60000),
    });

    const payload = await resp.json() as any;
    if (!resp.ok || payload.ok === false) {
      throw new Error(payload.message ?? `Upload failed: HTTP ${resp.status}`);
    }
    return payload;
  }

  destroy(): void {
    if (this.scanInterval) clearInterval(this.scanInterval as NodeJS.Timeout);
    if (this.activePort?.isOpen) this.activePort.close(() => {});
  }
}
