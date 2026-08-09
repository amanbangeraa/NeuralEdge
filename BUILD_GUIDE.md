# NeuralEdge Build & Test Guide

Complete instructions for building firmware, FPGA bitstream, and testing the system.

---

## System Requirements

### Hardware
- **Digilent Basys3** (Xilinx Artix-7 XC7A35T FPGA board) — ~$100
- **ESP32-WROOM** (DevKit or bare module) — ~$10
- **USB-UART cable** (for ESP32 serial console, optional)
- **Micro-USB cable** (for FPGA programming via Vivado)

### Software (Host PC)
- **Vivado WebPACK** (free) — FPGA synthesis & bitstream generation
- **Python 3.8+** with pip
- **Git** (to clone the repo)

### Python Packages
```bash
pip install torch torchvision numpy opencv-python pillow requests
pip install tensorflow>=2.13.0 onnx onnx2tf
pip install platformio  # or install Arduino IDE
```

---

## Part 1: Build ESP32 Firmware

### Prerequisites
- PlatformIO CLI installed: `pip install platformio`
- Or use Visual Studio Code with PlatformIO extension

### Build Steps

```bash
cd NeuralEdge/firmware

# Compile firmware
pio run -e esp32dev

# (Optional) Upload to connected ESP32 via USB
pio run -e esp32dev -t upload
```

**Expected output:**
```
SUCCESS: Built NeuralEdge/firmware/.pio/build/esp32dev/firmware.bin (...)
```

**Troubleshooting:**
- If build fails with "AsyncTCP not found": `pio lib install`
- If upload fails: Ensure ESP32 is connected via USB in DFU mode (hold BOOT button)
- Serial monitor: `pio device monitor -b 115200`

### Build Output
- **Binary:** `NeuralEdge/firmware/.pio/build/esp32dev/firmware.bin`
- **ELF:** `NeuralEdge/firmware/.pio/build/esp32dev/firmware.elf`

---

## Part 2: Build FPGA Bitstream (Vivado)

### Prerequisites
- **Vivado 2022.x or later** installed (free WebPACK edition)
- **Digilent board files** installed in Vivado

### Build Steps

```bash
cd NeuralEdge

# Method 1: Batch build (automated)
vivado -mode batch -source syn/build_basys3.tcl

# Method 2: GUI (interactive)
vivado -mode gui
# Then open: syn/basys3_npu.xdc (constraints)
# Set top module: rtl/top_npu.v
# Run Synthesis → Implementation → Generate Bitstream
```

**Expected output:**
- **Bitstream:** `NeuralEdge/build_npu/top_npu.bit`
- **FPGA report:** Slack (timing), resource utilization

**Bitstream Programming (via Vivado Hardware Manager)**
1. Connect Basys3 via Micro-USB
2. Open Vivado → Hardware Manager
3. Auto Connect → Program Device
4. Select `top_npu.bit`
5. Watch for: "Programming device... done"

---

## Part 3: Training & Export Thermal Model

### Step 1: Prepare LLVIP Dataset
```bash
python training/thermal/prepare_dataset.py \
  --llvip_dir /path/to/LLVIP \
  --patch_size 32

# Output: training/thermal/data/{patches_train.npz, patches_test.npz}
```

### Step 2: Train MLP
```bash
python training/thermal/train_thermal.py \
  --epochs 20

# Output: training/thermal/weights/mlp_thermal.pt
# Expected: ~78% accuracy on test set
```

### Step 3: Export as Int8 TFLite
```bash
python training/thermal/export_thermal_tflite.py

# Output: model_thermal_int8.tflite (~70–100 KB)
```

---

## Part 4: Hardware Integration & Testing

### 1. Wire Up ESP32 & Basys3

| ESP32 Pin | Signal | Basys3 Pin | Function |
|-----------|--------|-----------|----------|
| GPIO25 | UART TX | JA1 (J1) | FPGA RX |
| GPIO26 | UART RX | JA2 (L2) | FPGA TX |
| GPIO14 | SPI CLK | JA3 (J2) | FPGA SCK |
| GPIO13 | SPI MOSI | JA4 (G2) | FPGA MOSI |
| GPIO12 | SPI MISO | JA7 (H1) | FPGA MISO (unused) |
| GPIO15 | SPI CS_n | JA8 (K2) | FPGA CS |
| GND | GND | GND | Common ground |

**Use PMOD JA header** on Basys3 for clean connections.

### 2. Program Both Devices

**ESP32:**
```bash
cd firmware
pio run -e esp32dev -t upload
```

**Basys3:**
1. Open Vivado Hardware Manager
2. Program with `top_npu.bit` (from Part 2)

### 3. Verify Connection

**Check ESP32 serial console:**
```bash
pio device monitor -b 115200
```

Expected boot sequence:
```
=== NeuralEdge ESP32 Firmware ===
[FS] LittleFS mounted
[WiFi] Connecting to JustWhyy-Fi
[WiFi] Connected — IP: 10.26.250.44
[FPGA-OFL] FPGA reset OK
[HTTP] Server started
=================================
```

### 4. Upload Thermal Model

```bash
# Auto-detect IP (or specify manually)
python host.py upload \
  --ip 10.26.250.44 \
  --model-path model_thermal_int8.tflite
```

**Expected response:**
```
[upload] Uploading model_thermal_int8.tflite (78 KB) to http://10.26.250.44/upload
[upload] HTTP 200 OK
[upload] Model saved. Restart for effect.
```

### 5. Check System Status

```bash
python host.py status --ip 10.26.250.44
```

**Expected output:**
```
{
  "backend": "fpga_offload",
  "model": "NPU offload | ops=3 | tensors=8 | io=1/1",
  "fpga_link": true,
  "free_heap_bytes": 113000,
  "uptime_ms": 5432
}
```

### 6. Run End-to-End Validation

```bash
python run_thermal_test.py
```

**Expected output:**
```
=== NeuralEdge FPGA Thermal Human Detection ===
Weights: thermal MLP 1024->64->32->2

Image                  Expected             Prediction  Correct    Latency
190001.jpg             human (expected)            human        ✓   ~500 us
190002.jpg             human (expected)            human        ✓   ~510 us
190003.jpg             human (expected)            human        ✓   ~505 us
190004.jpg             human (expected)            human        ✓   ~515 us
test_no_human.jpg      no-human (expected)      no_human        ✓   ~505 us

Accuracy: 5/5 = 100%
```

---

## Build Artifacts Summary

| File | Purpose | Size |
|------|---------|------|
| `firmware/.pio/build/esp32dev/firmware.bin` | ESP32 bootloader + firmware | ~1.2 MB |
| `build_npu/top_npu.bit` | FPGA bitstream (Basys3) | ~500 KB |
| `model_thermal_int8.tflite` | Thermal model (int8) | ~70–100 KB |
| `training/thermal/weights/mlp_thermal.pt` | PyTorch weights | ~50 KB |

---

## Troubleshooting

### Firmware Won't Compile
```
Error: fatal error: config.h: No such file or directory
```
→ Ensure `firmware/include/config.h` exists; update WiFi credentials if needed

### FPGA Bitstream Generation Fails
```
ERROR: [DRC 23-20] Rule violation...
```
→ Check Vivado version (2022.x+); verify RTL files in `rtl/` are present

### ESP32 Can't Connect to WiFi
→ Update `WIFI_SSID` and `WIFI_PASSWORD` in `firmware/include/config.h`
→ Falls back to AP mode if STA fails (AP SSID: `NeuralEdge`, password: `neuralEdge123`)

### FPGA Link Fails at Runtime
```
[FPGA-OFL] FPGA reset failed — FPGA may need reprogramming
```
→ Reprogram FPGA with `top_npu.bit` via Vivado Hardware Manager
→ Verify UART/SPI pin wiring

### Model Upload Returns 413 Entity Too Large
→ Increase `DESCRIPTOR_MAX_BYTES` in `firmware/include/config.h`
→ Or ensure model < 512 KB (CONFIG_MODEL_MAX_BYTES)

### Inference Returns "out of memory"
→ Heap fragmentation (see DEBUG_STATUS.md)
→ Solution already applied in current code (two-stage SPI write)
→ If still failing, reduce model size or increase SRAM usage

---

## Quick Reference: Key Commands

```bash
# Train thermal model
python training/thermal/train_thermal.py

# Export to int8 TFLite
python training/thermal/export_thermal_tflite.py

# Build firmware
cd firmware && pio run -e esp32dev

# Build FPGA bitstream
vivado -mode batch -source syn/build_basys3.tcl

# Upload model to ESP32
python host.py upload --ip 10.26.250.44 --model-path model_thermal_int8.tflite

# Run inference
python host.py infer --ip 10.26.250.44 --input "path/to/image.jpg"

# Test end-to-end
python run_thermal_test.py

# Check system status
python host.py status --ip 10.26.250.44

# Monitor ESP32 serial
cd firmware && pio device monitor -b 115200
```

---

## Next Steps

1. ✅ Build firmware (Part 1)
2. ✅ Build FPGA bitstream (Part 2)
3. ✅ Train & export thermal model (Part 3)
4. ✅ Wire up hardware
5. ✅ Program both devices
6. ✅ Validate end-to-end with `run_thermal_test.py`
7. (Optional) Deploy custom models
8. (Optional) Optimize for latency / power

---

## References

- **NeuralEdge Docs:** `docs/FPGA_INTEGRATION.md`, `docs/FPGA_PROTOCOL.md`
- **Thermal Training:** `THERMAL_TRAINING_GUIDE.md`
- **LLVIP Dataset:** https://bupt-ai-cz.github.io/LLVIP/
- **TFLite Quantization:** https://www.tensorflow.org/lite/guide/quantization_aware_training
- **Vivado Documentation:** https://www.xilinx.com/support/documentation/

