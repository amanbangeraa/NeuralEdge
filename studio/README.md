# NeuralEdge Studio

**Embedded AI Development Environment** — build AI-powered embedded applications as simply as writing Arduino code.

---

## Architecture

```
studio/
├── backend/          Node.js + Express + WebSocket server
│   ├── src/
│   │   ├── server.ts           Entry point + HTTP server
│   │   ├── types/index.ts      Shared TypeScript types
│   │   ├── services/
│   │   │   ├── ProjectService.ts   Project lifecycle, scaffolding, file watching
│   │   │   ├── DeviceService.ts    Serial port, device connection, telemetry
│   │   │   ├── BuildService.ts     Incremental build pipeline (firmware + model)
│   │   │   ├── ModelService.ts     Model import, compile, optimize, deploy
│   │   │   └── TerminalService.ts  PTY terminal session management
│   │   ├── routes/
│   │   │   ├── projects.ts         GET/POST /api/projects
│   │   │   ├── devices.ts          GET/POST /api/devices
│   │   │   ├── models.ts           GET/POST /api/models
│   │   │   ├── build.ts            POST /api/build
│   │   │   └── terminal.ts         POST /api/terminal
│   │   ├── ws/
│   │   │   └── WebSocketManager.ts WebSocket → store event bridge
│   │   └── data/
│   │       └── boards.ts           Board definitions registry
│   └── toolchains/               Pre-built toolchain subsystem
│
├── frontend/         React 18 + TypeScript + Vite + Tailwind CSS
│   ├── src/
│   │   ├── main.tsx              React entry point
│   │   ├── App.tsx               Root layout + keyboard shortcuts
│   │   ├── store/useStore.ts     Zustand global state
│   │   ├── api/client.ts         Typed REST API wrappers
│   │   ├── hooks/
│   │   │   ├── useWebSocket.ts   WS connection + event dispatch
│   │   │   └── useResizable.ts   Drag-to-resize panels
│   │   ├── styles/globals.css    Tailwind base + NE design tokens
│   │   └── components/
│   │       ├── TopBar/           Status trinity, menu bar, quick actions
│   │       ├── Sidebar/          Rail + 10 panel implementations
│   │       │   └── panels/       Explorer, Models, Devices, Profiler,
│   │       │                     Training, Toolchains, Git, ...
│   │       ├── Editor/           CodeMirror 6 editor, tab bar, build toolbar
│   │       ├── BottomPanel/      Terminal, Serial, Output, Profiler,
│   │       │                     FPGA Monitor, Model Console
│   │       ├── RightPanel/       Context docs, device info, AI assistant
│   │       ├── Welcome/          Home screen + New Project Wizard
│   │       ├── CommandPalette/   Ctrl+Shift+P command search
│   │       └── ui/               StatusDot, UsageBar, Toast, Modal, Tooltip
│
└── scripts/
    ├── dev.sh        Development startup (backend + frontend)
    └── build.sh      Production build
```

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm 9+

### Install & Run (Development)

```bash
cd studio

# Install all dependencies
npm run install:all

# Start dev servers
npm run dev
```

- Frontend: http://localhost:5173
- Backend API: http://localhost:3001/api
- WebSocket: ws://localhost:3001/ws

### Production Build

```bash
cd studio
npm run build
npm run start    # serves on port 3001
```

---

## API Reference

### Projects

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/projects | List recent projects |
| POST | /api/projects | Create new project |
| POST | /api/projects/open | Open existing project |
| GET | /api/projects/:id/files | File tree |
| GET | /api/projects/:id/files/* | Read file |
| PUT | /api/projects/:id/files/* | Write file |
| PATCH | /api/projects/:id/config | Update config |

### Devices

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/devices | Connected devices |
| GET | /api/devices/ports | Available serial ports |
| GET | /api/devices/boards | Board definitions |
| POST | /api/devices/connect | Connect to port |
| POST | /api/devices/disconnect | Disconnect |
| POST | /api/devices/restart | Restart device |
| POST | /api/devices/mock | Start mock device (dev) |

### Models

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/models | List models |
| POST | /api/models/import | Import model file |
| POST | /api/models/:id/compile | Compile to .ne binary |
| POST | /api/models/:id/optimize | Optimize with profile |
| POST | /api/models/:id/benchmark | Run benchmark |
| POST | /api/models/:id/deploy | Deploy to accelerator |
| DELETE | /api/models/:id | Delete model |

### Build

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/build/state | Current build state |
| POST | /api/build | Build (firmware/model/all) |
| POST | /api/build/deploy | Full deploy pipeline |
| POST | /api/build/abort | Abort current build |

---

## WebSocket Events

The WebSocket endpoint at `ws://localhost:3001/ws` streams real-time events:

| Event | Direction | Description |
|-------|-----------|-------------|
| `device:connected` | server → client | Device detected |
| `device:disconnected` | server → client | Device lost |
| `device:status` | server → client | Device state update |
| `serial:data` | server → client | Serial line received |
| `build:progress` | server → client | Build step update |
| `build:log` | server → client | Build log line |
| `build:complete` | server → client | Build finished |
| `deploy:complete` | server → client | Deploy finished |
| `profiler:metrics` | server → client | Live performance data |
| `model:compile:progress` | server → client | Compile step progress |
| `model:compile:complete` | server → client | Model ready |
| `terminal:data` | server → client | PTY output |
| `notification` | server → client | Toast notification |
| `terminal:input` | client → server | Keystrokes to PTY |
| `serial:send` | client → server | Send to device |

---

## Design System

### Color Palette

| Token | Hex | Usage |
|-------|-----|-------|
| `bg-deep` | `#0D0F14` | Shell, window chrome |
| `bg-surface` | `#13161D` | Panel backgrounds |
| `bg-raised` | `#1B1F2A` | Cards, inputs |
| `accent` | `#5E9BFF` | Primary actions, active states |
| `success` | `#4ADE80` | Connected, deployed, passing |
| `warning` | `#FBBF24` | Mismatch, compiling, staged |
| `error` | `#F87171` | Failed, disconnected |
| `fpga` | `#A78BFA` | All FPGA/accelerator elements |
| `model` | `#34D399` | All AI model elements |

### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+Shift+E` | Explorer |
| `Ctrl+Shift+M` | Model Manager |
| `Ctrl+Shift+D` | Device Manager |
| `Ctrl+Shift+G` | Git |
| `Ctrl+B` | Build |
| `Ctrl+Shift+R` | Deploy All |
| `Ctrl+Shift+F` | Flash Firmware |
| `Ctrl+Shift+U` | Upload Model |
| `Ctrl+`` ` | Toggle Terminal |
| `Ctrl+N` | New Project |
| `Ctrl+S` | Save File |
| `Esc` | Close overlays |

---

## Project Structure (Generated)

Every NeuralEdge project scaffolds this structure:

```
my_project/
├── src/                  Firmware source files
│   └── main.cpp          Template starter (language-aware)
├── include/              Header files
├── models/               Model files (.tflite, .onnx, .ne)
├── training/             Training scripts
├── datasets/             Training data
├── assets/               Images, audio samples
├── config/
│   └── project.json      Runtime configuration
├── build/                Compiled artifacts (gitignored)
├── firmware/
│   └── platformio.ini    PlatformIO configuration
├── neuraledge.json        Project manifest
├── README.md
└── .gitignore
```

---

## neuraledge.json Manifest

```json
{
  "project": {
    "name": "my_detector",
    "version": "1.0.0",
    "type": "object_detection",
    "language": "cpp"
  },
  "board": {
    "id": "esp32dev",
    "framework": "arduino",
    "uploadPort": "/dev/ttyUSB0"
  },
  "accelerator": {
    "id": "neuraledge-x1",
    "backend": "fpga_offload",
    "connection": "spi"
  },
  "model": {
    "source": "models/yolo_nano.tflite",
    "compiled": "models/yolo_nano_compiled.ne",
    "format": "tflite",
    "quantization": "int8"
  },
  "build": {
    "optimization": "balanced",
    "incremental": true
  }
}
```
