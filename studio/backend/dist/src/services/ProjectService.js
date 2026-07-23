"use strict";
/**
 * ProjectService — manages project lifecycle, scaffolding, file watching
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectService = void 0;
const path_1 = __importDefault(require("path"));
const fs_extra_1 = __importDefault(require("fs-extra"));
const uuid_1 = require("uuid");
const chokidar_1 = __importDefault(require("chokidar"));
const events_1 = require("events");
const PROJECT_TEMPLATES = {
    object_detection: 'Object Detection',
    face_recognition: 'Face Recognition',
    gesture_recognition: 'Gesture Recognition',
    keyword_spotting: 'Keyword Spotting',
    industrial_monitoring: 'Industrial Monitoring',
    vision: 'Vision',
    blank: 'Blank Project',
};
// Starter firmware for each template
const TEMPLATE_MAIN_CPP = {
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
};
class ProjectService extends events_1.EventEmitter {
    projects = new Map();
    activeProject = null;
    watcher = null;
    recentProjectsPath;
    constructor() {
        super();
        this.recentProjectsPath = path_1.default.join(process.env.HOME || process.env.USERPROFILE || '.', '.neuraledge', 'recent_projects.json');
        this.loadRecentProjects();
    }
    async loadRecentProjects() {
        try {
            if (await fs_extra_1.default.pathExists(this.recentProjectsPath)) {
                const data = await fs_extra_1.default.readJson(this.recentProjectsPath);
                if (Array.isArray(data)) {
                    for (const p of data) {
                        if (await fs_extra_1.default.pathExists(p.path)) {
                            this.projects.set(p.id, p);
                        }
                    }
                }
            }
        }
        catch {
            // first run, no recent projects
        }
    }
    async saveRecentProjects() {
        await fs_extra_1.default.ensureDir(path_1.default.dirname(this.recentProjectsPath));
        const list = Array.from(this.projects.values()).map(p => ({
            id: p.id,
            name: p.name,
            path: p.path,
            config: p.config,
            lastOpened: p.lastOpened,
        }));
        await fs_extra_1.default.writeJson(this.recentProjectsPath, list, { spaces: 2 });
    }
    // ─── Create Project ───────────────────────────────────────────────────────
    async createProject(name, location, type, boardId, framework, language, acceleratorId, backend) {
        const projectPath = path_1.default.join(location, name.replace(/\s+/g, '_'));
        await fs_extra_1.default.ensureDir(projectPath);
        const config = {
            project: {
                name,
                version: '1.0.0',
                type,
                language: language,
                description: `${PROJECT_TEMPLATES[type]} project`,
                created: new Date().toISOString(),
                modified: new Date().toISOString(),
            },
            board: {
                id: boardId,
                displayName: boardId,
                framework: framework,
                uploadPort: null,
                buildFlags: [],
            },
            accelerator: {
                id: acceleratorId || 'neuraledge-x1',
                displayName: 'NeuralEdge-X1',
                backend: backend || 'fpga_offload',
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
        const project = {
            id: (0, uuid_1.v4)(),
            name,
            path: projectPath,
            config,
            lastOpened: new Date().toISOString(),
        };
        this.projects.set(project.id, project);
        await this.saveRecentProjects();
        return project;
    }
    async scaffoldProject(projectPath, config, type) {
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
            await fs_extra_1.default.ensureDir(path_1.default.join(projectPath, dir));
        }
        // Write neuraledge.json
        await fs_extra_1.default.writeJson(path_1.default.join(projectPath, 'neuraledge.json'), config, { spaces: 2 });
        // Write starter main file
        const mainContent = TEMPLATE_MAIN_CPP[type];
        await fs_extra_1.default.writeFile(path_1.default.join(projectPath, 'src', 'main.cpp'), mainContent, 'utf-8');
        // Write README
        await fs_extra_1.default.writeFile(path_1.default.join(projectPath, 'README.md'), `# ${config.project.name}\n\n${config.project.description}\n\nCreated with NeuralEdge Studio.\n`, 'utf-8');
        // Write .gitignore
        await fs_extra_1.default.writeFile(path_1.default.join(projectPath, '.gitignore'), `build/\n.pio/\n__pycache__/\n*.pyc\n*.o\n*.d\n.DS_Store\n`, 'utf-8');
        // Write platformio.ini
        if (config.board.framework === 'arduino' || config.board.framework === 'esp-idf') {
            await fs_extra_1.default.writeFile(path_1.default.join(projectPath, 'firmware', 'platformio.ini'), `[env:${config.board.id}]\nplatform = espressif32\nboard = ${config.board.id}\nframework = ${config.board.framework}\nmonitor_speed = 115200\nlib_deps =\n    ArduinoJson@^7.0.0\n`, 'utf-8');
        }
        // Write config/project.json
        await fs_extra_1.default.writeJson(path_1.default.join(projectPath, 'config', 'project.json'), { sensors: [], wifi: { ssid: '', password: '' }, logging: { level: 'info' } }, { spaces: 2 });
    }
    // ─── Open Project ─────────────────────────────────────────────────────────
    async openProject(projectPath) {
        const configPath = path_1.default.join(projectPath, 'neuraledge.json');
        if (!await fs_extra_1.default.pathExists(configPath)) {
            throw new Error('Not a NeuralEdge project: neuraledge.json not found');
        }
        const config = await fs_extra_1.default.readJson(configPath);
        const existing = Array.from(this.projects.values()).find(p => p.path === projectPath);
        const project = {
            id: existing?.id || (0, uuid_1.v4)(),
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
    async getFileTree(projectId) {
        const project = this.projects.get(projectId);
        if (!project)
            throw new Error(`Project not found: ${projectId}`);
        return this.buildFileTree(project.path, project.path);
    }
    async buildFileTree(basePath, rootPath) {
        const entries = await fs_extra_1.default.readdir(basePath, { withFileTypes: true });
        const nodes = [];
        const IGNORE = new Set(['.git', '.pio', '__pycache__', 'node_modules', 'dist']);
        for (const entry of entries) {
            if (IGNORE.has(entry.name))
                continue;
            const fullPath = path_1.default.join(basePath, entry.name);
            const relativePath = path_1.default.relative(rootPath, fullPath);
            if (entry.isDirectory()) {
                nodes.push({
                    name: entry.name,
                    path: relativePath,
                    type: 'directory',
                    children: await this.buildFileTree(fullPath, rootPath),
                });
            }
            else {
                const stat = await fs_extra_1.default.stat(fullPath);
                nodes.push({
                    name: entry.name,
                    path: relativePath,
                    type: 'file',
                    extension: path_1.default.extname(entry.name).slice(1),
                    size: stat.size,
                    modified: stat.mtime.toISOString(),
                });
            }
        }
        return nodes.sort((a, b) => {
            if (a.type !== b.type)
                return a.type === 'directory' ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
    }
    // ─── File Operations ──────────────────────────────────────────────────────
    async readFile(projectId, filePath) {
        const project = this.projects.get(projectId);
        if (!project)
            throw new Error('Project not found');
        const absPath = path_1.default.join(project.path, filePath);
        return fs_extra_1.default.readFile(absPath, 'utf-8');
    }
    async writeFile(projectId, filePath, content) {
        const project = this.projects.get(projectId);
        if (!project)
            throw new Error('Project not found');
        const absPath = path_1.default.join(project.path, filePath);
        await fs_extra_1.default.ensureDir(path_1.default.dirname(absPath));
        await fs_extra_1.default.writeFile(absPath, content, 'utf-8');
        // Update modified timestamp
        project.config.project.modified = new Date().toISOString();
        await fs_extra_1.default.writeJson(path_1.default.join(project.path, 'neuraledge.json'), project.config, { spaces: 2 });
        this.emit('file:changed', { projectId, filePath });
    }
    async createFile(projectId, filePath) {
        const project = this.projects.get(projectId);
        if (!project)
            throw new Error('Project not found');
        const absPath = path_1.default.join(project.path, filePath);
        await fs_extra_1.default.ensureDir(path_1.default.dirname(absPath));
        await fs_extra_1.default.writeFile(absPath, '', 'utf-8');
        this.emit('file:created', { projectId, filePath });
    }
    async deleteFile(projectId, filePath) {
        const project = this.projects.get(projectId);
        if (!project)
            throw new Error('Project not found');
        const absPath = path_1.default.join(project.path, filePath);
        await fs_extra_1.default.remove(absPath);
        this.emit('file:deleted', { projectId, filePath });
    }
    // ─── Watchers ─────────────────────────────────────────────────────────────
    startWatching(projectPath) {
        if (this.watcher) {
            this.watcher.close();
        }
        this.watcher = chokidar_1.default.watch(projectPath, {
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
    getRecentProjects() {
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
    getProject(id) {
        return this.projects.get(id);
    }
    getActiveProject() {
        return this.activeProject;
    }
    setActiveProject(id) {
        const project = this.projects.get(id);
        if (project) {
            this.activeProject = project;
            project.lastOpened = new Date().toISOString();
        }
    }
    async updateProjectConfig(id, config) {
        const project = this.projects.get(id);
        if (!project)
            throw new Error('Project not found');
        project.config = { ...project.config, ...config };
        project.config.project.modified = new Date().toISOString();
        await fs_extra_1.default.writeJson(path_1.default.join(project.path, 'neuraledge.json'), project.config, { spaces: 2 });
        this.projects.set(id, project);
        await this.saveRecentProjects();
        this.emit('project:updated', project);
        return project;
    }
}
exports.ProjectService = ProjectService;
//# sourceMappingURL=ProjectService.js.map