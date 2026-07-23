/**
 * NeuralEdge Studio — Global State Store (Zustand)
 */

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

// ─── Types (mirrored from backend) ───────────────────────────────────────────

export type SidebarPanel =
  | 'explorer'
  | 'models'
  | 'devices'
  | 'deploy'
  | 'profiler'
  | 'training'
  | 'datasets'
  | 'toolchains'
  | 'git'
  | 'settings'
  | null;

export type BottomTab =
  | 'terminal'
  | 'serial'
  | 'output'
  | 'problems'
  | 'runtime-logs'
  | 'deploy-logs'
  | 'profiler'
  | 'fpga-monitor'
  | 'model-console';

export interface EditorTab {
  id: string;
  path: string;
  name: string;
  language: string;
  content: string;
  isDirty: boolean;
}

export interface Toast {
  id: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
  timestamp: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  type: string;
  lastOpened: string;
  hasDevice: boolean;
  hasModel: boolean;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  config: any;
  lastOpened: string;
}

export interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  extension?: string;
  size?: number;
  modified?: string;
  children?: FileNode[];
}

export interface MCUDevice {
  id: string;
  displayName: string;
  board: string;
  port: string;
  baudRate: number;
  firmwareVersion: string | null;
  status: string;
  ramUsed: number;
  ramTotal: number;
  flashUsed: number;
  flashTotal: number;
  wifiConnected: boolean;
  wifiIp: string | null;
  wifiSsid: string | null;
  lastSeen: string;
}

export interface AcceleratorDevice {
  id: string;
  displayName: string;
  linkType: string;
  linkSpeed: number;
  runtimeVersion: string | null;
  status: string;
  clockMhz: number;
  temperatureC: number | null;
  dspUsage: number;
  bramUsage: number;
  currentModel: string | null;
  health: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  format: string;
  sourcePath: string;
  compiledPath: string | null;
  status: string;
  inputTensors: any[];
  outputTensors: any[];
  fileSizeBytes: number;
  compiledSizeBytes: number | null;
  estimatedLatencyMs: number | null;
  estimatedFps: number | null;
  estimatedFpgaUtil: number | null;
  quantization: string | null;
  backend: string | null;
  deployed: boolean;
  createdAt: string;
  benchmarkResults: any | null;
}

export interface BuildState {
  status: 'idle' | 'building' | 'success' | 'error';
  startedAt: string | null;
  completedAt: string | null;
  steps: BuildStep[];
  firmwareChanged: boolean;
  modelChanged: boolean;
  totalDurationMs: number | null;
}

export interface BuildStep {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped';
  startedAt: string | null;
  completedAt: string | null;
  log: string[];
  error: string | null;
}

export interface ProfilerMetrics {
  fps: number;
  inferenceLatencyMs: number;
  cpuUsage: number;
  fpgaUtil: number;
  bramUtil: number;
  dspUtil: number;
  uartTransferMs: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  stackUsedBytes: number;
  stackTotalBytes: number;
  timestamp: string;
}

export interface SerialLine {
  id: string;
  line: string;
  timestamp: string;
  isNESDK: boolean;
  isWarning: boolean;
  isError: boolean;
}

// ─── Store Interface ──────────────────────────────────────────────────────────

interface NeuralEdgeStore {
  // Layout
  activeSidebarPanel: SidebarPanel;
  sidebarWidth: number;
  rightPanelOpen: boolean;
  rightPanelWidth: number;
  bottomPanelOpen: boolean;
  bottomPanelHeight: number;
  activeBottomTab: BottomTab;

  // Editor
  editorTabs: EditorTab[];
  activeTabId: string | null;

  // Project
  activeProject: Project | null;
  recentProjects: ProjectSummary[];
  fileTree: FileNode[];
  isLoadingFileTree: boolean;

  // Device
  mcu: MCUDevice | null;
  accelerator: AcceleratorDevice | null;
  serialLines: SerialLine[];
  availablePorts: any[];

  // Models
  models: ModelInfo[];

  // Build
  buildState: BuildState;
  buildLogs: string[];
  deployLogs: string[];

  // Profiler
  profilerMetrics: ProfilerMetrics | null;
  profilerHistory: ProfilerMetrics[];
  profilerLive: boolean;

  // UI
  toasts: Toast[];
  showNewProjectWizard: boolean;
  commandPaletteOpen: boolean;

  // Actions — Layout
  setActiveSidebarPanel: (panel: SidebarPanel) => void;
  setSidebarWidth: (w: number) => void;
  setRightPanelOpen: (open: boolean) => void;
  setBottomPanelOpen: (open: boolean) => void;
  setActiveBottomTab: (tab: BottomTab) => void;

  // Actions — Editor
  openEditorTab: (tab: Omit<EditorTab, 'id'>) => void;
  closeEditorTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateTabContent: (id: string, content: string) => void;
  markTabClean: (id: string) => void;

  // Actions — Project
  setActiveProject: (project: Project | null) => void;
  setRecentProjects: (projects: ProjectSummary[]) => void;
  setFileTree: (tree: FileNode[]) => void;

  // Actions — Device
  setMCU: (mcu: MCUDevice | null) => void;
  setAccelerator: (accel: AcceleratorDevice | null) => void;
  addSerialLine: (line: SerialLine) => void;
  clearSerial: () => void;
  setAvailablePorts: (ports: any[]) => void;

  // Actions — Models
  setModels: (models: ModelInfo[]) => void;
  updateModel: (model: ModelInfo) => void;
  removeModel: (id: string) => void;

  // Actions — Build
  setBuildState: (state: BuildState) => void;
  addBuildLog: (line: string) => void;
  addDeployLog: (line: string) => void;
  clearBuildLogs: () => void;

  // Actions — Profiler
  setProfilerMetrics: (metrics: ProfilerMetrics) => void;
  setProfilerLive: (live: boolean) => void;

  // Actions — UI
  addToast: (message: string, level?: Toast['level']) => void;
  removeToast: (id: string) => void;
  setShowNewProjectWizard: (show: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

// ─── Store Implementation ─────────────────────────────────────────────────────

let toastIdCounter = 0;
let tabIdCounter = 0;

export const useStore = create<NeuralEdgeStore>()(
  subscribeWithSelector((set, get) => ({
    // ── Layout defaults ──────────────────────────────────────────────────────
    activeSidebarPanel: 'explorer',
    sidebarWidth: 280,
    rightPanelOpen: true,
    rightPanelWidth: 300,
    bottomPanelOpen: true,
    bottomPanelHeight: 220,
    activeBottomTab: 'terminal',

    // ── Editor ───────────────────────────────────────────────────────────────
    editorTabs: [],
    activeTabId: null,

    // ── Project ──────────────────────────────────────────────────────────────
    activeProject: null,
    recentProjects: [],
    fileTree: [],
    isLoadingFileTree: false,

    // ── Device ───────────────────────────────────────────────────────────────
    mcu: null,
    accelerator: null,
    serialLines: [],
    availablePorts: [],

    // ── Models ───────────────────────────────────────────────────────────────
    models: [],

    // ── Build ─────────────────────────────────────────────────────────────────
    buildState: {
      status: 'idle',
      startedAt: null,
      completedAt: null,
      steps: [],
      firmwareChanged: false,
      modelChanged: false,
      totalDurationMs: null,
    },
    buildLogs: [],
    deployLogs: [],

    // ── Profiler ─────────────────────────────────────────────────────────────
    profilerMetrics: null,
    profilerHistory: [],
    profilerLive: false,

    // ── UI ───────────────────────────────────────────────────────────────────
    toasts: [],
    showNewProjectWizard: false,
    commandPaletteOpen: false,

    // ── Actions — Layout ─────────────────────────────────────────────────────
    setActiveSidebarPanel: (panel) =>
      set(s => ({
        activeSidebarPanel: s.activeSidebarPanel === panel ? null : panel,
      })),
    setSidebarWidth: (w) => set({ sidebarWidth: w }),
    setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
    setBottomPanelOpen: (open) => set({ bottomPanelOpen: open }),
    setActiveBottomTab: (tab) => set({ activeBottomTab: tab, bottomPanelOpen: true }),

    // ── Actions — Editor ─────────────────────────────────────────────────────
    openEditorTab: (tab) => {
      const existing = get().editorTabs.find(t => t.path === tab.path);
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
      const id = `tab-${++tabIdCounter}`;
      set(s => ({
        editorTabs: [...s.editorTabs, { ...tab, id }],
        activeTabId: id,
      }));
    },
    closeEditorTab: (id) =>
      set(s => {
        const tabs = s.editorTabs.filter(t => t.id !== id);
        let activeTabId = s.activeTabId;
        if (activeTabId === id) {
          const idx = s.editorTabs.findIndex(t => t.id === id);
          activeTabId = tabs[Math.min(idx, tabs.length - 1)]?.id || null;
        }
        return { editorTabs: tabs, activeTabId };
      }),
    setActiveTab: (id) => set({ activeTabId: id }),
    updateTabContent: (id, content) =>
      set(s => ({
        editorTabs: s.editorTabs.map(t =>
          t.id === id ? { ...t, content, isDirty: true } : t
        ),
      })),
    markTabClean: (id) =>
      set(s => ({
        editorTabs: s.editorTabs.map(t =>
          t.id === id ? { ...t, isDirty: false } : t
        ),
      })),

    // ── Actions — Project ────────────────────────────────────────────────────
    setActiveProject: (project) => set({ activeProject: project }),
    setRecentProjects: (projects) => set({ recentProjects: projects }),
    setFileTree: (tree) => set({ fileTree: tree }),

    // ── Actions — Device ─────────────────────────────────────────────────────
    setMCU: (mcu) => set({ mcu }),
    setAccelerator: (accelerator) => set({ accelerator }),
    addSerialLine: (line) =>
      set(s => ({
        serialLines: [...s.serialLines.slice(-999), line],
      })),
    clearSerial: () => set({ serialLines: [] }),
    setAvailablePorts: (ports) => set({ availablePorts: ports }),

    // ── Actions — Models ─────────────────────────────────────────────────────
    setModels: (models) => set({ models }),
    updateModel: (model) =>
      set(s => ({
        models: s.models.some(m => m.id === model.id)
          ? s.models.map(m => m.id === model.id ? model : m)
          : [...s.models, model],
      })),
    removeModel: (id) =>
      set(s => ({ models: s.models.filter(m => m.id !== id) })),

    // ── Actions — Build ──────────────────────────────────────────────────────
    setBuildState: (state) => set({ buildState: state }),
    addBuildLog: (line) =>
      set(s => ({ buildLogs: [...s.buildLogs.slice(-1999), line] })),
    addDeployLog: (line) =>
      set(s => ({ deployLogs: [...s.deployLogs.slice(-1999), line] })),
    clearBuildLogs: () => set({ buildLogs: [], deployLogs: [] }),

    // ── Actions — Profiler ───────────────────────────────────────────────────
    setProfilerMetrics: (metrics) =>
      set(s => ({
        profilerMetrics: metrics,
        profilerHistory: [...s.profilerHistory.slice(-119), metrics],
      })),
    setProfilerLive: (live) => set({ profilerLive: live }),

    // ── Actions — UI ─────────────────────────────────────────────────────────
    addToast: (message, level = 'info') => {
      const id = `toast-${++toastIdCounter}`;
      set(s => ({ toasts: [...s.toasts, { id, message, level, timestamp: Date.now() }] }));
      setTimeout(() => {
        set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }));
      }, 4000);
    },
    removeToast: (id) =>
      set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
    setShowNewProjectWizard: (show) => set({ showNewProjectWizard: show }),
    setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  }))
);
