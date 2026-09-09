/**
 * ProjectService — manages project lifecycle, scaffolding, file watching
 */

import path from 'path';
import fs from 'fs-extra';
import { v4 as uuidv4 } from 'uuid';
import chokidar, { FSWatcher } from 'chokidar';
import { EventEmitter } from 'events';
import {
  Project,
  ProjectConfig,
  ProjectSummary,
  ProjectType,
  FileNode,
} from '../types';

const PROJECT_TEMPLATES: Record<ProjectType, string> = {
  object_detection: 'Object Detection',
  face_recognition: 'Face Recognition',
  gesture_recognition: 'Gesture Recognition',
  keyword_spotting: 'Keyword Spotting',
  industrial_monitoring: 'Industrial Monitoring',
  vision: 'Vision',
  thermal_webui: 'Thermal Detection Web UI',
  blank: 'Blank Project',
};

// Starter firmware for each template
const TEMPLATE_MAIN_CPP: Record<ProjectType, string> = {
  object_detection: `#include "NeuralEdge.h"
#include "Camera.h"

NeuralEdge nn;
Camera cam;

void setup() {
  Serial.begin(115200);
  nn.begin();
  cam.begin(QVGA);  // 320x240
  Serial.println("[NE] Object Detection ready");
}

void loop() {
  Frame frame = cam.capture();
  Result result = nn.run(frame);  // ⚡ runs on NeuralEdge accelerator

  if (result.confidence > 0.5f) {
    Serial.printf("[detect] %s @ %.2f%%\\n", result.label, result.confidence * 100.0f);
  }

  delay(50);
}
`,
  face_recognition: `#include "NeuralEdge.h"
#include "Camera.h"

NeuralEdge nn;
Camera cam;

void setup() {
  Serial.begin(115200);
  nn.begin();
  cam.begin(QQVGA);  // 160x120
  Serial.println("[NE] Face Recognition ready");
}

void loop() {
  Frame frame = cam.capture();
  FaceResult result = nn.runFaceRecognition(frame);  // ⚡ accelerated

  if (result.detected) {
    Serial.printf("[face] id=%d confidence=%.2f\\n", result.faceId, result.confidence);
  }

  delay(33);
}
`,
  gesture_recognition: `#include "NeuralEdge.h"
#include "IMU.h"

NeuralEdge nn;
IMU imu;

void setup() {
  Serial.begin(115200);
  nn.begin();
  imu.begin();
  Serial.println("[NE] Gesture Recognition ready");
}

void loop() {
  GestureWindow window = imu.readWindow(64);  // 64 samples
  GestureResult result = nn.runGesture(window);  // ⚡ accelerated

  if (result.confidence > 0.7f) {
    Serial.printf("[gesture] %s\\n", result.label);
  }

  delay(10);
}
`,
  keyword_spotting: `#include "NeuralEdge.h"
#include "Microphone.h"

NeuralEdge nn;
Microphone mic;

void setup() {
  Serial.begin(115200);
  nn.begin();
  mic.begin(16000);  // 16 kHz
  Serial.println("[NE] Keyword Spotting ready");
}

void loop() {
  AudioFrame frame = mic.readFrame(1024);
  KeywordResult result = nn.runKeyword(frame);  // ⚡ accelerated

  if (result.keyword != "silence" && result.confidence > 0.8f) {
    Serial.printf("[keyword] '%s' detected\\n", result.keyword);
  }
}
`,
  industrial_monitoring: `#include "NeuralEdge.h"
#include "Sensors.h"

NeuralEdge nn;
VibrationSensor vibration;
ThermalSensor thermal;

void setup() {
  Serial.begin(115200);
  nn.begin();
  vibration.begin();
  thermal.begin();
  Serial.println("[NE] Industrial Monitor ready");
}

void loop() {
  SensorBundle sensors = {
    .vibration = vibration.read(),
    .temperature = thermal.readCelsius(),
    .timestamp = millis()
  };

  AnomalyResult result = nn.runAnomalyDetection(sensors);  // ⚡ accelerated

  if (result.isAnomaly) {
    Serial.printf("[ALERT] Anomaly score=%.3f type=%s\\n", result.score, result.type);
  }

  delay(100);
}
`,
  vision: `#include "NeuralEdge.h"
#include "Camera.h"

NeuralEdge nn;
Camera cam;

void setup() {
  Serial.begin(115200);
  nn.begin();
  cam.begin(QVGA);
  Serial.println("[NE] Vision Pipeline ready");
}

void loop() {
  Frame frame = cam.capture();
  Result result = nn.run(frame);  // ⚡ runs on NeuralEdge accelerator

  Serial.printf("[vision] class=%s score=%.3f latency=%dms\\n",
    result.label, result.confidence, result.latencyMs);

  delay(33);
}
`,
  blank: `#include "NeuralEdge.h"

NeuralEdge nn;

void setup() {
  Serial.begin(115200);
  nn.begin();
  Serial.println("[NE] Project ready");
}

void loop() {
  // Your code here
  delay(1000);
}
`,
  thermal_webui: `import struct
import cv2
import numpy as np
import requests
from flask import Flask, render_template_string, request, jsonify

app = Flask(__name__)

# Thermal model patch size expected by FPGA (32x32 = 1024 floats)
PATCH_SIZE = 32

@app.route("/")
def index():
    return "<h1>NeuralEdge Thermal WebUI Running</h1>"

@app.route("/api/infer", methods=["POST"])
def infer():
    if "image" not in request.files or "ip" not in request.form:
        return jsonify({"ok": False, "message": "Missing image file or ESP32 IP"}), 400

    esp32_ip = request.form["ip"].strip()
    image_bytes = request.files["image"].read()

    # Process image
    nparr = np.frombuffer(image_bytes, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_GRAYSCALE)
    resized = cv2.resize(frame, (PATCH_SIZE, PATCH_SIZE))
    float_vals = (resized.flatten().astype(np.float32) / 255.0).tolist()

    buf = struct.pack(f"{len(float_vals)}f", *float_vals)
    resp = requests.post(f"http://{esp32_ip}/infer", data=buf, headers={"Content-Type": "application/octet-stream"}, timeout=10.0)
    return jsonify(resp.json())

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
`,
};

export class ProjectService extends EventEmitter {
  private projects: Map<string, Project> = new Map();
  private activeProject: Project | null = null;
  private watcher: FSWatcher | null = null;
  private recentProjectsPath: string;

  constructor() {
    super();
    this.recentProjectsPath = path.join(
      process.env.HOME || process.env.USERPROFILE || '.',
      '.neuraledge',
      'recent_projects.json'
    );
    this.loadRecentProjects();
  }

  private async loadRecentProjects(): Promise<void> {
    try {
      if (await fs.pathExists(this.recentProjectsPath)) {
        const data = await fs.readJson(this.recentProjectsPath);
        if (Array.isArray(data)) {
          for (const p of data) {
            if (await fs.pathExists(p.path)) {
              this.projects.set(p.id, p);
            }
          }
        }
      }
    } catch {
      // first run, no recent projects
    }
  }

  private async saveRecentProjects(): Promise<void> {
    await fs.ensureDir(path.dirname(this.recentProjectsPath));
    const list = Array.from(this.projects.values()).map(p => ({
      id: p.id,
      name: p.name,
      path: p.path,
      config: p.config,
      lastOpened: p.lastOpened,
    }));
    await fs.writeJson(this.recentProjectsPath, list, { spaces: 2 });
  }

  // ─── Create Project ───────────────────────────────────────────────────────

  async createProject(
    name: string,
    location: string,
    type: ProjectType,
    boardId: string,
    framework: string,
    language: string,
    acceleratorId: string,
    backend: string
  ): Promise<Project> {
    const projectPath = path.join(location, name.replace(/\s+/g, '_'));
    await fs.ensureDir(projectPath);

    const config: ProjectConfig = {
      project: {
        name,
        version: '1.0.0',
        type,
        language: language as 'cpp' | 'python' | 'rust',
        description: `${PROJECT_TEMPLATES[type]} project`,
        created: new Date().toISOString(),
        modified: new Date().toISOString(),
      },
      board: {
        id: boardId,
        displayName: boardId,
        framework: framework as 'arduino' | 'esp-idf' | 'zephyr' | 'bare-metal',
        uploadPort: null,
        buildFlags: [],
      },
      accelerator: {
        id: acceleratorId || 'neuraledge-x1',
        displayName: 'NeuralEdge-X1',
        backend: (backend as 'fpga_offload') || 'fpga_offload',
        connection: 'spi',
      },
      model: {
        source: null,
        compiled: null,
        format: null,
        quantization: null,
      },
      build: {
        flags: [],
        optimization: 'balanced',
        incremental: true,
      },
      toolchains: {},
    };

    // Scaffold directory structure
    await this.scaffoldProject(projectPath, config, type);

    const project: Project = {
      id: uuidv4(),
      name,
      path: projectPath,
      config,
      lastOpened: new Date().toISOString(),
    };

    this.projects.set(project.id, project);
    await this.saveRecentProjects();

    return project;
  }

  private async scaffoldProject(
    projectPath: string,
    config: ProjectConfig,
    type: ProjectType
  ): Promise<void> {
    const dirs = [
      'src',
      'include',
      'models',
      'training',
      'datasets',
      'assets',
      'config',
      'build',
      'firmware',
    ];

    for (const dir of dirs) {
      await fs.ensureDir(path.join(projectPath, dir));
    }

    // Write neuraledge.json
    await fs.writeJson(
      path.join(projectPath, 'neuraledge.json'),
      config,
      { spaces: 2 }
    );

    // Write starter main file
    const mainContent = TEMPLATE_MAIN_CPP[type];
    const mainFileName = config.project.language === 'python' ? 'main.py' : 'main.cpp';
    await fs.writeFile(
      path.join(projectPath, 'src', mainFileName),
      mainContent,
      'utf-8'
    );

    // Write README
    await fs.writeFile(
      path.join(projectPath, 'README.md'),
      `# ${config.project.name}\n\n${config.project.description}\n\nCreated with NeuralEdge Studio.\n`,
      'utf-8'
    );

    // Write .gitignore
    await fs.writeFile(
      path.join(projectPath, '.gitignore'),
      `build/\n.pio/\n__pycache__/\n*.pyc\n*.o\n*.d\n.DS_Store\n`,
      'utf-8'
    );

    // Write platformio.ini
    if (config.board.framework === 'arduino' || config.board.framework === 'esp-idf') {
      await fs.writeFile(
        path.join(projectPath, 'firmware', 'platformio.ini'),
        `[platformio]\nsrc_dir = \${PROJECT_DIR}/../src\ninclude_dir = \${PROJECT_DIR}/../include\n\n[env:${config.board.id}]\nplatform = espressif32\nboard = ${config.board.id}\nframework = ${config.board.framework}\nmonitor_speed = 115200\nlib_deps =\n    ArduinoJson@^7.0.0\n`,
        'utf-8'
      );
    }

    // Write config/project.json
    await fs.writeJson(
      path.join(projectPath, 'config', 'project.json'),
      { sensors: [], wifi: { ssid: '', password: '' }, logging: { level: 'info' } },
      { spaces: 2 }
    );
  }

  // ─── Open Project ─────────────────────────────────────────────────────────

  async openProject(projectPath: string): Promise<Project> {
    const configPath = path.join(projectPath, 'neuraledge.json');
    if (!await fs.pathExists(configPath)) {
      throw new Error('Not a NeuralEdge project: neuraledge.json not found');
    }

    const config: ProjectConfig = await fs.readJson(configPath);
    const existing = Array.from(this.projects.values()).find(p => p.path === projectPath);

    const project: Project = {
      id: existing?.id || uuidv4(),
      name: config.project.name,
      path: projectPath,
      config,
      lastOpened: new Date().toISOString(),
    };

    this.projects.set(project.id, project);
    this.activeProject = project;

    this.startWatching(projectPath);
    await this.saveRecentProjects();
    this.emit('project:opened', project);

    return project;
  }

  // ─── File Tree ────────────────────────────────────────────────────────────

  async getFileTree(projectId: string): Promise<FileNode[]> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    return this.buildFileTree(project.path, project.path);
  }

  private async buildFileTree(basePath: string, rootPath: string): Promise<FileNode[]> {
    const entries = await fs.readdir(basePath, { withFileTypes: true });
    const nodes: FileNode[] = [];

    const IGNORE = new Set(['.git', '.pio', '__pycache__', 'node_modules', 'dist']);

    for (const entry of entries) {
      if (IGNORE.has(entry.name)) continue;

      const fullPath = path.join(basePath, entry.name);
      const relativePath = path.relative(rootPath, fullPath);

      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: relativePath,
          type: 'directory',
          children: await this.buildFileTree(fullPath, rootPath),
        });
      } else {
        const stat = await fs.stat(fullPath);
        nodes.push({
          name: entry.name,
          path: relativePath,
          type: 'file',
          extension: path.extname(entry.name).slice(1),
          size: stat.size,
          modified: stat.mtime.toISOString(),
        });
      }
    }

    return nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  // ─── File Operations ──────────────────────────────────────────────────────

  async readFile(projectId: string, filePath: string): Promise<string> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Project not found');
    const absPath = path.join(project.path, filePath);
    return fs.readFile(absPath, 'utf-8');
  }

  async writeFile(projectId: string, filePath: string, content: string): Promise<void> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Project not found');
    const absPath = path.join(project.path, filePath);
    await fs.ensureDir(path.dirname(absPath));
    await fs.writeFile(absPath, content, 'utf-8');

    // Update modified timestamp
    project.config.project.modified = new Date().toISOString();
    await fs.writeJson(path.join(project.path, 'neuraledge.json'), project.config, { spaces: 2 });
    this.emit('file:changed', { projectId, filePath });
  }

  async createFile(projectId: string, filePath: string): Promise<void> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Project not found');
    const absPath = path.join(project.path, filePath);
    await fs.ensureDir(path.dirname(absPath));
    await fs.writeFile(absPath, '', 'utf-8');
    this.emit('file:created', { projectId, filePath });
  }

  async deleteFile(projectId: string, filePath: string): Promise<void> {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Project not found');
    const absPath = path.join(project.path, filePath);
    await fs.remove(absPath);
    this.emit('file:deleted', { projectId, filePath });
  }

  // ─── Watchers ─────────────────────────────────────────────────────────────

  private startWatching(projectPath: string): void {
    if (this.watcher) {
      this.watcher.close();
    }

    this.watcher = chokidar.watch(projectPath, {
      ignored: /(^|[\/\\])\.(git|pio)|node_modules|__pycache__/,
      persistent: true,
      ignoreInitial: true,
    });

    this.watcher
      .on('change', (filePath) => this.emit('fs:change', filePath))
      .on('add', (filePath) => this.emit('fs:add', filePath))
      .on('unlink', (filePath) => this.emit('fs:unlink', filePath));
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  getRecentProjects(): ProjectSummary[] {
    return Array.from(this.projects.values())
      .sort((a, b) => new Date(b.lastOpened).getTime() - new Date(a.lastOpened).getTime())
      .map(p => ({
        id: p.id,
        name: p.name,
        path: p.path,
        type: p.config.project.type,
        lastOpened: p.lastOpened,
        hasDevice: false,
        hasModel: !!p.config.model.source,
      }));
  }

  getProject(id: string): Project | undefined {
    return this.projects.get(id);
  }

  getActiveProject(): Project | null {
    return this.activeProject;
  }

  setActiveProject(id: string): void {
    const project = this.projects.get(id);
    if (project) {
      this.activeProject = project;
      project.lastOpened = new Date().toISOString();
    }
  }

  async updateProjectConfig(id: string, config: Partial<ProjectConfig>): Promise<Project> {
    const project = this.projects.get(id);
    if (!project) throw new Error('Project not found');

    project.config = { ...project.config, ...config };
    project.config.project.modified = new Date().toISOString();

    await fs.writeJson(
      path.join(project.path, 'neuraledge.json'),
      project.config,
      { spaces: 2 }
    );

    this.projects.set(id, project);
    await this.saveRecentProjects();
    this.emit('project:updated', project);

    return project;
  }
}
