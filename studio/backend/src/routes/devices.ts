/**
 * Device Routes — /api/devices
 */

import { Router, Request, Response } from 'express';
import { DeviceService } from '../services/DeviceService';
import { BOARDS } from '../data/boards';

export function createDeviceRoutes(deviceService: DeviceService): Router {
  const router = Router();

  // GET /api/devices — connected devices
  router.get('/', (_req: Request, res: Response) => {
    res.json({ ok: true, data: deviceService.getConnectedDevices() });
  });

  // GET /api/devices/ports — available serial ports
  router.get('/ports', async (_req: Request, res: Response) => {
    try {
      const ports = await deviceService.getAvailablePorts();
      res.json({ ok: true, data: ports });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // GET /api/devices/boards — board definitions
  router.get('/boards', (_req: Request, res: Response) => {
    res.json({ ok: true, data: BOARDS });
  });

  // POST /api/devices/connect — connect to a port
  router.post('/connect', async (req: Request, res: Response) => {
    try {
      const { port, baudRate = 115200 } = req.body;
      if (!port) return res.status(400).json({ ok: false, error: 'Port is required' });

      const ports = await deviceService.getAvailablePorts();
      if (!ports.some(candidate => candidate.path === port)) {
        return res.status(409).json({
          ok: false,
          error: `${port} is no longer available. Unplug and reconnect the ESP32, then scan ports again.`,
        });
      }

      const device = await deviceService.connect(port, baudRate);
      res.json({ ok: true, data: device });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/devices/disconnect — disconnect
  router.post('/network/connect', async (req: Request, res: Response) => {
    try {
      const { host } = req.body;
      if (!host) return res.status(400).json({ ok: false, error: 'ESP32 IP address is required' });
      const devices = await deviceService.connectNetworkDevice(host);
      res.json({ ok: true, data: devices });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.get('/network/status', async (req: Request, res: Response) => {
    try {
      const host = String(req.query.host || '');
      if (!host) return res.status(400).json({ ok: false, error: 'ESP32 IP address is required' });
      const status = await deviceService.getEsp32Status(host);
      res.json({ ok: true, data: status });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.post('/network/upload-model', async (req: Request, res: Response) => {
    try {
      const { host, modelPath } = req.body;
      if (!host) return res.status(400).json({ ok: false, error: 'ESP32 IP address is required' });
      if (!modelPath) return res.status(400).json({ ok: false, error: 'Model path is required' });
      const result = await deviceService.uploadModelToEsp32(host, modelPath);
      res.json({ ok: true, data: result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.post('/disconnect', async (_req: Request, res: Response) => {
    try {
      await deviceService.disconnect();
      res.json({ ok: true, message: 'Disconnected' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/devices/restart — restart device
  router.post('/restart', async (_req: Request, res: Response) => {
    try {
      await deviceService.restartDevice();
      res.json({ ok: true, message: 'Device restarting' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/devices/serial/send — send serial data
  router.post('/serial/send', async (req: Request, res: Response) => {
    try {
      const { data } = req.body;
      await deviceService.sendSerial(data);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // POST /api/devices/mock — removed: no mock devices; connect a real ESP32 via serial or IP.

  return router;
}
