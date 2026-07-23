"use strict";
/**
 * Device Routes — /api/devices
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDeviceRoutes = createDeviceRoutes;
const express_1 = require("express");
const boards_1 = require("../data/boards");
function createDeviceRoutes(deviceService) {
    const router = (0, express_1.Router)();
    // GET /api/devices — connected devices
    router.get('/', (_req, res) => {
        res.json({ ok: true, data: deviceService.getConnectedDevices() });
    });
    // GET /api/devices/ports — available serial ports
    router.get('/ports', async (_req, res) => {
        try {
            const ports = await deviceService.getAvailablePorts();
            res.json({ ok: true, data: ports });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // GET /api/devices/boards — board definitions
    router.get('/boards', (_req, res) => {
        res.json({ ok: true, data: boards_1.BOARDS });
    });
    // POST /api/devices/connect — connect to a port
    router.post('/connect', async (req, res) => {
        try {
            const { port, baudRate = 115200 } = req.body;
            if (!port)
                return res.status(400).json({ ok: false, error: 'Port is required' });
            const device = await deviceService.connect(port, baudRate);
            res.json({ ok: true, data: device });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/devices/disconnect — disconnect
    router.post('/disconnect', async (_req, res) => {
        try {
            await deviceService.disconnect();
            res.json({ ok: true, message: 'Disconnected' });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/devices/restart — restart device
    router.post('/restart', async (_req, res) => {
        try {
            await deviceService.restartDevice();
            res.json({ ok: true, message: 'Device restarting' });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/devices/serial/send — send serial data
    router.post('/serial/send', async (req, res) => {
        try {
            const { data } = req.body;
            await deviceService.sendSerial(data);
            res.json({ ok: true });
        }
        catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
    // POST /api/devices/mock — start mock telemetry for development
    router.post('/mock', (_req, res) => {
        // Inject a mock MCU for development
        deviceService.mcu = {
            id: 'mock-mcu',
            displayName: 'ESP32 DevKit (Mock)',
            board: 'esp32dev',
            port: '/dev/ttyUSB0',
            baudRate: 115200,
            firmwareVersion: 'v1.2.0',
            status: 'connected',
            ramUsed: 46080,
            ramTotal: 327680,
            flashUsed: 913408,
            flashTotal: 4194304,
            wifiConnected: true,
            wifiIp: '192.168.1.42',
            wifiSsid: 'HomeNetwork',
            lastSeen: new Date().toISOString(),
        };
        deviceService.accelerator = {
            id: 'mock-accel',
            displayName: 'NeuralEdge-X1 (Mock)',
            linkType: 'spi',
            linkSpeed: 40000000,
            runtimeVersion: 'v2.1.0',
            status: 'nominal',
            clockMhz: 200,
            temperatureC: 42,
            dspUsage: 60,
            bramUsage: 51,
            currentModel: 'yolo_nano_compiled.ne',
            health: 'Nominal',
        };
        deviceService.startMockTelemetry();
        deviceService.emit('device:connected', deviceService.getConnectedDevices());
        res.json({ ok: true, message: 'Mock device started', data: deviceService.getConnectedDevices() });
    });
    return router;
}
//# sourceMappingURL=devices.js.map