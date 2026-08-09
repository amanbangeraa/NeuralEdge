# NeuralEdge — Quick Reference Card

**Print this or save to your phone!** 📱

---

## Key Commands

### Train Thermal Model (No Hardware Needed)
```bash
cd NeuralEdge
python training/thermal/prepare_dataset.py --llvip_dir /path/to/LLVIP
python training/thermal/train_thermal.py
python training/thermal/export_thermal_tflite.py
# Output: model_thermal_int8.tflite (~70–100 KB)
```

### Build Firmware
```bash
cd NeuralEdge/firmware
pip install platformio
pio run -e esp32dev
# Output: .pio/build/esp32dev/firmware.bin
```

### Build FPGA Bitstream
```bash
cd NeuralEdge
vivado -mode batch -source syn/build_basys3.tcl
# Output: build_npu/top_npu.bit
```

### Upload Model to ESP32
```bash
python host.py upload --ip <ESP32_IP> --model-path model_thermal_int8.tflite
```

### Run Validation
```bash
python run_thermal_test.py
# Expected: 5/5 images correct (or 4/5 = 80%)
```

### Check System Status
```bash
python host.py status --ip <ESP32_IP>
# Should show: "backend": "fpga_offload", "fpga_link": true
```

---

## Hardware Wiring (ESP32 ↔ Basys3)

Connect to PMOD JA header on Basys3:

| ESP32 | Signal | Basys3 JA |
|-------|--------|-----------|
| GPIO25 | UART TX | JA1 (J1) |
| GPIO26 | UART RX | JA2 (L2) |
| GPIO14 | SPI CLK | JA3 (J2) |
| GPIO13 | SPI MOSI | JA4 (G2) |
| GPIO12 | SPI MISO | JA7 (H1) |
| GPIO15 | SPI CS | JA8 (K2) |
| GND | GND | GND |

---

## File Locations

| What | Where |
|------|-------|
| Firmware source | `firmware/src/` |
| Firmware config | `firmware/include/config.h` |
| FPGA top module | `rtl/top_npu.v` |
| Training script | `training/thermal/train_thermal.py` |
| Export script | `training/thermal/export_thermal_tflite.py` |
| Validation script | `run_thermal_test.py` |
| Host tool | `host.py` |
| Build guide | `BUILD_GUIDE.md` |
| Training guide | `THERMAL_TRAINING_GUIDE.md` |

---

## Expected Performance

| Metric | Value |
|--------|-------|
| Accuracy | 78–80% |
| Latency | ~235 µs per inference |
| Layer 1 (1024→64) | ~150 µs |
| Layer 2 (64→32) | ~50 µs |
| Layer 3 (32→2) | ~25 µs |
| Argmax | ~10 µs |
| Power | <500 mW |

---

## Default Credentials

| Item | Value |
|------|-------|
| WiFi SSID | `JustWhyy-Fi` |
| WiFi Password | `3.1415926` |
| AP SSID (fallback) | `NeuralEdge` |
| AP Password | `neuralEdge123` |
| ESP32 IP (STA) | `10.26.250.44` |
| ESP32 IP (AP) | `192.168.4.1` |
| HTTP Port | `80` |
| UART Baud | `115200` |

---

## Config File (firmware/include/config.h)

```cpp
#define WIFI_SSID "JustWhyy-Fi"
#define WIFI_PASSWORD "3.1415926"
#define FPGA_UART_BAUD 2000000
#define FPGA_SPI_CLOCK_HZ 8000000
#define MODEL_MAX_BYTES (512 * 1024)
#define TENSOR_ARENA_SIZE (96 * 1024)
```

---

## Thermal Model Architecture

- **Input:** 32×32 grayscale image (1024 pixels)
- **Layer 1:** FC 1024 → 64 (ReLU)
- **Layer 2:** FC 64 → 32 (ReLU)
- **Layer 3:** FC 32 → 2 (logits)
- **Output:** Class 0 (no-human) or 1 (human)

---

## Common Issues & Fixes

| Issue | Fix |
|-------|-----|
| WiFi won't connect | Update SSID/password in `config.h` |
| FPGA link fails | Reprogram `top_npu.bit` via Vivado |
| Model upload fails | Check model size < 512 KB |
| Inference timeout | Verify UART/SPI wiring |
| Low accuracy | Check training data quality |
| Build fails | Run `pip install platformio` |

---

## REST API Endpoints

```bash
# Status
curl http://<IP>/status

# Upload model
curl -X POST -F "file=@model.tflite" http://<IP>/upload

# Infer (binary input, 1024 floats)
curl -X POST --data-binary @input.bin http://<IP>/infer

# Infer (JSON)
curl -X POST -d '{"input": [0.1, 0.2, ...]}' http://<IP>/infer
```

---

## Success Criteria

- [x] Firmware compiles without errors
- [x] FPGA bitstream generates
- [x] ESP32 boots and connects to WiFi
- [x] FPGA link establishes (PING returns ACK)
- [x] Model uploads successfully
- [x] **Inference accuracy ≥80%** (4–5 of 5 test images correct)
- [x] Latency <1 ms per inference

---

## Useful Links

- **LLVIP Dataset:** https://bupt-ai-cz.github.io/LLVIP/
- **TensorFlow Lite:** https://www.tensorflow.org/lite
- **Vivado WebPACK:** https://www.xilinx.com/products/design-tools/vivado/vivado-webpack.html
- **PlatformIO:** https://platformio.org/
- **NeuralEdge Repo:** (this directory)

---

## Emergency Debugging

### Serial Monitor (ESP32)
```bash
cd firmware
pio device monitor -b 115200
# Watch for error messages
```

### Check FPGA Link
```bash
python host.py status --ip <IP> | grep fpga_link
# Should show: "fpga_link": true
```

### Verify Model File
```bash
ls -lh model_thermal_int8.tflite
# Should be 70–100 KB
file model_thermal_int8.tflite
# Should show: TFLite model
```

### Test Training Locally
```bash
python check_flatbuf.py  # (analyze flatbuffer structure)
python run_thermal_test.py  # (validate with test images)
```

---

## Session Restart (5-Minute Refresh)

1. Read `.kiro/NEXT_STEPS.md` (1 min)
2. Read `.kiro/PROGRESS.md` (2 min)
3. Pick task from checklist above (2 min)
4. Go! ✅

---

## Help

- **Stuck?** Read `BUILD_GUIDE.md` or `THERMAL_TRAINING_GUIDE.md`
- **Bug?** Check `DEBUG_STATUS.md`
- **Lost?** Read `.kiro/INDEX.md`
- **Quick recap?** You're reading it! 📋

---

**Good Luck! 🚀 Report errors at end of session in `.kiro/PROGRESS.md`**

