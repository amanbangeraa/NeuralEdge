# NeuralEdge — FPGA AI Co-Processor

**Target hardware:** Digilent Basys3 (Xilinx Artix-7 XC7A35T) + ESP32-WROOM  
**Toolchain:** Vivado 2024.2, PlatformIO (Arduino/ESP-IDF)

---

## 1. Overview

NeuralEdge is a low-cost FPGA-based neural network inference accelerator. It offloads
int8 quantized model inference from a host MCU (ESP32) to a fixed FPGA soft-NPU
bitstream, enabling arbitrary models to be uploaded and run without re-synthesizing
the FPGA. The system runs under 500 mW and uses a $30 FPGA dev board.

Two applications are demonstrated:

| Application | Accuracy | Inference (FPGA) |
|---|---|---|
| MNIST digit recognition (784-in, 10-class MLP) | ~94% | ~0.1 ms |
| Thermal human detection (1024-in, 2-class MLP) | ~78.8% | ~0.1 ms |

---

## 2. Architecture

```
Host PC
  │  Wi-Fi (HTTP)
  ▼
ESP32-WROOM (graph interpreter)
  │  UART2 @ 2 Mbps — command packets + activations
  │  HSPI  @ 8 MHz  — weight stream (one layer at a time)
  ▼
Basys3 FPGA (fixed soft-NPU bitstream: top_npu.v)
  ├── cmd_parser.v   — 64-byte UART command decoder
  ├── sequencer.v    — 5-phase FSM (cmd → weights → input → compute → output)
  ├── npu_core.v     — int8 GEMM / DepthwiseConv / Pool / Requantize
  ├── spi_slave.v    — SPI weight receiver → BRAM
  ├── uart_rx.v / uart_tx.v
  └── LEDs for status
```

**Data flow per inference:**

1. Host POSTs float32 input to ESP32 `/infer`
2. ESP32 quantizes to int8, then loops over TFLite graph layers:
   - Sends 64-byte command packet (UART)
   - Streams int8 weights via SPI into FPGA BRAM
   - Streams input activations via UART
   - FPGA computes, returns output activations via UART
3. ESP32 dequantizes final output, runs argmax, returns JSON result

---

## 3. Hardware Wiring

Connect ESP32 and Basys3 GND together. All signals are 3.3 V logic.

| ESP32 GPIO | Basys3 PMOD | Signal |
|---|---|---|
| GPIO 25 | JA1 (J1) | UART TX → FPGA RX |
| GPIO 26 | JA2 (L2) | UART RX ← FPGA TX |
| GPIO 14 | JA3 (J2) | SPI SCK |
| GPIO 13 | JA4 (G2) | SPI MOSI |
| GPIO 12 | JA7 (H1) | SPI MISO (unused v1) |
| GPIO 15 | JA8 (K2) | SPI CS |
| GND | GND | Common ground |

---

## 4. FPGA Protocol

Every layer executes in 5 phases:

| Phase | Channel | Direction | Content |
|---|---|---|---|
| 1 — Command | UART | ESP32 → FPGA | 64-byte packet (op, dims, quant params, checksum) |
| 2 — Weights | SPI | ESP32 → FPGA | `weight_bytes` int8 weights + int32 biases → BRAM |
| 3 — Input | UART | ESP32 → FPGA | `in_act_bytes` int8 activations |
| 4 — Compute | — | internal | GEMM / DWCONV / POOL + requantize |
| 5 — Output | UART | FPGA → ESP32 | `out_act_bytes` int8 activations + DONE byte |

**Command packet (64 bytes, little-endian):**

| Offset | Field | Notes |
|---|---|---|
| 0 | magic = 0xA5 | frame sync |
| 1 | version = 0x01 | |
| 2 | op | 0x01=GEMM, 0x02=DWCONV, 0x03=MAXPOOL, 0x04=AVGPOOL, 0x07=PING, 0x08=RESET |
| 3 | flags | 0x01=USE_CACHED_WEIGHTS, 0x02=STREAM_INPUT, 0x04=STREAM_OUTPUT, 0x10=HAS_BIAS |
| 4–51 | M, N, K, in_h/w, kernel_h/w, stride_h/w, weight_bytes, in_act_bytes, out_act_bytes | uint32 LE each |
| 52–53 | input_zero_point, output_zero_point | int8 |
| 54–57 | requant_multiplier | int32 LE, Q2.30 |
| 58–62 | requant_shift, act_min, act_max, pad_h, pad_w | int8 each |
| 63 | checksum | XOR of bytes 0–62 |

**Status bytes (FPGA → ESP32):** `ACK_OK=0x06`, `NACK_ERR=0x15`, `DONE=0x0D`

---

## 5. Firmware

**Stack:** PlatformIO + Arduino framework, ESPAsyncWebServer, ArduinoJson, LittleFS.

Key source files:

| File | Role |
|---|---|
| `firmware/src/tflite_graph.cpp` | Flatbuffer parser + layer-by-layer FPGA dispatch |
| `firmware/src/fpga_offload.cpp` | Low-level UART command/data transport |
| `firmware/src/fpga_spi.cpp` | SPI weight streaming |
| `firmware/src/inference_engine.cpp` | Backend facade (FPGA-offload, legacy FPGA, TFLite-Micro) |
| `firmware/src/http_server.cpp` | REST API: POST /upload, POST /infer, GET /status, GET /ping_fpga |
| `firmware/include/config.h` | Wi-Fi credentials, pin assignments, baud rates |

**Key config values:**

```c
#define FPGA_UART_BAUD     2000000   // 2 Mbps UART2
#define FPGA_SPI_CLOCK_HZ  8000000   // 8 MHz SPI
#define FPGA_UART_TX_PIN   25
#define FPGA_UART_RX_PIN   26
#define FPGA_SPI_SCK_PIN   14
#define FPGA_SPI_MOSI_PIN  13
#define FPGA_SPI_CS_PIN    15
```

**Bugs fixed during bring-up:**

1. Opcode field absent = default 0 in FlatBuffers — parser was gating on `opc_pos != 0` and giving every op code=0 (ADD). Fixed to treat absent field as index 0.
2. `STREAM_INPUT` / `STREAM_OUTPUT` flags never set — FPGA sequencer skipped input/output phases. Fixed by setting both flags for all compute ops.
3. Weights-only `weight_bytes` set, but `HAS_BIAS` also set — FPGA expected `M*K + M*4` bytes over SPI but only received `M*K`. Fixed by including bias bytes in `weight_bytes` and concatenating weight+bias into one heap-allocated SPI buffer.
4. Reshape op corrupted `cur` pointer — broken swap set both `cur` and `nxt` to the same address. Fixed to only update `cur_size` and `in_tensor`.
5. Requant formula used float with broken normalization — replaced with double-precision TFLite-standard Q2.30 decomposition.
6. Input type mismatch — raw uint8 pixel bytes reinterpreted as float32. Fixed with auto-detect: if buffer size = N×4 → float32, if N×1 → normalize /255 to float.
7. Stale legacy descriptor loaded on boot contaminated FPGA UART state. Fixed by deleting `/model.json` when a `.tflite` is uploaded, and sending FPGA_OP_RESET on model load.

---

## 6. Training & Model Export

**Thermal MLP (1024→64→32→2):**

```bash
# Train
python training/thermal/train_thermal.py

# Export to per-tensor int8 TFLite (required for FPGA single-multiplier requant)
python thermal_to_tflite.py
# -> model_thermal_int8.tflite

# Upload to ESP32
curl -F "file=@model_thermal_int8.tflite" http://<ESP32_IP>/upload
```

**MNIST MLP:**

```bash
python training/train.py
python training/quantize.py    # -> rtl/hex/*.hex  (legacy baked-weight path)
python make_int8.py            # -> model_mlp_int8.tflite (NPU offload path)
```

The model must be exported with **per-tensor** (not per-channel) weight quantization
so the FPGA's single requant multiplier per layer is correct. Use:

```python
converter._experimental_disable_per_channel = True
```

---

## 7. FPGA Build

**NPU bitstream (runtime-configurable, recommended):**

```
rtl/top_npu.v
rtl/npu/cmd_parser.v
rtl/npu/sequencer.v
rtl/npu/npu_core.v
rtl/npu/requant.v
rtl/spi/spi_slave.v
rtl/uart/uart_rx.v
rtl/uart/uart_tx.v
syn/basys3_npu.xdc
```

Top module: `top_npu`. BAUD parameter: `2_000_000`.

**Program FPGA:**

```bash
vivado -mode batch -source program_npu_fpga.tcl
# or open Vivado Hardware Manager → Program Device → build_npu/top_npu.bit
```

**Verify link after programming:**

```bash
curl http://<ESP32_IP>/ping_fpga
# {"ok":true,"message":"FPGA top_npu ACK"}
```

**Legacy baked-weight bitstream (reference only):**

```
rtl/top_basys3.v + rtl/mlp_accel.v + syn/basys3.xdc
```

Top module: `top_basys3`. UART baud: 115200. Weights baked in via `$readmemh` from `rtl/hex/thermal/*.hex`. No SPI, no runtime model loading.

---

## 8. Resource Utilization (Artix-7 XC7A35T estimates)

| Resource | Used | Available |
|---|---|---|
| LUT | ~4,200 | 20,800 |
| FF | ~1,800 | 41,600 |
| RAMB18 | ~18 | 50 |
| DSP48E1 | 2 | 90 |
| UART baud | 2 Mbps | — |
| SPI clock | 8 MHz | — |

BRAM budget: ~100 KB for weights (one layer at a time), remainder for activation FIFOs and buffers.

---

## 9. Running Inference

**Upload model:**

```bash
curl -F "file=@model_thermal_int8.tflite" http://10.26.250.44/upload
```

**Run thermal test (5 images):**

```bash
python run_thermal_test.py
```

Expected output:

```
Image                   Expected              Prediction   Correct   Latency
------------------------------------------------------------------------
190001.jpg              human (expected)          human       ✓      ~22 ms
190002.jpg              human (expected)          human       ✓      ~22 ms
190003.jpg              human (expected)          human       ✓      ~22 ms
190004.jpg              human (expected)          human       ✓      ~22 ms
test_no_human.jpg       no-human (expected)     no-human      ✓      ~22 ms
Accuracy: 5/5 = 100%
```

Latency breakdown: ~0.1 ms FPGA compute + ~5 ms SPI weight load + ~15 ms UART activations + ~2 ms WiFi/HTTP.

---

## 10. Runnable Model Scope

| Model | Total weights | Peak act buffer | Runnable on WROOM? |
|---|---|---|---|
| Thermal MLP 1024→64→32→2 | ~70 KB | 1 KB | ✓ |
| MNIST MLP 784→64→32→10 | ~50 KB | 1 KB | ✓ |
| MNIST CNN (Conv16→Conv32→FC) | ~50 KB | ~6 KB | ✓ |
| MobileNetV1 0.25x@96 | ~203 KB | ~36 KB | ✓ |
| MobileNetV2 0.35x@96 | ~700 KB | ~108 KB | ✓ (Add on ESP32) |
| MobileNetV2 1.0x@224 | ~2.5 MB | >300 KB | ✗ (SRAM) |

Model lives in flash (4 MB LittleFS), streamed per layer — no total-weight SRAM limit.
Only peak activation buffer (largest tensor × 2) + Wi-Fi/heap (~150 KB) must fit in 520 KB SRAM.
Layers exceeding FPGA BRAM (~100 KB) are tiled by the ESP32 into sub-layer calls.

Ops offloaded to FPGA: `GEMM`, `DWCONV`, `MAXPOOL`, `AVGPOOL`.  
Ops handled on ESP32: `RESHAPE`, `SOFTMAX`, `ADD` (residual — elementwise in software, no extra UART round-trip).

---

## 11. Repository Structure

```
NeuralEdge/
├── rtl/
│   ├── top_npu.v              # NPU top-level (UART + SPI)
│   ├── top_basys3.v           # Legacy baked-weight top-level
│   ├── npu/                   # cmd_parser, sequencer, npu_core, requant
│   ├── spi/                   # spi_slave
│   ├── uart/                  # uart_rx, uart_tx
│   └── hex/thermal/           # Q4.12 weights for legacy bitstream
├── firmware/
│   ├── include/config.h       # All hardware config constants
│   └── src/                   # ESP32 firmware (inference engine, HTTP, FPGA drivers)
├── training/
│   ├── train.py               # MNIST MLP training
│   └── thermal/               # Thermal dataset prep + training
├── syn/
│   ├── basys3_npu.xdc         # NPU constraints (UART + SPI pins)
│   └── basys3.xdc             # Legacy constraints
├── build_npu/top_npu.bit      # Pre-built NPU bitstream
├── model_thermal_int8.tflite  # Thermal detection model (per-tensor int8)
├── model_mlp_int8.tflite      # MNIST MLP model (per-tensor int8)
├── thermal_to_tflite.py       # Export thermal model to int8 TFLite
├── run_thermal_test.py        # End-to-end thermal inference test
├── program_npu_fpga.tcl       # Vivado batch programming script
└── docs/
    ├── FPGA_PROTOCOL.md       # Byte-level command packet spec
    └── FPGA_INTEGRATION.md    # NPU bring-up guide
```
