# NeuralEdge

An embedded edge-AI stack that couples an **ESP32** microcontroller with a **Basys3 FPGA** soft-NPU. NeuralEdge lets you train models on a PC, push them to the device over Wi-Fi, and run inference through four interchangeable layers — from a plain HTTP call to a custom soft-NPU accelerator in programmable logic.

---

## Table of Contents

1. [What NeuralEdge Is](#1-what-neuraledge-is)
2. [Repository Layout](#2-repository-layout)
3. [Architecture Overview](#3-architecture-overview)
4. [Inference Backends](#4-inference-backends)
5. [Hardware Requirements & Wiring](#5-hardware-requirements--wiring)
6. [Getting Started From Scratch](#6-getting-started-from-scratch)
   - [6.1 Host / PC dependencies](#61-host--pc-dependencies)
   - [6.2 Build & flash the ESP32 firmware](#62-build--flash-the-esp32-firmware)
   - [6.3 Build & program the FPGA bitstream](#63-build--program-the-fpga-bitstream)
   - [6.4 Network: find your device](#64-network-find-your-device)
7. [Running Inference — Level by Level](#7-running-inference--level-by-level)
   - [Level 0 — HTTP REST (curl)](#level-0--http-rest-curl)
   - [Level 1 — Host CLI (`host/host.py`)](#level-1--host-cli-hosthostpy)
   - [Level 2 — Python SDK](#level-2--python-sdk)
   - [Level 3 — Firmware backends & FPGA offload](#level-3--firmware-backends--fpga-offload)
   - [Level 4 — Raw UART↔FPGA demo scripts](#level-4--raw-uartfpga-demo-scripts)
   - [Web UI — Thermal detection dashboard](#web-ui--thermal-detection-dashboard)
8. [Training Your Own Model & Uploading It](#8-training-your-own-model--uploading-it)
   - [8.1 MNIST MLP / CNN quick path](#81-mnist-mlp--cnn-quick-path)
   - [8.2 Thermal human-detection model](#82-thermal-human-detection-model)
   - [8.3 Custom datasets — what the pipeline expects](#83-custom-datasets--what-the-pipeline-expects)
   - [8.4 Verification](#84-verification)
9. [REST API Reference](#9-rest-api-reference)
10. [Model Storage & Catalog on the Device](#10-model-storage--catalog-on-the-device)
11. [Known Hardware Constraints](#11-known-hardware-constraints)
12. [Studio (IDE surface) & Toolchain Management](#12-studio-ide-surface--toolchain-management)
13. [Troubleshooting](#13-troubleshooting)
14. [Further Reading](#14-further-reading)

---

## 1. What NeuralEdge Is

NeuralEdge is a **full local edge-AI toolchain**: you train a neural network on your
desktop, convert it to an int8 TFLite artifact, upload it over Wi-Fi to an ESP32, and
then run inference either **on the ESP32 itself** (TFLite Micro) or **offloaded to a
soft-NPU implemented in the FPGA fabric** (Basys3 / Artix-7).

The three concrete compute targets are:

| Compute target | Where it runs | Typical use |
|---|---|---|
| **TFLite Micro** (ESP32) | On the MCU (`esp32dev` env, 48 KB arena) | Small models (`thermal_v1` ≈ 72 KB) — pure-MCU inference with no FPGA |
| **FPGA legacy descriptor** | Basys3 FPGA (UART) | Baked-weight descriptor models (`/model.json`): MNIST digits, thermal human detection |
| **FPGA-offload runtime NPU** | Basys3 FPGA (full-duplex SPI) | int8 TFLite graph streamed to the soft-NPU, layer by layer, at runtime |

All three targets are driven through **one backend-agnostic facade**
(`inference_engine.h`) so client code never cares which accelerator answered.
A multi-model LittleFS **catalog** on the ESP32 stores several models at once; a
runtime `select` switches the active model over HTTP.

Four client surfaces talk to the device:

- **HTTP dashboard** — served by the ESP32 at `http://<ip>/` (HTML).
- **`host/host.py`** — the primary CLI for train / export / upload / infer / verify.
- **Python SDK** (`sdk/python/neuraledge`) — a small typed client plus a `cli.py` wrapper.
- **Studio** — an IDE-style web app (React + Express) with project/toolchain/model management.

---

## 2. Repository Layout

```
NeuralEdge/
├── README.md                    ← this file
├── debug.md                     ← consolidated engineering notes (architecture, API, test plan)
├── CLAUDE_REPORT.md             ← heap-fragmentation / model-select analysis
├── DEEPSEEK_REPORT.md           ← hardware ceiling + scratch-buffer fix notes
├── firmware/                    ← ESP32 firmware (PlatformIO, Arduino core)
│   ├── platformio.ini           ← envs: esp32dev, esp32cam_ai_thinker, esp32s3_cam
│   ├── include/                 ← public headers (config.h aggregates ne_platform/*)
│   └── src/                     ← main.cpp, http_server.cpp, inference_engine.cpp,
│                                   fpga_offload.cpp, fpga_spi.cpp, api/*, device/*, runtime/*
├── rtl/                         ← Verilog for the FPGA soft-NPU
│   ├── top_npu.v                ← Basys3 top (full-SPI transport)
│   ├── top_basys3.v, mlp_accel.v, basys3_blink.v (older MLP/UART accelerators)
│   ├── npu/                     ← cmd_parser.v, sequencer.v, npu_core.v,
│   │                               gemm_engine.v, requant.v
│   ├── spi/                     ← spi_slave.v, spi_transport.v (SPI link)
│   ├── uart/                    ← uart_rx.v, uart_tx.v (legacy UART link)
│   └── hex/thermal/             ← quantized weights/bias $readmemh files
├── syn/                         ← Vivado Tcl scripts (build_npu.tcl → build_npu/top_npu.bit)
├── host/                        ← PC-side tooling
│   ├── host.py                  ← train/export/upload/fpga-descriptor/infer/verify/models/select/status
│   ├── infer_folder.py          ← batch image → HTTP inference over Wi-Fi
│   ├── thermal_detect.py        ← live/single/folder thermal demo via UART→FPGA
│   └── webcam_detect.py         ← live webcam digit demo via UART→FPGA
├── sdk/
│   ├── python/neuraledge/       ← NeuralEdge client (host:port, session, models, run…)
│   └── python/cli.py            ← SDK command-line wrapper
├── studio/                      ← IDE-style web surface (React frontend + Express backend)
├── training/                    ← PyTorch training scripts
│   ├── train.py                 ← DEPRECATED stage-1 trainer (use host.py train)
│   └── thermal/                 ← train_thermal.py, quantize_thermal.py
├── models/                      ← exported artifacts (.pt / .onnx / .tflite / labels)
├── scripts/ tools/ accelerators/ build_npu/  ← helpers, bitstream output, misc
└── toolchain/                   ← nextpnr-xilinx / prjxray OSS builds (optional FPGA path)
```

---

## 3. Architecture Overview

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ CLIENT SURFACES                                                               │
│  • HTTP dashboard (firmware/src/http_server.cpp → DASHBOARD_HTML)             │
│  • host/host.py   — CLI: train/export/upload/infer/verify/models/select       │
│  • sdk/python/neuraledge + cli.py — Python SDK + CLI (REST wrapper)            │
│  • studio (React + Express) — IDE surface w/ toolchain & device management     │
└───────────────────────────────────────────────────────────────────────────────┘
                                    │ REST (HTTP)
┌───────────────────────────────────────────────────────────────────────────────┐
│ ESP32 FIRMWARE  (env: esp32dev / esp32cam_ai_thinker / esp32s3_cam)           │
│                                                                               │
│  http_server.cpp → dashboard / legacy / sdk_api (/api/v1) routes              │
│        │                                                                      │
│  runtime_manager  (catalog-aware: list/select/active/labels + label remap)     │
│        │                                                                      │
│  inference_engine  (facade, backend-agnostic)                                 │
│        ├── TFLite Micro backend      (tflite_graph.cpp, .tflite on LittleFS)   │
│        ├── FPGA legacy descriptor    (model_descriptor.cpp, /model.json)       │
│        └── FPGA-offload runtime NPU  (fpga_offload.cpp — tflite graph over SPI)│
│        │                                                                      │
│  model_store    (LittleFS multi-model catalog: /models/catalog.json)           │
│  fpga_spi / fpga_transport → Basys3 soft-NPU (full-duplex SPI on PMOD JA)      │
└───────────────────────────────────────────────────────────────────────────────┘
                                    │ SPI (MOSI/MISO/SCK/CS_n)
┌───────────────────────────────────────────────────────────────────────────────┐
│ FPGA (Basys3 xc7a35t) — rtl/top_npu.v                                          │
│   spi_transport → cmd_parser → sequencer → npu_core                            │
│   ops: GEMM, DWCONV, MAXPOOL, AVGPOOL, LDW, PING, RESET, ARGMAX, RELU, RELU6    │
│   Built by syn/build_npu.tcl  →  build_npu/top_npu.bit                          │
└───────────────────────────────────────────────────────────────────────────────┘
```

Boot order inside [`main.cpp`](firmware/src/main.cpp:298):

1. **Reserve the model scratch buffer first** (`model_scratch_init()`) — before
   LittleFS/Wi-Fi/HTTP fragment the heap. Fatal if it cannot hold the largest catalog model.
2. Mount **LittleFS** (`huge_app.csv` partition, ~896 KB).
3. Connect **Wi-Fi** (3 attempts), else fall back to **soft-AP** `NeuralEdge`.
4. Start mDNS (`neuraledge.local`), then the optional camera + face labels.
5. **Restore the last active model** — priority:
   `catalog active id → legacy FPGA descriptor (/model.json) → legacy /model.tflite`.
6. Start the **HTTP server** on port 80.

---

## 4. Inference Backends

Backend selection is resolved when a model is loaded/selected. The runtime keeps a
registry and reports the active backend in `/status` and in every infer response.

| Backend | ID (in JSON) | Triggered by | Notes |
|---|---|---|---|
| FPGA legacy descriptor | `fpga` | Upload `/model.json` descriptor | Weights baked into the bitstream; host streams uint8 pixels; device returns a class index |
| TFLite Micro | `tflite` | Select/upload a `.tflite` catalog model | Runs entirely on the ESP32; needs `-DESP32_ENABLE_TFLITE` + a TFLite Micro arena (48 KB on `esp32dev`) |
| FPGA-offload NPU | `fpga_offload` | Select/upload a `.tflite` while the SPI link is up | Firmware walks the int8 TFLite graph and pushes each layer to the soft-NPU via 64-byte SPI commands |

---

## 5. Hardware Requirements & Wiring

### Bill of materials

| Item | Model / part | Purpose |
|---|---|---|
| MCU board | **ESP32-WROOM-32D / ESP32 dev board** (no PSRAM on the reference `esp32dev` target) | Hosts firmware, TFLite Micro, HTTP server |
| FPGA board | **Basys3** (Xilinx Artix-7 `xc7a35tcpg236-1`) | Runs the soft-NPU bitstream |
| USB cables | Micro-USB for each board | Power + flashing/programming |
| Wiring | 4 jumper wires (or a PMOD JA breakout) | SPI link between ESP32 and Basys3 |
| (optional) camera | OV2640 on `esp32cam_ai_thinker` / `esp32s3_cam` env | Face-recognition loop |

### SPI pin map — ESP32 ↔ Basys3 PMOD **JA** (full-SPI soft-NPU)

Reference: [`backend_config.h`](firmware/include/ne_platform/backend_config.h:1)

| ESP32 GPIO | ESP32 function | PMOD JA pin | Direction |
|---|---|---|---|
| GPIO 13 | MOSI | **JA1** | ESP32 → FPGA |
| GPIO 12 | MISO | **JA2** | FPGA → ESP32 |
| GPIO 14 | SCK  | **JA3** | ESP32 → FPGA |
| GPIO 15 | CS_n | **JA4** | ESP32 → FPGA (active low) |

Link parameters (see [`backend_config.h`](firmware/include/ne_platform/backend_config.h:16)):

- SPI **mode 0**, **4 MHz** (FPGA RTL allows SCK ≤ 8 MHz; 4 MHz gives the 100 MHz FPGA 25 cycles/edge).
- Handshake byte `0xA5`; max 4096 B per transfer; firmware chunks longer writes automatically.
- The **legacy UART accelerator path** (used by the demo scripts in §7 Level 4) uses
  UART2 instead — that hardware wiring is board-specific to each demo and does **not**
  require the SPI link above.

### Power

Power both boards over USB. If you use a bus-powered hub, ensure the ESP32 (and the
Basys3 if you draw current from its PMOD header) get enough current.

---

## 6. Getting Started From Scratch

### 6.1 Host / PC dependencies

```bash
# Python 3.10+
python -m venv .venv && source .venv/bin/activate
pip install pyserial numpy opencv-python requests   # demos + host CLI base

# For train/export/verify (PyTorch → ONNX → TFLite)
pip install torch torchvision onnx onnx2tf tensorflow

# PlatformIO for firmware builds
pip install platformio

# (optional, for FPGA bitstream) Vivado 2020.x+ or the OSS flow (see syn/build_npu.tcl)
# (optional, to program the Basys3) openFPGALoader — https://github.com/trabucayre/openFPGALoader
```

> `host/host.py` and the SDK lazy-import their heavy dependencies, so the base
> commands (`upload`, `infer`, `status`, `models`, `select`) only need `requests`.

### 6.2 Build & flash the ESP32 firmware

```bash
cd firmware
pio run -e esp32dev                      # compile
pio run -e esp32dev -t upload            # flash over USB (115200)
pio device monitor -b 115200             # watch boot logs
```

PlatformIO environments:

| Env | Board | Notes |
|---|---|---|
| `esp32dev` | ESP32 dev (no PSRAM) | TFLite Micro enabled, 48 KB arena, SPI soft-NPU link |
| `esp32cam_ai_thinker` | AI-Thinker ESP32-CAM | Adds camera + face path (`CAMERA_MODEL_AI_THINKER`) |
| `esp32s3_cam` | ESP32-S3 CAM | 8 MB flash, `qio_opi`, camera path |

Firmware Wi-Fi defaults are compiled into
[`network_config.h`](firmware/include/ne_platform/network_config.h:1) — edit these to
match your network before building:

```c
#define WIFI_SSID       "JustWhyy-Fi"
#define WIFI_PASSWORD   "3.1415926"
#define MDNS_HOSTNAME   "neuraledge"
#define AP_SSID         "NeuralEdge"
#define AP_PASSWORD     "neuralEdge123"
```

If the ESP32 cannot join your STA network within 30 s it opens a soft-AP named
`NeuralEdge` (`neuralEdge123`), and the dashboard/API is served from the AP gateway IP.

### 6.3 Build & program the FPGA bitstream

The soft-NPU lives in `rtl/top_npu.v` and is built with Vivado:

```bash
vivado -mode batch -source syn/build_npu.tcl     # → build_npu/top_npu.bit
```

Then program the Basys3 with **openFPGALoader** (over the on-board JTAG USB port):

```bash
openFPGALoader -b basys3 build_npu/top_npu.bit
```

> `syn/program_basys3.tcl` is the equivalent Vivado hardware-manager script if you
> prefer the GUI route. **You do not need the FPGA for TFLite Micro inference**
> (Level 1–3 host/SDK flows work against a flashed ESP32 alone). The FPGA is required
> for the legacy UART demos (Level 4) and for the `fpga_offload` backend. Also see the
> optional OSS toolchain under `toolchain/nextpnr-xilinx` (experimental Artix-7 flow).

### 6.4 Network: find your device

With mDNS enabled you can use the stable hostname:

```
http://neuraledge.local/         ← dashboard
http://neuraledge.local/status   ← JSON status
```

Or find the IP from the serial monitor line:

```
[HTTP] Server ready: http://192.168.1.23/
[HTTP] Stable hostname: http://neuraledge.local/
```

Throughout this README, `<IP>` means either `neuraledge.local` or the numeric address.

Quick sanity check:

```bash
curl http://neuraledge.local/status
# {"ok":true,"model_ready":false,"active_backend":"none","fpga_link":false,
#  "free_heap":...,"uptime_s":...,"active_model_id":null,"model_count":0}
```

---

## 7. Running Inference — Level by Level

There are five ways to run inference against the device. Start at **Level 0** if you
just want to poke the API, and move up for automation.

### Level 0 — HTTP REST (curl)

`POST /infer` accepts a **raw little-endian float32 byte buffer** — one float per input
value. The firmware quantizes internally if the active backend needs int8.

```bash
# 784 values for a 28×28 MNIST model — build the body in Python:
python -c "
import struct
vals = [0.0]*784            # replace with your real 28×28 normalized pixels
vals[392] = 1.0             # a tiny bump so argmax has something
open('/tmp/in.bin','wb').write(struct.pack(f'{len(vals)}f', *vals))
"
curl -s -X POST http://neuraledge.local/infer \
     --data-binary @/tmp/in.bin \
     -H 'Content-Type: application/octet-stream'
```

Response:

```json
{ "ok": true, "class": 7, "label": "7", "confidence": 0.8123,
  "latency_us": 2310, "backend": "tflite", "raw_outputs": [...] }
```

Dashboard + status + model management are also plain HTTP — see the
[full API table](#9-rest-api-reference).

### Level 1 — Host CLI (`host/host.py`)

The primary day-to-day tool. All device subcommands take `--ip`:

```bash
# Check the device
python host/host.py status --ip neuraledge.local

# List the model catalog
python host/host.py models --ip neuraledge.local

# Upload a TFLite model (optionally with a catalog id + labels)
python host/host.py upload --ip neuraledge.local \
    --model-path models/model_mlp_int8.tflite --model-id mlp

# Activate a catalog model
python host/host.py select --ip neuraledge.local --model-id mlp

# Run one inference: comma-separated float32 values
python host/host.py infer --ip neuraledge.local --input "0.0,0.1,…,0.0"
python host/host.py infer --ip neuraledge.local --input "0.0,…" --label-map labels.txt

# Build + upload a legacy FPGA descriptor (baked-weight path)
python host/host.py fpga-descriptor --ip neuraledge.local \
    --input-size 784 --num-classes 10 --labels "0,1,…,9"

# Verify device output against a local TFLite reference
python host/host.py verify --ip neuraledge.local \
    --model-path models/model_mlp_int8.tflite --input-file input.txt
```

Full subcommand reference (from the file's own CLI):

| Command | Purpose |
|---|---|
| `train` | Train MLP/CNN on MNIST → `models/model_<name>.pt` |
| `export` | `.pt → ONNX → SavedModel → .tflite` (float32, or full-int8 with `--quantize`) |
| `upload` | POST `.tflite` to the device (`--model-id`, `--labels` optional) |
| `fpga-descriptor` | Build/upload a descriptor JSON for the baked-weight FPGA backend |
| `infer` | Send raw float32 values to `POST /infer` |
| `verify` | Compare device top-1 against a local TFLite interpreter |
| `models` | List the on-device catalog |
| `select` | Activate a catalog model |
| `status` | Device health/backends/free heap/uptime |

### Level 2 — Python SDK

The SDK lives in `sdk/python/neuraledge` and targets the versioned `/api/v1` routes.
Import it directly in your own code:

```python
from neuraledge import NeuralEdge

client = NeuralEdge("neuraledge.local")          # or an IP string

client.connect()
print(client.health())

client.installModel("models/model_mlp_int8.tflite",
                    model_type="tflite", model_id="mlp",
                    labels="models/iris-species.labels.txt")
client.selectModel("mlp")

result = client.run([0.0] * 784, dtype="float32")   # generic float tensor
print(result["class_id"], result["label"], result["latency_us"])

client.listModels()
client.removeModel("mlp")
client.disconnect()
```

SDK methods (see [`client.py`](sdk/python/neuraledge/client.py:19)):

| Method | HTTP | Purpose |
|---|---|---|
| `connect()` / `disconnect()` | POST `/session/connect` / `/disconnect` | Open/close a stateless session |
| `deviceInfo()` | GET `/api/v1/…` info | Device name, runtime role, accelerator |
| `health()` | GET | Health + status snapshot |
| `listModels()` | GET `/models` | Installed catalog |
| `installModel(path, model_type, model_id, labels)` | POST `/upload` | Install `.tflite` or descriptor JSON |
| `selectModel(model_id)` | POST `/models/select` | Activate a model |
| `loadModel(model_id)` | — | Load model (alias path) |
| `removeModel(model_id)` | DELETE `/models/<id>` | Remove a model |
| `run(tensor, dtype, shape)` | POST `/infer` | Generic inference |
| `profile()` | — | Runtime profile info |

There is also a thin CLI wrapper:

```bash
python sdk/python/cli.py --ip neuraledge.local models
python sdk/python/cli.py --ip neuraledge.local install models/model_mlp_int8.tflite --model-id mlp
python sdk/python/cli.py --ip neuraledge.local select --model-id mlp
python sdk/python/cli.py --ip neuraledge.local run --input "0.0,0.1,…,0.0"
```

### Level 3 — Firmware backends & FPGA offload

This is the level where **where** the inference actually runs is chosen. The HTTP and
CLI surfaces stay identical; only the active backend differs.

**TFLite Micro (MCU-only).** Upload a `.tflite` model, select it, infer. Requires the
`esp32dev` build (`-DESP32_ENABLE_TFLITE`) and a model small enough for the RAM budget
(see [Known Hardware Constraints](#11-known-hardware-constraints)). Response
`backend` field reads `"tflite"`.

**FPGA-offload soft-NPU (full-SPI).** With the Basys3 programmed with
`build_npu/top_npu.bit` and the SPI link wired, selecting an int8 `.tflite` model makes
the runtime push the graph to the FPGA. The `sequencer` on the FPGA executes ops from
the [64-byte command set](firmware/include/fpga_offload.h:1)
(GEMM/DWCONV/MAXPOOL/AVGPOOL/LDW/ARGMAX/RELU/RELU6/PING/RESET); weights are streamed and
cached on-chip. Response `backend` reads `"fpga_offload"` and `/status` shows
`fpga_link: true`.

```bash
# Confirm the link is up
curl http://neuraledge.local/status   # fpga_link:true, active_backend:"fpga_offload"
python host/host.py infer --ip neuraledge.local --input "…"
```

**FPGA legacy descriptor (baked weights).** Upload a descriptor JSON
(`host.py fpga-descriptor`) describing input size, scale/zero-point, class count and
labels; weights are baked into the bitstream (see the thermal hex files in
`rtl/hex/thermal/`). Response `backend` reads `"fpga"`.

### Level 4 — Raw UART↔FPGA demo scripts

These are **direct-to-FPGA** demos that bypass the HTTP stack entirely — they stream
pixel bytes over UART to a Basys3 programmed with the matching baked-weight accelerator,
then read back a 1-byte class index. They need `pyserial`.

```bash
# Thermal human detection (1024 bytes → 1 byte: 0 = none, 1 = human)
python host/thermal_detect.py --port /dev/ttyUSB0                # live cam
python host/thermal_detect.py --port /dev/ttyUSB0 --image rtl/thermal.jpg
python host/thermal_detect.py --port /dev/ttyUSB0 --folder path/to/images/

# Webcam MNIST digit demo (32×32 uint8 → class byte)
python host/webcam_detect.py --port /dev/ttyUSB0
```

Preprocessing is identical to the models they drive:

- **thermal**: center 60 % crop → grayscale → 32×32 → flatten (1024 uint8).
- **webcam digits**: Otsu threshold → 32×32 → flatten.

> These scripts talk to the *legacy* UART accelerators (`rtl/top_basys3.v`,
> `rtl/mlp_accel.v`). For the current full-SPI soft-NPU path use the HTTP/SDK levels,
> which drive the FPGA through the ESP32 automatically.

### Web UI — Thermal detection dashboard

There are two browser surfaces:

1. **ESP32 dashboard** — open `http://<ip>/` for the built-in status/upload/infer page.
2. **Flask thermal web UI** ([`studio/projects/thermal_webui/app.py`](studio/projects/thermal_webui/app.py:1))
   — proxy that forwards uploaded thermal images to an ESP32 over the network
   (`POST /api/infer` with the ESP32 IP in the form):

```bash
pip install -r studio/projects/thermal_webui/requirements.txt
python studio/projects/thermal_webui/app.py      # serves on http://localhost:5000
```

---

## 8. Training Your Own Model & Uploading It

The whole loop — train → export → upload → select → verify — is covered by
`host/host.py`. Two example pipelines ship in the repo.

### 8.1 MNIST MLP / CNN quick path

```bash
# 1) Train (downloads MNIST into build/data)
python host/host.py train --model mlp          # or --model cnn
#    → models/model_mlp.pt

# 2) Export to TFLite
python host/host.py export --model mlp         # float32 → models/model_mlp.tflite
python host/host.py export --model mlp --quantize   # full-int8 → models/model_mlp_int8.tflite

# 3) Upload to the device (with a catalog id)
python host/host.py upload --ip neuraledge.local \
    --model-path models/model_mlp_int8.tflite --model-id mlp

# 4) Activate + run
python host/host.py select --ip neuraledge.local --model-id mlp
python host/host.py infer --ip neuraledge.local \
    --input "0.0,0.0,…,1.0,…"        # 784 normalized floats

# 5) Verify device vs. local reference
python host/host.py verify --ip neuraledge.local \
    --model-path models/model_mlp_int8.tflite --input-file mnist_sample.txt
```

**Export pipeline** (implemented in [`cmd_export`](host/host.py:166)):

```
PyTorch .pt
   │  torch.onnx.export (opset 18, legacy exporter)
   ▼
ONNX
   │  onnx2tf -i model.onnx -o build/onnx2tf_out_<name>/
   ▼
SavedModel + float32 .tflite
   │  tf.lite.TFLiteConverter.from_saved_model + representative dataset
   ▼  (only with --quantize)
full-int8 .tflite   ← int8 weights + activations + I/O
```

The `--quantize` path uses a representative MNIST stream
(`--int8-samples`, default 100) and restricts ops to `TFLITE_BUILTINS_INT8` with
`inference_input_type = inference_output_type = tf.int8`. **This is the artifact format
expected by the FPGA-offload runtime NPU.** float32 `.tflite` files still work on the
TFLite Micro backend.

### 8.2 Thermal human-detection model

The thermal accelerator is a 1024→64→32→2 MLP trained on 32×32 LLVIP thermal patches.
Everything lives under `training/thermal/`.

```bash
# 1) Train (needs training/thermal/data/patches_train.npz, patches_test.npz)
python training/thermal/train_thermal.py
#    → training/thermal/weights/mlp_thermal.pt

# 2) Quantize to fixed-point hex for the FPGA ($readmemh files)
python training/thermal/quantize_thermal.py
#    → rtl/hex/thermal/{weight,bias}_{l1,l2,l3}.hex
#      weights Q4.12 (scale 4096), biases Q8.8 (scale 256)

# 3) Rebuild the FPGA bitstream with the new hex files instantiated
vivado -mode batch -source syn/build_npu.tcl
# 4) Program the Basys3 (openFPGALoader over the on-board JTAG USB port)
openFPGALoader -b basys3 build_npu/top_npu.bit
# 5) Drive it from host/thermal_detect.py (Level 4)
```

### 8.3 Custom datasets — what the pipeline expects

To train your **own** classifier and deploy it to the NeuralEdge device:

1. **Match a supported topology.** The FPGA soft-NPU understands a fixed op set
   (GEMM/fully-connected, depthwise conv, max/avg pool, ReLU/ReLU6, argmax). Keep the
   network to linear/conv layers with those activations, small enough to fit the
   device's RAM and the FPGA weight BRAMs (≈128 K entries, 1 B each on the current core).
2. **Normalize inputs to [0,1] floats** for training, as the reference pipelines do
   (MNIST `(x/255 − mean)/std` is fine; the demo scripts scale by 1/255).
3. **Export** using the same `train → export --quantize` route. The easiest way is to
   drop your dataset into a PyTorch `DataLoader` mirroring
   [`cmd_train`](host/host.py:92) and reuse `cmd_export`, or write a model file that
   exports cleanly through `torch.onnx` opset 18 → `onnx2tf` → TFLite.
4. **Upload** with an id and a labels file, then **select** — the same steps as §8.1.

Baked-weight FPGA deployments (the legacy descriptor path) additionally require the
weights to be turned into hex with a `quantize_thermal.py`-style exporter and a
bitstream rebuild — that is a firmware-freeze tradeoff: changing the model means
re-synthesizing the FPGA.

### 8.4 Verification

- **Cross-check device vs. TensorFlow** on the same input:
  `host.py verify --ip … --model-path models/model_mlp_int8.tflite` prints the device
  class, the local class, and the max/mean absolute difference of the raw logits when
  the device returns `raw_outputs`.
- **Logit diff**: for the TFLite backend the device can return the full output vector,
  so you can bound the int8 error against the float reference.

---

## 9. REST API Reference

All routes are served by the ESP32 (port 80). The canonical table (from
[`debug.md` §6](debug.md:243)):

| Method & Path | Purpose | Request | Response highlights |
|---|---|---|---|
| `GET /` | Dashboard HTML | — | `DASHBOARD_HTML` |
| `GET /status` | Status | — | `ok, model_ready, model_info, active_backend, fpga_link, free_heap, uptime_s, active_model_id, model_count` |
| `POST /upload` | Upload `.tflite` (multipart) **or** descriptor JSON | multipart `model_id?`, `labels?`, `model`; or raw `application/json` descriptor | `{ok, message, model_id, model_info}` |
| `GET /models` | Catalog list | — | `{models:[{id,name,file,labels[],size}], active_model_id}` |
| `POST /models/select` | Activate catalog model | form/JSON `model_id` | `{ok, model_id, backend, model_info}` |
| `DELETE /models/<id>` | Remove catalog model | — | `{ok, message}` |
| `DELETE /model` | **Legacy** delete (active artifacts) | — | `{ok, message:"Model deleted"}` |
| `POST /infer` | Raw float32 LE tensor infer | raw body | `{ok, class, label, confidence, latency_us, backend, raw_outputs?}` |
| `GET /api/v1/models` | SDK catalog list | — | `{models[], active_model_id}` |
| `POST /api/v1/models/select` | SDK select | JSON `{model_id}` | `{ok, model_id, backend, model_info, active_model_id}` |
| `DELETE /api/v1/models/<id>` | SDK delete | — | `{ok, message}` |

Inference body encoding (from [`host.py`](host/host.py:489)):

```
POST /infer
Content-Type: application/octet-stream
Body: struct.pack(f"{N}f", *floats)     # N little-endian float32 values
```

The host never pre-quantizes for the FPGA backends — the ESP32 applies the active
model's scale/zero-point internally. (`quantize_input()` in `host.py` exists purely for
offline preview/verification.)

---

## 10. Model Storage & Catalog on the Device

LittleFS layout (≈896 KB budget enforced at write time):

```
/models/catalog.json         { "active": "<id>", "models": [ {id,name,file,labels[],size} ] }
/models/<id>.tflite          per-model int8 artifact
/models/<id>.labels.txt      per-model labels sidecar (one per line)
/model.tflite                LEGACY alias — uploads without model_id land here
                             and appear in the catalog as id "default-tflite"
/model.json                  LEGACY descriptor (unchanged)
/labels.txt                  face-recognition labels (camera path, independent)
```

Catalog details:

- Max **8** models, id/name ≤ 32 chars (`[A-Za-z0-9_-]`), ≤ 16 labels each ≤ 24 chars.
- `select` persists the active id into `catalog.json`, so a reboot **restores the same
  model** (catalog-first boot in [`main.cpp`](firmware/src/main.cpp:346)).
- Uploads stream to a temp file first (heap-safe), so a multi-MB `.tflite` never has to
  fit in RAM.

---

## 11. Known Hardware Constraints

The reference board is an ESP32 **without PSRAM** and with only ~320 KB of usable RAM.
That imposes hard ceilings (measured in `CLAUDE_REPORT.md` / `DEEPSEEK_REPORT.md`):

| Quantity | Value | Notes |
|---|---|---|
| Largest contiguous free heap **after boot + HTTP init** | ≈ **69,620 B** | A per-select `malloc` of a 72 KB model can fail after boot |
| Setup-time allocation ceiling | ≈ **110,580 B** | Available before Wi-Fi/LittleFS/HTTP allocate |
| Persistent scratch buffer (current fix) | **73 KB** (`model_scratch.cpp`) | Reserved *first* in `setup()`, before LittleFS/Wi-Fi |
| `thermal_v1` catalog model | 72,528 B | Fits |
| `mlp` catalog model | 117,976 B | **Never fits** on the no-PSRAM `esp32dev` board — needs a PSRAM board |

Consequences to design around:

- **Runtime `select` of large models can return HTTP 422** if the model won't fit the
  reserved scratch buffer. The firmware reserves the scratch *first* (before the heap
  fragments), so boot restore of the active model succeeds; the failure window is
  switching to a *different* large model at runtime.
- Keep on-device models **≤ ~70 KB** on `esp32dev`, or move to the
  `esp32cam_ai_thinker` / `esp32s3_cam` envs (which have PSRAM) for larger graphs.
- TFLite Micro arena is 48 KB on the reference env; the graph weights also live in RAM.

---

## 12. Studio (IDE surface) & Toolchain Management

`studio/` is an optional IDE-style layer (Vite + React frontend, Express + WebSocket
backend) for managing projects, devices, models, and a registry of local toolchains
(Clang, CMake, ESP-IDF, GCC, Git, Ninja, Node, OpenOCD, PlatformIO, Python, Rust,
Vivado, Yosys).

```bash
# Backend
cd studio/backend && npm install && npm run dev        # http://localhost:8787 (config in server.ts)

# Frontend
cd studio/frontend && npm install && npm run dev        # Vite dev server
```

Backend routes include `/api/health`, `/api/toolchains`, plus projects/devices/models/
build/terminal management. The Studio status is *partial*: device wiring and model
routes currently serve fixtures until real device hooks land (see `debug.md` §5).

---

## 13. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `curl http://neuraledge.local/status` times out | Device not on the same LAN; check mDNS (`neuraledge.local`) or use the IP from the serial log. Or it fell back to soft-AP `NeuralEdge` — connect to that AP and hit `http://192.168.4.1/`. |
| `POST /models/select` returns **HTTP 422** | Heap fragmentation — the requested model won't fit the scratch buffer at runtime. Pick a smaller model, reboot before selecting, or use a PSRAM board. See §11. |
| `verify` reports class mismatch | Input normalization mismatch, or you uploaded the float32 model but quantized inference expects int8. Use `export --quantize` for the FPGA-offload path. |
| `/status` shows `fpga_link: false` with the `fpga_offload` backend | SPI link not up — check the PMOD JA wiring (GPIO13/12/14/15 → JA1/JA2/JA3/JA4), re-program the Basys3, and confirm handshake `0xA5`. |
| Upload works but infer says "no model" | Nothing is `active`. After upload run `host.py select --model-id <id>`. |
| LittleFS full | Catalog budget is 896 KB; remove models with `DELETE /models/<id>` or wipe with `DELETE /model`. |
| Camera env fails to build | Use `esp32cam_ai_thinker` (PSRAM) — the bare `esp32dev` env has no camera. |

---

## 14. Further Reading

- [`debug.md`](debug.md) — canonical engineering notes: architecture, data flow,
  REST API, test plan, build quick-reference.
- [`CLAUDE_REPORT.md`](CLAUDE_REPORT.md) / [`DEEPSEEK_REPORT.md`](DEEPSEEK_REPORT.md) —
  detailed heap-fragmentation analysis and the scratch-buffer fix.
- [`firmware/include/ne_platform/backend_config.h`](firmware/include/ne_platform/backend_config.h:1) —
  SPI pin map and link timing.
- [`firmware/include/fpga_offload.h`](firmware/include/fpga_offload.h:1) — soft-NPU op
  set and 64-byte command ABI.
- [`rtl/top_npu.v`](rtl/top_npu.v) — FPGA top; [`syn/build_npu.tcl`](syn/build_npu.tcl)
  — bitstream build.
- [`sdk/python/neuraledge/client.py`](sdk/python/neuraledge/client.py:19) — SDK API.
