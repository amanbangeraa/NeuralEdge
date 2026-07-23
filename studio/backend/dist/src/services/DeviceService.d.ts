/**
 * DeviceService — manages serial port discovery, device connection, flashing
 */
import { EventEmitter } from 'events';
import { MCUDevice, AcceleratorDevice, ConnectedDevices } from '../types';
interface PortInfo {
    path: string;
    manufacturer?: string;
    serialNumber?: string;
    pnpId?: string;
    vendorId?: string;
    productId?: string;
}
export declare class DeviceService extends EventEmitter {
    private mcu;
    private accelerator;
    private activePort;
    private serialBuffer;
    private scanInterval;
    constructor();
    private startAutoScan;
    scanPorts(): Promise<PortInfo[]>;
    getAvailablePorts(): Promise<PortInfo[]>;
    connect(port: string, baudRate?: number): Promise<MCUDevice>;
    disconnect(): Promise<void>;
    private handleSerialData;
    private parseTelemetry;
    sendSerial(data: string): Promise<void>;
    getConnectedDevices(): ConnectedDevices;
    getMCU(): MCUDevice | null;
    getAccelerator(): AcceleratorDevice | null;
    restartDevice(): Promise<void>;
    startMockTelemetry(): void;
    destroy(): void;
}
export {};
//# sourceMappingURL=DeviceService.d.ts.map