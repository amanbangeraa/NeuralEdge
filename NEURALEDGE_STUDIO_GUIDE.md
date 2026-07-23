# NeuralEdge Studio — User Guide

> Embedded AI Development Environment for ESP32 + NeuralEdge FPGA Accelerator.
> Write firmware. Import models. Deploy. Profile. All in one place.

---

## Starting the IDE

```bash
cd studio
npm run install:all   # first time only
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## The Interface at a Glance

```
┌─────────────────────────────────────────────────────────────────┐
│  TOP BAR  — File Edit View ... │ Project · Device · Model │ 🚀  │
├──┬──────────┬────────────────────────────────────────┬──────────┤
│  │          │                                        │          │
│S │ SIDEBAR  │           CODE EDITOR                  │  RIGHT   │
│I │  PANEL   │                                        │  PANEL   │
│D │          │    (tabs, syntax highlighting,         │  (docs + │
│E │ Explorer │     save with Ctrl+S)                  │   AI     │
│B │  Models  │                                        │  assist) │
│A │  Devices │────────────────────────────────────────│          │
│R │  Profiler│  BUILD TOOLBAR  Build│Flash│Deploy│Stop│          │
│  │  Training│  ●────●────●────●────●────●   pipeline │          │
│  │  Git ...  ├────────────────────────────────────────┤          │
│  │          │  BOTTOM PANEL  Terminal│Serial│Output.. │          │
└──┴──────────┴────────────────────────────────────────┴──────────┘
```

### Top Bar — Status Trinity
The center of the top bar always shows three things:

| Badge | What it shows | Click action |
|-------|---------------|--------------|
| **Project name** | Active project | Open project settings |
| **Device badge** | ESP32 + green/red dot | Open Device panel |
| **Model badge** | Deployed model name | Open Model panel |

A purple **NeuralEdge-X1** chip indicator appears when the FPGA accelerator is connected, showing live DSP utilization.

### Sidebar Rail
The vertical icon strip on the far left. Click any icon to open/close that panel. Drag the divider between the sidebar and editor to resize.

| Icon | Panel | Shortcut |
|------|-------|----------|
| 📁 | Explorer | `Ctrl+Shift+E` |
| 🧠 | AI Models | `Ctrl+Shift+M` |
| 💻 | Devices | `Ctrl+Shift+D` |
| 🚀 | Deploy | — |
| 📊 | Profiler | — |
| 🎓 | Training | — |
| 🗄️ | Datasets | — |
| 🔧 | Toolchains | — |
| 🌿 | Git | `Ctrl+Shift+G` |
| ⚙️ | Settings | — |

### Build Toolbar
Sits just below the editor. Always visible.

```
[ Build ]  [ Flash ⚡ ]  [ Upload Model 📦 ]  [ Deploy 🚀 ]  [ Stop ■ ]
  ●──────────●──────────●────────────●──────────●──────────●
Firmware   Model    Package      Flash     Upload    Verify
```

Each dot fills green as its step completes. Red on failure.

---

## Workflow 1 — First Project (5 minutes)

### Step 1 — Create a project

Press `Ctrl+N` or click **+ New Project** on the welcome screen.

The 4-step wizard asks:

1. **Name + Template** — pick *Object Detection*, *MNIST Digit*, *Blank*, etc.
2. **Board** — ESP32 DevKit, ESP32-S3, STM32, Raspberry Pi Pico, etc.
3. **AI Setup** — select *NeuralEdge-X1* accelerator + *FPGA Offload* backend.
4. **Summary** — review and click **Create Project**.

The IDE scaffolds a complete project in seconds:

```
my_project/
  src/main.cpp          ← starter firmware, ready to edit
  models/               ← drop .tflite / .onnx here
  firmware/platformio.ini
  neuraledge.json       ← project manifest
```

### Step 2 — Write firmware

Click `src/main.cpp` in the Explorer. The template already has the SDK calls:

```cpp
NeuralEdge nn;
Camera cam;

void setup() {
  nn.begin();
  cam.begin(QVGA);
}

void loop() {
  Frame f = cam.capture();
  Result r = nn.run(f);   // ⚡ runs on FPGA — no UART/SPI code needed
  Serial.println(r.label);
}
```

Edit, then **`Ctrl+S`** to save.

> The Right Panel shows live SDK docs for whatever function your cursor is on.
> Lines with `nn.run()` show an inline hint: `⚡ runs on NeuralEdge-X1 · ~18ms · 62% FPGA`.

### Step 3 — Import a model

Open the **AI Models** panel (`Ctrl+Shift+M`), click **Import**, and drag in a `.tflite` or `.onnx` file.

The panel shows:
- Input/output tensor shapes
- Estimated latency and FPS
- Estimated FPGA utilization

Click **Options** to choose quantization (INT8 recommended) and optimization profile, then click **Compile**.

Progress streams in the **Output** tab at the bottom.

### Step 4 — Connect your ESP32

Open the **Devices** panel (`Ctrl+Shift+D`).

- Click **Scan** to list serial ports.
- Select your port and click **Connect**.

The top bar device badge turns **green**. The Accelerator card appears below the MCU card, showing FPGA health, clock speed, and BRAM/DSP usage.

> **No hardware?** Click **Mock** to start a simulated device with live telemetry. Useful for developing the UI and model pipeline without physical hardware.

### Step 5 — Deploy

Click **Deploy 🚀** in the build toolbar (or `Ctrl+Shift+R`).

The pipeline runs automatically:
1. Builds firmware with PlatformIO
2. Compiles model to `.ne` binary for the accelerator
3. Packages artifacts
4. Flashes firmware to ESP32
5. Uploads model to NeuralEdge accelerator
6. Verifies checksums

When all six dots are green, your device is running.

---

## Workflow 2 — AI Engineer (no firmware knowledge)

You only care about the model. The IDE handles the firmware.

1. Press `Ctrl+N` → pick any template → select your board → click through wizard.
2. Skip the code editor entirely.
3. Open **AI Models** → Import your `.onnx` or `.tflite`.
4. Click **Compile** → watch progress → click **Benchmark** to see estimated numbers.
5. Click **Optimize** and compare Speed / Balanced / Size profiles.
6. Plug in hardware → **Connect** in Devices panel.
7. Click **Deploy** — the IDE builds minimal template firmware automatically.
8. Open **Model Console** (bottom panel) to see streaming inference results.

You never write a line of C++.

---

## Workflow 3 — Embedded Engineer (no AI knowledge)

You know Arduino. You don't know TFLite.

1. Create a project with the **Object Detection** template on **ESP32 DevKit**.
2. The starter `main.cpp` already calls `nn.run()` — treat it like any other Arduino library call.
3. The pre-compiled template model uploads automatically.
4. Open **Serial Monitor** (bottom panel) → see `[detect] person @ 94%`.
5. To swap the model: open AI Models → Import → Compile → Deploy. Done.

You never touch quantization, UART packets, or FPGA registers.

---

## Panels in Detail

### Explorer
Full project file tree. Click any file to open it in a tab. Supports `.cpp`, `.h`, `.py`, `.rs`, `.json`, `.md`, `.tflite`, `.onnx`.

### AI Models
Each model card shows:

```
🧠 yolo_nano.tflite                          [Deployed]
   Format: TFLITE  Size: 1.2MB  Compiled: 890KB
   Input: 96×96×3  Output: [1×10×6]
   Latency: ~18ms  FPS: ~55  FPGA: 62%
   [ Graph ] [ Benchmark ] [ Optimize ] [ Redeploy ]
```

**Status badges:**
- 🟡 *Not Compiled* — imported but not yet processed
- 🔵 *Compiling* — build in progress
- ✅ *Compiled* — ready to deploy
- 🟢 *Deployed* — live on accelerator

### Devices

Two cards — **MCU** and **AI Accelerator**:

**MCU card** shows:
- Port, baud rate, firmware version
- RAM and Flash usage bars
- Wi-Fi IP address
- Buttons: Monitor · Flash · Restart · Disconnect

**Accelerator card** (purple theme) shows:
- SPI link speed, runtime version
- Clock MHz, temperature
- DSP and BRAM usage bars
- Currently loaded model
- Health status

### Profiler
Live metrics streamed from the device:

| Metric | Description |
|--------|-------------|
| FPS | Inference frames per second |
| Latency (ms) | End-to-end inference time |
| CPU % | ESP32 utilization |
| FPGA Util | NeuralEdge accelerator usage |
| BRAM / DSP | FPGA resource consumption |
| UART/SPI | Transport layer overhead |
| Heap / Stack | ESP32 memory |

Sparkline charts update in real time. Click **Snapshot** to save a report to `project/profiler_reports/`.

### Training
Built-in training for quick experiments:

1. Set epochs, batch size, learning rate, architecture.
2. Click **Start Training**.
3. Loss and accuracy charts update live each epoch.
4. Click **Export TFLite** when done — model goes straight to AI Models panel.

### Git
Stage files, write a commit message, commit, and push — without leaving the IDE.

### Toolchains
Shows installed status of PlatformIO, Python, ESP-IDF, Vivado, CMake, Rust, Node, Git. Click **Install** on any missing tool.

---

## Bottom Panel Tabs

| Tab | Use for |
|-----|---------|
| **Terminal** | Run any command — `pio run`, `python train.py`, `git log` |
| **Serial Monitor** | Live ESP32 serial output, color-coded. Send commands. |
| **Output** | Build compiler output |
| **Problems** | Errors and warnings with file + line links |
| **Runtime Logs** | NeuralEdge SDK log stream |
| **Deploy Logs** | Full deployment pipeline log |
| **Profiler** | Compact live charts (also in sidebar) |
| **FPGA Monitor** | Raw FPGA register table (advanced) |
| **Model Console** | Inference results parsed from serial — structured rows |

Open any tab by clicking it. The active tab has a blue underline.

---

## Right Panel

Context-aware. Updates based on your cursor position.

- **Cursor in `nn.run()`** → shows SDK docs for that function
- **Cursor in sensor code** → shows relevant hardware docs
- **Model selected** → shows input/output shape, latency estimate
- **Device connected** → shows RAM/Flash bars

**AI Assistant** (always at bottom of right panel):
Ask anything in plain English. Try:
- *"How does nn.run() work?"*
- *"What is INT8 quantization?"*
- *"How do I read a camera frame?"*
- *"Explain FPGA offload"*

---

## Command Palette

Press **`Ctrl+Shift+P`** from anywhere.

Start typing to filter commands:

```
> deploy
  ├─ Deploy All          Ctrl+Shift+R
  ├─ Flash Firmware      Ctrl+Shift+F
  └─ Upload Model        Ctrl+Shift+U

> model
  ├─ Open Model Manager  Ctrl+Shift+M
  └─ Import Model

> connect mock
  └─ Connect Mock Device
```

---

## Color System

Everything in the IDE uses a consistent color language:

| Color | Meaning |
|-------|---------|
| 🔵 Blue (`#5E9BFF`) | Active states, primary actions, buttons |
| 🟢 Green (`#4ADE80`) | Connected, deployed, passing |
| 🟡 Amber (`#FBBF24`) | Warning, compiling, staged |
| 🔴 Red (`#F87171`) | Error, disconnected, failed |
| 🟣 Purple (`#A78BFA`) | **Everything FPGA** — accelerator metrics, register map |
| 🩵 Teal (`#34D399`) | **Everything AI model** — model cards, inference results |

Purple = accelerator world. Teal = model world. At a glance you always know which domain you're looking at.

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+N` | New Project |
| `Ctrl+S` | Save file |
| `Ctrl+B` | Build firmware |
| `Ctrl+Shift+R` | Deploy all |
| `Ctrl+Shift+F` | Flash firmware only |
| `Ctrl+Shift+U` | Upload model only |
| `Ctrl+`` ` | Toggle Terminal |
| `Ctrl+Shift+E` | Explorer |
| `Ctrl+Shift+M` | AI Models |
| `Ctrl+Shift+D` | Devices |
| `Ctrl+Shift+G` | Git |
| `Esc` | Close any overlay |

---

## neuraledge.json

Every project has one. You rarely edit it manually — the IDE keeps it in sync.

```json
{
  "project":     { "name": "my_detector", "type": "object_detection" },
  "board":       { "id": "esp32dev", "framework": "arduino" },
  "accelerator": { "id": "neuraledge-x1", "backend": "fpga_offload" },
  "model":       { "source": "models/yolo.tflite", "quantization": "int8" },
  "build":       { "optimization": "balanced", "incremental": true }
}
```

`incremental: true` means only changed parts rebuild. If only the model changed, firmware is not re-flashed.

---

## Tips

- **Resize any panel** by dragging its edge.
- **Close the right panel** by clicking `×` — gives more editor space.
- **Collapse bottom panel** by clicking the `∨` arrow or clicking the active tab again.
- **Multiple editor tabs** — click a file in Explorer to open it. Middle-click to close.
- **Dirty indicator** — a small amber dot on a tab means unsaved changes.
- **SDK inline hints** — the purple comments (`⚡ runs on NeuralEdge-X1`) are live performance estimates pulled from the last profiler snapshot. Toggle with `View → Toggle SDK Hints`.
- **Mock device** — use it whenever you want to work on the IDE without hardware. All telemetry is simulated realistically.


---

## End-to-End Example — MNIST Digit Classifier

This walks through every part of the IDE using a real model that already exists in this repository (`models/model_mlp_int8.tflite`). No training required. Run it in order to verify the full flow works on your machine.

**What you will do:**
1. Start the IDE
2. Create a project
3. Import the pre-built model
4. Connect a mock device (no hardware needed)
5. Build and deploy
6. Read inference results in the Model Console
7. Watch live profiler metrics

---

### Step 1 — Start the IDE

```bash
cd studio
npm run install:all   # first time only — takes ~2 min
npm run dev
```

Open **http://localhost:5173**.

You should see the Welcome screen with *New Project* and recent projects.

---

### Step 2 — Create the project

Press **`Ctrl+N`**.

Fill in the wizard:

| Field | Value |
|-------|-------|
| Project Name | `mnist_demo` |
| Location | leave as default |
| Template | **Blank Project** |
| Board | **ESP32 DevKit V1** |
| Framework | **Arduino** |
| Language | **C++** |
| Accelerator | **NeuralEdge-X1** |
| Backend | **FPGA Offload** |

Click **Next** through all four steps, then **Create Project**.

The Explorer opens showing:

```
mnist_demo/
  src/main.cpp     ← opens automatically
  models/
  firmware/platformio.ini
  neuraledge.json
```

---

### Step 3 — Write the inference loop

`src/main.cpp` is already open. Replace its contents with:

```cpp
#include "NeuralEdge.h"

NeuralEdge nn;

void setup() {
  Serial.begin(115200);
  nn.begin();
  Serial.println("[NE] MNIST demo ready");
}

void loop() {
  // Send 784 zeros as a test input (blank 28x28 image)
  float input[784] = {};
  Result r = nn.run(input, 784);   // ⚡ runs on NeuralEdge-X1

  Serial.printf("[detect] class=%d label=%s confidence=%.2f latency=%dms\n",
    r.classId, r.label, r.confidence, r.latencyMs);

  delay(1000);
}
```

Save with **`Ctrl+S`**.

Notice the Right Panel updates to show SDK docs for `nn.run()`. The inline hint next to the call reads:

```
⚡ runs on NeuralEdge-X1 · estimated ~18ms · 62% FPGA
```

---

### Step 4 — Import the model

Open the **AI Models** panel — click the brain icon in the sidebar or press **`Ctrl+Shift+M`**.

Click **Import**. In the file picker, navigate to:

```
<repo root>/models/model_mlp_int8.tflite
```

The model card appears immediately:

```
🧠 model_mlp_int8.tflite              [Not Compiled]
   Format: TFLITE   Size: 14KB
   Input:  [1 × 784]  int8
   Output: [1 × 10]   int8
   Est. Latency: ~5ms   Est. FPS: ~200
   Est. FPGA Util: 28%
```

Click **Options** and confirm the settings:

| Setting | Value |
|---------|-------|
| Quantization | INT8 |
| Target | NeuralEdge-X1 |
| Optimization | Balanced |

Click **Compile**.

Watch the **Output** tab at the bottom fill with compile steps:

```
[model] Parsing model graph...
[model] Validating operators...
[model] Applying int8 quantization...
[model] Generating NPU instruction set...
[model] Compilation complete
```

The card badge changes to **Compiled** (green).

---

### Step 5 — Connect a mock device

Open the **Devices** panel (`Ctrl+Shift+D`).

Scroll down and click **Mock**. The top bar instantly shows:

```
mnist_demo  ·  ESP32 DevKit (Mock)  🟢  ·  model_mlp_int8.tflite
```

Two cards fill in:

**MCU card:**
```
🟢 ESP32 DevKit (Mock)
   Port: /dev/ttyUSB0  Firmware: v1.2.0
   RAM  ████████░░  45%
   Flash ████░░░░░  22%
   WiFi: 192.168.1.42
```

**AI Accelerator card (purple):**
```
🟢 NeuralEdge-X1 (Mock)
   SPI @ 40MHz  Runtime: v2.1.0
   Clock: 200MHz   Temp: 42°C
   DSP  ██████░░░░  60%
   BRAM ████░░░░░░  51%
   Model: — (not yet deployed)
   ● Nominal
```

The profiler also starts streaming — open the **Profiler** panel to see the live charts.

---

### Step 6 — Deploy

Click the **Deploy 🚀** button in the build toolbar below the editor.

The pipeline steps animate one by one:

```
Firmware ──●── Model ──●── Package ──●── Flash ──●── Upload ──●── Verify
  ✓ Build     ✓ Compile   ✓ Package    ✓ Flash     ✓ Upload    ✓ Verify
```

Each dot turns green as it completes. The deploy logs stream in the **Deploy Logs** tab:

```
[firmware] Building firmware...
[firmware] RAM: 45.2KB / 320KB   Flash: 892KB / 4MB
[model]    Uploading model to NeuralEdge accelerator...
[upload]   Model uploaded and verified
[verify]   ✓ Firmware checksum OK
[verify]   ✓ Model checksum OK
[verify]   ✓ Accelerator responding
Deployment verified successfully
```

The top bar shows `✓ Success` in green. The Accelerator card now shows:

```
Model: model_mlp_int8_compiled.ne
```

---

### Step 7 — Read inference results

Click the **Model Console** tab in the bottom panel.

Inference results stream in parsed rows:

```
TIME        CLASS   LABEL   CONFIDENCE   LATENCY
12:04:31    0       "0"     73.1%        4.8ms
12:04:32    0       "0"     72.9%        4.7ms
12:04:33    0       "0"     73.4%        4.9ms
```

All zeros input predicts class `0` — expected, since a blank 28×28 image looks most like the digit zero.

Also open the **Serial Monitor** tab. You will see the raw output:

```
[NE] MNIST demo ready
[detect] class=0 label=0 confidence=0.73 latency=5ms
[detect] class=0 label=0 confidence=0.73 latency=5ms
```

---

### Step 8 — Watch the profiler

Open the **Profiler** sidebar panel (bar chart icon).

Live numbers update every second:

```
FPS: 198     Latency: 5.1ms    CPU: 12%

FPGA / Accelerator
  Util  ██████░░░░  60%
  BRAM  ████░░░░░░  51%
  DSP   ████░░░░░░  47%
  UART/SPI: 1.2ms transfer

Memory
  Heap  ████████░░  45KB / 320KB
  Stack ██░░░░░░░░  8KB  / 32KB
```

The sparkline chart shows FPS history over the last 2 minutes.

---

### Step 9 — Test the terminal

Press **`` Ctrl+` ``** to open the terminal. Click **+** to create a new session.

Run the host status check directly from the IDE:

```bash
python host/host.py status --ip 192.168.1.42
```

Expected:

```
[status] Model ready : ✓ yes
[status] Backend     : fpga_offload
[status] FPGA link   : ✓ up
[status] Model info  : MLP 784->64->32->10
[status] Free heap   : 187432 B
```

Then run a manual inference:

```bash
python host/host.py infer \
  --ip 192.168.1.42 \
  --input "$(python -c "print(','.join(['0.0']*784))")"
```

Expected:

```
[infer] Backend:    fpga_offload
[infer] Class:      0 (0)
[infer] Confidence: 0.7314
[infer] Latency:    4821 µs  (4.82 ms)
```

---

### What you just tested

| Part of the IDE | Where you saw it |
|-----------------|-----------------|
| New Project Wizard | Step 2 |
| Code editor + SDK hints | Step 3 |
| AI Models panel — import | Step 4 |
| AI Models panel — compile | Step 4 |
| Devices panel — mock device | Step 5 |
| Top bar status trinity | Step 5 |
| Build toolbar + pipeline | Step 6 |
| Deploy Logs tab | Step 6 |
| Model Console tab | Step 7 |
| Serial Monitor tab | Step 7 |
| Profiler panel | Step 8 |
| Integrated terminal | Step 9 |
| Right Panel context docs | Step 3 |

Every core feature exercised. Total time: **under 10 minutes**, no physical hardware required.

---

### Next steps

- **Use a real device** — follow `MODEL_TRAINING_AND_UPLOAD.md` to flash the ESP32 and Basys3, then reconnect using a real serial port instead of Mock.
- **Train your own model** — open the Training panel, configure epochs and architecture, click Start, then Export TFLite directly into the project.
- **Try a different template** — create a new project with *Object Detection* and a camera model to see the full vision pipeline.
