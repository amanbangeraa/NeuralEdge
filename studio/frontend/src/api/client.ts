/**
 * API Client — typed wrappers around backend REST endpoints
 */

import axios from 'axios';

const BASE = '/api';

const http = axios.create({
  baseURL: BASE,
  timeout: 30000,
});

// ─── Projects ────────────────────────────────────────────────────────────────

export const projectsApi = {
  list: () => http.get('/projects').then(r => r.data.data),

  get: (id: string) => http.get(`/projects/${id}`).then(r => r.data.data),

  create: (payload: {
    name: string;
    location?: string;
    type?: string;
    boardId?: string;
    framework?: string;
    language?: string;
    acceleratorId?: string;
    backend?: string;
  }) => http.post('/projects', payload).then(r => r.data.data),

  open: (path: string) =>
    http.post('/projects/open', { path }).then(r => r.data.data),

  getFileTree: (id: string) =>
    http.get(`/projects/${id}/files`).then(r => r.data.data),

  readFile: (id: string, filePath: string) =>
    http.get(`/projects/${id}/files/${filePath}`).then(r => r.data.data),

  writeFile: (id: string, filePath: string, content: string) =>
    http.put(`/projects/${id}/files/${filePath}`, { content }).then(r => r.data),

  updateConfig: (id: string, config: any) =>
    http.patch(`/projects/${id}/config`, config).then(r => r.data.data),
};

// ─── Devices ─────────────────────────────────────────────────────────────────

export const devicesApi = {
  getConnected: () => http.get('/devices').then(r => r.data.data),

  getPorts: () => http.get('/devices/ports').then(r => r.data.data),

  getBoards: () => http.get('/devices/boards').then(r => r.data.data),

  connect: (port: string, baudRate?: number) =>
    http.post('/devices/connect', { port, baudRate }).then(r => r.data.data),

  connectNetwork: (host: string) =>
    http.post('/devices/network/connect', { host }).then(r => r.data.data),

  getNetworkStatus: (host: string) =>
    http.get('/devices/network/status', { params: { host } }).then(r => r.data.data),

  uploadModelToNetwork: (host: string, modelPath: string) =>
    http.post('/devices/network/upload-model', { host, modelPath }, { timeout: 60000 }).then(r => r.data.data),

  disconnect: () =>
    http.post('/devices/disconnect').then(r => r.data),

  restart: () =>
    http.post('/devices/restart').then(r => r.data),

  sendSerial: (data: string) =>
    http.post('/devices/serial/send', { data }).then(r => r.data),

  startMock: () =>
    http.post('/devices/mock').then(r => r.data),
};

// ─── Models ──────────────────────────────────────────────────────────────────

export const modelsApi = {
  list: () => http.get('/models').then(r => r.data.data),

  get: (id: string) => http.get(`/models/${id}`).then(r => r.data.data),

  import: (file: File, projectPath?: string) => {
    const form = new FormData();
    form.append('model', file);
    if (projectPath) form.append('projectPath', projectPath);
    return http.post('/models/import', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    }).then(r => r.data.data);
  },

  compile: (id: string, opts?: any) =>
    http.post(`/models/${id}/compile`, opts).then(r => r.data.data),

  optimize: (id: string, profile: string) =>
    http.post(`/models/${id}/optimize`, { profile }).then(r => r.data.data),

  benchmark: (id: string) =>
    http.post(`/models/${id}/benchmark`).then(r => r.data.data),

  deploy: (id: string) =>
    http.post(`/models/${id}/deploy`).then(r => r.data.data),

  delete: (id: string) =>
    http.delete(`/models/${id}`).then(r => r.data),
};

// ─── Build ───────────────────────────────────────────────────────────────────

export const buildApi = {
  getState: () => http.get('/build/state').then(r => r.data.data),

  build: (projectId: string, mode?: string) =>
    http.post('/build', { projectId, mode }).then(r => r.data.data),

  flash: (projectId: string) =>
    http.post('/build/flash', { projectId }).then(r => r.data.data),

  deploy: (projectId: string) =>
    http.post('/build/deploy', { projectId }).then(r => r.data.data),

  abort: () =>
    http.post('/build/abort').then(r => r.data),
};

// ─── Terminal ─────────────────────────────────────────────────────────────────

export const terminalApi = {
  getSessions: () => http.get('/terminal').then(r => r.data.data),

  create: (name?: string, projectId?: string) =>
    http.post('/terminal', { name, projectId }).then(r => r.data.data),

  write: (id: string, data: string) =>
    http.post(`/terminal/${id}/write`, { data }).then(r => r.data),

  resize: (id: string, cols: number, rows: number) =>
    http.post(`/terminal/${id}/resize`, { cols, rows }).then(r => r.data),

  kill: (id: string) =>
    http.delete(`/terminal/${id}`).then(r => r.data),
};

// ─── Toolchains ──────────────────────────────────────────────────────────────

export const toolchainsApi = {
  list: () => http.get('/toolchains').then(r => r.data.data),
};

// ─── Health ───────────────────────────────────────────────────────────────────

export const healthApi = {
  check: () => http.get('/health').then(r => r.data),
};
