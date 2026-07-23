# NeuralEdge — Train a Model and Upload to ESP32

This guide walks you from zero to a running inference on your ESP32 + NeuralEdge hardware.  
Two separate paths are covered:

- **Path A — MNIST MLP** (digit classification, 784 inputs → 10 classes)  
- **Path B — Thermal Human Detection** (32×32 thermal patch → 2 classes)

Both produce a full-int8 `.tflite` file that is uploaded to the ESP32 over Wi-Fi,  
which then offloads inference to the Basys3 FPGA NPU.

---

## Table of Contents

1. [Hardware Required](#1-hardware-required)
2. [Wiring Reference](#2-wiring-reference)
3. [Host Machine Setup](#3-host-machine-setup)
4. [Firmware Configuration](#4-firmware-configuration)
5. [Flash the Firmware](#5-flash-the-firmware)
6. [Flash the FPGA Bitstream](#6-flash-the-fpga-bitstream)
7. [Path A — Train MNIST MLP](#7-path-a--train-mnist-mlp)
8. [Path B — Train Thermal Detector](#8-path-b--train-thermal-detector)
9. [Upload the Model to ESP32](#9-upload-the-model-to-esp32)
10. [Run Inference](#10-run-inference)
11. [Verify Against Local TFLite](#11-verify-against-local-tflite)
12. [Using the NeuralEdge Studio UI](#12-using-the-neuraledge-studio-ui)
13. [Troubleshooting](#13-troubleshooting)
14. [Quick-Reference Cheat Sheet](#14-quick-reference-cheat-sheet)

---

## 1. Hardware Required

| Item | Notes |
|------|-------|
| ESP32 DevKit V1 (or any `esp32dev` board) | USB-C or micro-USB for programming |
| Digilent Basys3 FPGA (Artix-7 xc7a35t) | PMOD JA used for UART + SPI link |
| Micro-USB cable for Basys3 | Power + JTAG programming |
| 7× jumper wires (female-to-female) | ESP32 ↔ Basys3 PMOD JA |
| Host PC | Windows / macOS / Linux |
| USB-Serial driver | CP210x or CH340 depending on your ESP32 board |

---

## 2. Wiring Reference

Connect ESP32 GPIO pins to Basys3 **PMOD JA** header.  
Both boards **must share a common GND**.

```
ESP32 Pin   PMOD JA Pin   Signal           Direction
─────────── ───────────── ──────────────── ──────────────
GPIO 25     JA1           UART TX          ESP32 → FPGA
GPIO 26     JA2           UART RX          FPGA  → ESP32
GPIO 14     JA3           SPI SCK          ESP32 → FPGA
GPIO 13     JA4           SPI MOSI         ESP32 → FPGA
GPIO 12     JA7           SPI MISO         FPGA  → ESP32
GPIO 15     JA8           SPI CS_n         ESP32 → FPGA
GND         PMOD GND      Common ground    —
```

> **Voltage**: Basys3 PMOD I/O is 3.3 V LVCMOS. Standard ESP32 GPIO
> outputs are also 3.3 V — they are directly compatible.  
> Do **not** connect 5 V signals to PMOD pins.

---

## 3. Host Machine Setup

### 3.1 Python environment

Python 3.9–3.11 is recommended. Create a virtual environment to keep
dependencies isolated.

```bash
python -m venv .venv

# Linux / macOS
source .venv/bin/activate

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
```

### 3.2 Install Python dependencies

**Minimal** (upload + inference only, no training):

```bash
pip install requests numpy
```

**Full** (training + export + upload + inference):

```bash
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install onnx onnx2tf
pip install tensorflow          # for full-int8 quantization
pip install requests numpy
```

> If you have a CUDA GPU, replace `--index-url .../cpu` with the
> appropriate CUDA index URL from https://pytorch.org/get-started/locally/

### 3.3 Install PlatformIO

```bash
pip install platformio
```

Verify:

```bash
pio --version
# PlatformIO Core, version 6.x.x
```

### 3.4 Install Vivado (FPGA bitstream only)

Download **Vivado ML Edition 2023.x** from AMD/Xilinx (free WebPACK licence
covers the Artix-7 xc7a35t on the Basys3).

- Add `vivado` to your `PATH` so `vivado -mode batch ...` works from a terminal.
- If you are using a pre-built bitstream from this repository, you can skip
  Vivado entirely — the `.bit` file is in `syn/` after running the build script.

---

## 4. Firmware Configuration

Open `firmware/include/ne_platform/network_config.h` and set your Wi-Fi
credentials:

```cpp
#define WIFI_SSID     "YourNetworkName"
#define WIFI_PASSWORD "YourPassword"
```

All other defaults are correct for the standard wiring in Section 2:

| Setting | Value | File |
|---------|-------|------|
| UART TX pin | GPIO 25 | `backend_config.h` |
| UART RX pin | GPIO 26 | `backend_config.h` |
| UART baud | 2,000,000 | `backend_config.h` |
| SPI SCK | GPIO 14 | `backend_config.h` |
| SPI MOSI | GPIO 13 | `backend_config.h` |
| SPI MISO | GPIO 12 | `backend_config.h` |
| SPI CS | GPIO 15 | `backend_config.h` |
| Model path | `/model.tflite` | `storage_config.h` |
| Max model size | 512 KB | `storage_config.h` |

> **TFLite Micro fallback**: By default, ESP32 local inference is disabled.
> To enable it (e.g. for testing without the FPGA), uncomment this line
> in `firmware/include/ne_platform/runtime_config.h`:
> ```cpp
> #define ESP32_ENABLE_TFLITE
> ```

---

## 5. Flash the Firmware

Connect the ESP32 via USB. From the repository root:

```bash
cd firmware
pio run --target upload
```

Open the serial monitor to watch the boot sequence:

```bash
pio device monitor
```

Expected output:

```
[NE] Mounting LittleFS...
[NE] Wi-Fi connecting to YourNetworkName...
[NE] Connected — IP: 192.168.1.42
[NE] FPGA link: OK
[NE] HTTP server started on port 80
[NE] Ready — no model loaded
```

> If Wi-Fi fails, the board starts an access point named **NeuralEdge**
> (password: `neuralEdge123`). Connect to it and use IP `192.168.4.1`.

Note the IP address — you will need it for all upload and inference commands.

---

## 6. Flash the FPGA Bitstream

### 6a. Build the bitstream (optional — only if you modified RTL)

```bash
vivado -mode batch -source syn/build_npu.tcl
```

Output: `build_npu/top_npu.bit`

### 6b. Program the Basys3

```bash
vivado -mode batch -source syn/program_basys3.tcl
```

Or open Vivado Hardware Manager and program the `.bit` file manually.

After programming, the Basys3 LED pattern should indicate the NPU is
running and waiting for commands from the ESP32.

---

## 7. Path A — Train MNIST MLP

### Overview

```
MNIST dataset
    ↓
train.py  →  models/model_mlp.pt     (PyTorch weights)
    ↓
host.py export --quantize
    ↓  (PyTorch → ONNX → TFLite float32 → TFLite int8)
models/model_mlp_int8.tflite         (upload target)
```

### Step 1 — Train

```bash
python host/host.py train --model mlp
```

This downloads MNIST (~11 MB, one-time) to `build/data/`, trains for 5
epochs, and saves weights to `models/model_mlp.pt`.

Expected output:

```
[train] Training mlp on MNIST ...
  Epoch 1: acc=91.4%
  Epoch 2: acc=94.8%
  Epoch 3: acc=96.1%
  Epoch 4: acc=96.7%
  Epoch 5: acc=97.0%
[train] Saved weights → models/model_mlp.pt
```

Training time: ~2 minutes on CPU, ~30 seconds with a GPU.

### Step 2 — Export to full-int8 TFLite

```bash
python host/host.py export --model mlp --quantize
```

This runs:
1. PyTorch → ONNX (opset 18)
2. onnx2tf → TensorFlow SavedModel
3. TFLite Converter with INT8 calibration (100 MNIST samples)

Expected output:

```
[export] Converting mlp to TFLite ...
[export] ONNX saved → models/model_mlp.onnx
[export] Running onnx2tf ...
[export] Full-int8 calibration samples: 100
[export] ✓ TFLite saved → models/model_mlp_int8.tflite  (14 KB)
```

The resulting file is already in the repository at:
`models/model_mlp_int8.tflite`

### Step 3 — (Optional) Inspect the model

```bash
python -c "
import tensorflow as tf
interp = tf.lite.Interpreter('models/model_mlp_int8.tflite')
interp.allocate_tensors()
print('Input: ', interp.get_input_details()[0]['shape'],
                interp.get_input_details()[0]['dtype'])
print('Output:', interp.get_output_details()[0]['shape'],
                interp.get_output_details()[0]['dtype'])
"
```

Expected:

```
Input:  [  1 784] <class 'numpy.int8'>
Output: [ 1  10] <class 'numpy.int8'>
```

---

## 8. Path B — Train Thermal Detector

### Overview

```
LLVIP thermal dataset
    ↓
prepare_dataset.py  →  training/thermal/data/
    ↓
train_thermal.py    →  training/thermal/weights/thermal.pt
    ↓
quantize_thermal.py →  rtl/hex/thermal/*.hex
    ↓
tools/thermal_to_tflite.py
    ↓
models/model_thermal_int8.tflite    (upload target)
```

### Step 1 — Prepare the dataset

Download the [LLVIP dataset](https://bupt-ai-cz.github.io/LLVIP/) and
extract it to a local directory (e.g. `/data/LLVIP`).

```bash
python training/thermal/prepare_dataset.py --llvip_dir /data/LLVIP
```

This generates 32×32 thermal patches under `training/thermal/data/`.

### Step 2 — Train

```bash
python training/thermal/train_thermal.py
```

Architecture: `1024 → 64 (ReLU) → 32 (ReLU) → 2`  
Output: `training/thermal/weights/thermal.pt`

### Step 3 — Quantize to hex

```bash
python training/thermal/quantize_thermal.py
```

Output hex files under `rtl/hex/thermal/`:

```
rtl/hex/thermal/weight_l1.hex   (64×1024 weights, Q4.12)
rtl/hex/thermal/bias_l1.hex
rtl/hex/thermal/weight_l2.hex
rtl/hex/thermal/weight_l3.hex
rtl/hex/thermal/bias_l3.hex
```

### Step 4 — Convert to TFLite

```bash
python tools/thermal_to_tflite.py
```

Output: `models/model_thermal_int8.tflite`

Expected:

```
Loading thermal hex weights...
  L1: (64, 1024)  L2: (32, 64)  L3: (2, 32)
Weights loaded into Keras model ✓
Running full-int8 quantization...
✓ Saved → models/model_thermal_int8.tflite  (12 KB)
  Input  dtype: int8   shape: [1 1024]
  Input  scale/zp: (0.003922, -128)
  Output dtype: int8   shape: [1 2]
```

---

## 9. Upload the Model to ESP32

Replace `192.168.1.42` with your ESP32's actual IP address.

### 9a. Upload MNIST MLP

```bash
python host/host.py upload \
  --ip 192.168.1.42 \
  --model-path models/model_mlp_int8.tflite
```

### 9b. Upload Thermal Detector

```bash
python host/host.py upload \
  --ip 192.168.1.42 \
  --model-path models/model_thermal_int8.tflite
```

### Expected upload output

```
[upload] Sending model_mlp_int8.tflite (14 KB) → http://192.168.1.42/upload
[upload] HTTP 200
[upload] ✓ Model loaded
[upload]   Model info: MLP 784->64->32->10  backend: fpga_offload
```

### 9c. Using curl directly

```bash
curl -F "model=@models/model_mlp_int8.tflite" http://192.168.1.42/upload
```

### 9d. Upload size limit

The firmware accepts models up to **512 KB** (defined in `storage_config.h`
as `MODEL_MAX_BYTES`). Both trained models are well under this limit.

---

## 10. Run Inference

### 10a. Check device status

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
[status] Uptime      : 23 s
```

### 10b. MNIST inference — single digit

The MNIST MLP expects 784 float32 values (a 28×28 grayscale image,
flattened and normalised to `[0, 1]`).

**Quick test with all-zeros input** (predicts class 0):

```bash
python host/host.py infer \
  --ip 192.168.1.42 \
  --input "$(python -c "print(','.join(['0.0']*784))")"
```

**From a real MNIST sample**:

```python
# save_sample.py — run once to produce a sample input file
import torchvision, torch, json

ds = torchvision.datasets.MNIST(
    "build/data", train=False, download=True,
    transform=torchvision.transforms.Compose([
        torchvision.transforms.ToTensor(),
        torchvision.transforms.Normalize((0.1307,), (0.3081,)),
    ])
)
img, label = ds[0]                          # first test image, label = 7
vals = img.view(-1).tolist()                # flatten 28×28 → 784
with open("build/sample_mnist.txt", "w") as f:
    f.write(",".join(str(v) for v in vals))
print(f"True label: {label}")
```

```bash
python save_sample.py
# True label: 7

python host/host.py infer \
  --ip 192.168.1.42 \
  --input "$(cat build/sample_mnist.txt)"
```

Expected:

```
[infer] Backend:    fpga_offload
[infer] Class:      7 (7)
[infer] Confidence: 0.9821
[infer] Latency:    4832 µs  (4.83 ms)
```

### 10c. Thermal inference — single patch

The thermal model expects 1024 float32 values (a 32×32 thermal image,
normalised to `[0, 1]`). Class 0 = no person, class 1 = person detected.

```bash
python host/host.py infer \
  --ip 192.168.1.42 \
  --input "$(python -c "
import numpy as np
patch = np.random.rand(1024).astype('float32')
print(','.join(str(v) for v in patch))
")"
```

### 10d. Direct curl inference

The `/infer` endpoint accepts raw **little-endian float32 bytes** — not JSON.

```python
# infer_curl.py
import struct, requests
vals = [0.0] * 784
buf = struct.pack(f"{len(vals)}f", *vals)
r = requests.post("http://192.168.1.42/infer",
                  data=buf,
                  headers={"Content-Type": "application/octet-stream"})
print(r.json())
```

```bash
python infer_curl.py
# {'ok': True, 'class_id': 0, 'label': '0', 'confidence': 0.73, 'latency_us': 4820}
```

---

## 11. Verify Against Local TFLite

Compare ESP32/FPGA inference against a local TFLite reference run
to confirm the model survived upload and quantization correctly.

```bash
python host/host.py verify \
  --ip 192.168.1.42 \
  --model-path models/model_mlp_int8.tflite \
  --input "$(cat build/sample_mnist.txt)"
```

Expected:

```
[verify] Device backend : fpga_offload
[verify] Device class   : 7
[verify] Local class    : 7
[verify] Local latency  : 0.34 ms
[verify] Max abs diff   : 0.0039
[verify] Mean abs diff  : 0.0008
[verify] ✓ PASS: class matches local TFLite reference
```

A non-zero diff is expected because INT8 quantization introduces small
rounding errors. What matters is that the top-1 class agrees.

---

## 12. Using the NeuralEdge Studio UI

All of the above steps can also be done through the graphical IDE.

### Start the studio

```bash
cd studio
npm run dev
```

Open **http://localhost:5173**

### Connect a device

1. Open the **Devices** panel (Ctrl+Shift+D or click the chip icon in the sidebar).
2. Click **Scan** to list available serial ports.
3. Select your ESP32 port and click **Connect**.  
   Or click **Mock** for a simulated device during development.
4. The top bar shows a green badge when the device is connected.

### Import and compile a model

1. Open the **AI Models** panel (Ctrl+Shift+M or brain icon).
2. Click **Import** and select `models/model_mlp_int8.tflite`.
3. The panel shows the model metadata — input shape `[1, 784]`, output `[1, 10]`.
4. Click **Compile** → choose INT8 quantization → click **Run**.
5. Watch compile progress in the **Output** tab at the bottom.

### Deploy to ESP32

1. Click the **Deploy 🚀** button in the bottom build toolbar (or top bar).
2. The pipeline steps animate:
   ```
   Firmware ── Model ── Package ── Flash ── Upload ── Verify
   ```
3. When all steps turn green, the ESP32 is running your model.

### Live profiler

1. Open the **Profiler** panel (sidebar bar chart icon).
2. Metrics stream live from the device:
   - FPS, inference latency
   - FPGA DSP / BRAM utilisation
   - Heap and stack usage
3. The **Model Console** tab (bottom panel) parses inference results
   from the Serial Monitor and displays them as structured rows.

### Training in the IDE

1. Open the **Training** panel (graduation cap icon).
2. Configure epochs, batch size, learning rate, architecture.
3. Click **Start Training** — live loss and accuracy charts update each epoch.
4. When training completes, click **Export TFLite** → model appears in AI Models panel.
5. Compile and deploy as above.

---

## 13. Troubleshooting

### ESP32 won't connect to Wi-Fi

- Check `network_config.h` — SSID and password are case-sensitive.
- The fallback AP `NeuralEdge` / `neuralEdge123` will start automatically.
- Use `pio device monitor` to see the boot log and IP address.

### Upload returns HTTP 413 or "model too large"

- Your model exceeds 512 KB (`MODEL_MAX_BYTES` in `storage_config.h`).
- Increase the limit, re-flash, then retry.
- Or reduce model size: fewer layers, smaller hidden dimensions, or use
  the `--quantize` flag if you haven't already.

### Status shows `backend: tflite_micro` instead of `fpga_offload`

The ESP32 could not contact the FPGA NPU at boot.

1. Check all 7 wires in Section 2 — **especially GND**.
2. Verify the Basys3 is powered and programmed.
3. Confirm UART baud (`FPGA_UART_BAUD = 2000000`) in `backend_config.h`.
4. The `fpga_offload` backend only activates when `ESP32_ENABLE_TFLITE`
   is **not** defined. If you uncommented it, comment it out again.

### Status shows `fpga_link: ✗ down`

- Check SPI wiring (pins 12, 13, 14, 15).
- The FPGA may have reset — re-program the bitstream.
- Run `vivado -mode batch -source syn/program_basys3.tcl`.

### `onnx2tf` conversion fails

```bash
# Make sure compatible versions are installed
pip install onnx==1.15.0 onnx2tf==1.21.0 tensorflow==2.15.0
```

### `torch.onnx.export` errors about dynamo

The `host/host.py export` command explicitly uses `dynamo=False` to use
the stable legacy ONNX exporter. If you are calling `torch.onnx.export`
directly, add `dynamo=False` to your call.

### FPGA NACK responses

The ESP32 log (serial monitor) shows `[fpga] NACK` or `[fpga] timeout`:

- Verify baud rate: `FPGA_UART_BAUD` must match the Basys3 constraint
  in `syn/basys3_npu.xdc`. Default is 2 Mbaud.
- The NPU supports only full-int8 TFLite graphs. Mixed-precision or
  unsupported ops fall back silently or return a NACK.
- Re-program the FPGA bitstream — it may have been lost on power cycle
  (Basys3 stores bitstream in volatile SRAM, not flash).

### Inference latency is much higher than expected

- The FPGA bitstream is synthesised at **50 MHz** (constrained via
  `basys3_npu.xdc` at 20 ns period). Larger models take proportionally longer.
- SPI weight transfer dominates on the first call per layer. Subsequent
  calls may cache weights in FPGA BRAM.
- Check that you are running `fpga_offload` and not `tflite_micro` (see above).

---

## 14. Quick-Reference Cheat Sheet

```bash
# ── Setup ──────────────────────────────────────────────────────────────────
python -m venv .venv && source .venv/bin/activate
pip install torch torchvision onnx onnx2tf tensorflow requests numpy

# ── Train ──────────────────────────────────────────────────────────────────
python host/host.py train --model mlp        # ~5 min on CPU
python host/host.py train --model cnn        # ~8 min on CPU

# ── Export to full-int8 TFLite ─────────────────────────────────────────────
python host/host.py export --model mlp --quantize
python host/host.py export --model cnn --quantize

# ── Flash firmware ─────────────────────────────────────────────────────────
cd firmware && pio run --target upload && pio device monitor
# note the IP shown, e.g. 192.168.1.42

# ── Flash FPGA ─────────────────────────────────────────────────────────────
vivado -mode batch -source syn/program_basys3.tcl

# ── Upload model ───────────────────────────────────────────────────────────
python host/host.py upload --ip 192.168.1.42 --model-path models/model_mlp_int8.tflite

# ── Check status ───────────────────────────────────────────────────────────
python host/host.py status --ip 192.168.1.42

# ── Run inference ──────────────────────────────────────────────────────────
python host/host.py infer --ip 192.168.1.42 --input "$(python -c "print(','.join(['0.0']*784))")"

# ── Verify against local TFLite ────────────────────────────────────────────
python host/host.py verify --ip 192.168.1.42 --model-path models/model_mlp_int8.tflite \
  --input "$(python -c "print(','.join(['0.0']*784))")"

# ── Delete model from ESP32 ────────────────────────────────────────────────
curl -X DELETE http://192.168.1.42/model

# ── FPGA descriptor upload (legacy UART-only path) ─────────────────────────
python host/host.py fpga-descriptor \
  --ip 192.168.1.42 \
  --input-size 784 \
  --num-classes 10 \
  --labels "0,1,2,3,4,5,6,7,8,9"
```

---

## Model Summary

| Model | Input | Output | Size | Quantization | Backend |
|-------|-------|--------|------|-------------|---------|
| `model_mlp_int8.tflite` | `[1,784]` int8 | `[1,10]` int8 | ~14 KB | Full INT8 | fpga_offload |
| `model_mlp.tflite` | `[1,784]` float32 | `[1,10]` float32 | ~14 KB | None | tflite_micro |
| `model_thermal_int8.tflite` | `[1,1024]` int8 | `[1,2]` int8 | ~12 KB | Full INT8 | fpga_offload |

---

## File Locations After Completing Both Paths

```
models/
  model_mlp.pt                  PyTorch weights (MLP)
  model_mlp.onnx                ONNX export
  model_mlp.tflite              Float32 TFLite
  model_mlp_int8.tflite         ✅ Full-int8 TFLite (upload this)
  model_thermal_int8.tflite     ✅ Full-int8 TFLite thermal (upload this)

training/
  weights/
    mlp_mnist.pt                Training script output (from training/train.py)
  thermal/
    weights/
      thermal.pt                Thermal model weights

rtl/hex/
  weight_l1.hex  bias_l1.hex   MNIST MLP Q4.12 hex (for RTL simulation)
  weight_l2.hex  bias_l2.hex
  weight_l3.hex  bias_l3.hex
  thermal/
    weight_l1.hex  ...          Thermal model hex
```
