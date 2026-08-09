# NeuralEdge — Handoff Document
**For new chat session. Read this first.**

---

## What Is This Project

FPGA-based neural network accelerator. Runs thermal human detection (32×32 IR images, binary: human/no-human) on a Basys3 FPGA + ESP32.

- **ESP32**: WiFi, HTTP server, TFLite flatbuffer parser, dispatches layers to FPGA
- **Basys3 FPGA (Artix-7)**: NPU engine — int8 GEMM, pooling, requantization
- **Link**: UART2 @ 2 Mbps (commands + activations), SPI @ 8 MHz (weights)
- **Model**: MLP 1024→64→32→2, full-int8 TFLite, ~70 KB

---

## Hardware Setup (Already Done)

| ESP32 GPIO | Signal | Basys3 PMOD JA |
|-----------|--------|----------------|
| GPIO25 | UART TX | JA1 |
| GPIO26 | UART RX | JA2 |
| GPIO14 | SPI CLK | JA3 |
| GPIO13 | SPI MOSI | JA4 |
| GPIO12 | SPI MISO | JA7 |
| GPIO15 | SPI CS | JA8 |
| GND | GND | GND |

- ESP32 on **COM5**, Basys3 JTAG on **COM3**
- ESP32 IP: **10.26.250.44** (WiFi: JustWhyy-Fi)
- OTA flashing works (firmware has ArduinoOTA)

---

## Key Files

```
NeuralEdge/
├── firmware/
│   ├── platformio.ini              upload_port=COM5
│   ├── include/config.h            UART/SPI pins, WiFi creds
│   ├── src/main.cpp                Boot, WiFi, OTA
│   ├── src/inference_engine.cpp    Backend dispatcher
│   ├── src/tflite_graph.cpp        FlatBuffer parser + layer dispatch  ← KEY
│   ├── src/fpga_offload.cpp        UART/SPI transport layer
│   └── src/fpga_spi.cpp            SPI master (fpga_spi_write2)
├── rtl/
│   ├── top_npu.v                   FPGA top (UART+SPI)
│   ├── npu/sequencer.v             ← BEING FIXED (see below)
│   ├── npu/npu_core.v              int8 GEMM/DWCONV/POOL FSM
│   ├── npu/requant.v               TFLite requantization (2-cycle pipeline)
│   ├── npu/cmd_parser.v            64-byte command parser
│   └── spi/spi_slave.v             SPI weight receiver
├── vivado_gui/npu_basys3/
│   └── npu_basys3.xpr              Vivado project (open this)
├── model_thermal_int8.tflite       Trained thermal model (70 KB)
├── run_test_now.py                 End-to-end test (5 images)
├── spi_debug.py                    Step-by-step inference trace
├── diagnose.py                     Phase-by-phase FPGA debug
└── print_cmd.py                    Prints exact FPGA command bytes
```

---

## Current Status

### What Works
- ✅ ESP32 firmware flashed, WiFi connected, HTTP server + OTA running
- ✅ FPGA UART link alive (PING returns ACK)
- ✅ Model uploads and parses correctly (3 FC ops, correct shapes)
- ✅ Command phase (64-byte packet) → FPGA ACKs ✅
- ✅ SPI phase (65792 bytes weights+biases) → FPGA ACKs ✅
- ✅ Input phase (1024 bytes activations) → FPGA ACKs ✅
- ❌ **Output phase: FPGA never sends 64 output bytes back**

### Root Cause (Identified, Fix Pending)

**Bug in `rtl/npu/sequencer.v` — `core_start` held high every clock**

Original code:
```verilog
S_COMPUTE: begin
    core_start <= 1;   // ← BUG: asserted EVERY clock cycle
    state <= core_done ? S_OUT_PRIME : S_COMPUTE;
end
```

`npu_core` checks `if (start)` in `S_IDLE`. When `core_done` pulses (1 cycle) and sequencer moves to `S_OUT_PRIME`, the core goes back to `S_IDLE` — and immediately sees `core_start=1` still asserted, so it **restarts the computation**. This loops endlessly. The core never stays done long enough for the sequencer to stream output.

**Fix written in `rtl/npu/sequencer.v` (NOT YET IN BITSTREAM):**
```verilog
S_COMPUTE: begin
    if (!core_started_r) begin
        core_start     <= 1;   // one-shot pulse only
        core_started_r <= 1;
        compute_wdog   <= 0;
    end else begin
        compute_wdog <= compute_wdog + 1'b1;
    end
    if (core_done || compute_wdog == 24'hFFFFFF)
        state <= S_OUT_PRIME;
end
```

Also added `core_started_r` register reset in: `S_ACK_INPUT` and `S_ACK_SPI`.

### The Problem With the Latest Bitstream

Vivado used **cached synthesis** and did NOT re-synthesize the modified `sequencer.v`. The fix was never compiled into the bitstream.

---

## IMMEDIATE NEXT STEP

**Force Vivado to re-synthesize from scratch:**

Option A — Vivado GUI:
1. Open `vivado_gui/npu_basys3/npu_basys3.xpr`
2. In Flow Navigator: right-click **Run Synthesis** → **Reset Runs...**
3. Check both `synth_1` and `impl_1` → OK
4. Click **Generate Bitstream**
5. Wait ~25 min
6. Hardware Manager → Program Device

Option B — Vivado Tcl Console:
```tcl
reset_run synth_1
reset_run impl_1
launch_runs impl_1 -to_step write_bitstream -jobs 4
wait_on_run impl_1
```

**After programming, run:**
```bash
python NeuralEdge/run_test_now.py
```

**Expected result if fix works:** 5/5 images correct, ~500 µs latency each.

---

## If It Still Fails After the Fix

Check Basys3 LEDs during inference:
```
LED[0]   = seq_busy     (should be 1 during inference)
LED[4:1] = sequencer state (4 bits)
LED[7]   = spi_done     (should turn ON after SPI phase)
LED[8]   = core_done    (should pulse ON briefly during compute)
```

Sequencer states:
```
0=IDLE, 1=ACK_CMD, 2=SPI_START, 3=SPI_WAIT, 4=ACK_SPI,
5=INPUT, 6=ACK_INPUT, 7=COMPUTE, 8=OUT_PRIME, 9=OUT_SEND,
10=DONE_SEND, 11=NACK
```

If LED[4:1]=0111 (7) and LED[8]=0 → still stuck in S_COMPUTE → core_done not firing → check npu_core.v  
If LED[4:1]=1000 (8) or 1001 (9) → stuck in output phase → UART TX issue

---

## All Bugs Fixed So Far

| # | Bug | Fix Location | Status |
|---|-----|-------------|--------|
| 1 | FlatBuffer opcode field default=0 not handled | `tflite_graph.cpp` | ✅ Fixed |
| 2 | STREAM_INPUT/OUTPUT flags never set | `tflite_graph.cpp` | ✅ Fixed |
| 3 | vec_len check rejected large weight vectors | `tflite_graph.cpp` | ✅ Fixed |
| 4 | malloc(65792) fails — heap fragmentation | `fpga_spi.cpp` (write2) | ✅ Fixed |
| 5 | FPGA RESET timeout on cold boot | `inference_engine.cpp` (retry) | ✅ Mitigated |
| 6 | UART RX stale bytes corrupt ACK reads | `fpga_offload.cpp` (flush) | ✅ Fixed |
| 7 | core_start held high → core loops forever | `sequencer.v` (one-shot) | ⏳ Fix written, not in bitstream |

---

## Commands Reference

```bash
# Check ESP32 is alive
curl http://10.26.250.44/status

# Check FPGA link
curl http://10.26.250.44/ping_fpga

# Upload model
python NeuralEdge/host.py upload --ip 10.26.250.44 --model-path NeuralEdge/model_thermal_int8.tflite

# Full test (5 images)
python NeuralEdge/run_test_now.py

# Step-by-step debug
python NeuralEdge/spi_debug.py

# Flash firmware (hold BOOT + press EN on ESP32)
cd NeuralEdge/firmware && pio run -e esp32dev -t upload

# Serial monitor
cd NeuralEdge/firmware && pio device monitor -p COM5 -b 115200
```

---

## Inference Protocol (Per Layer)

```
ESP32 → FPGA : 64-byte command packet (magic, op, M, K, N, weight_bytes, ...)
FPGA → ESP32 : 0x06 (ACK_OK)
ESP32 → FPGA : weights (int8, M×K bytes) + biases (int32, M×4 bytes) via SPI
FPGA → ESP32 : 0x06 (ACK_OK)
ESP32 → FPGA : input activations (int8, K bytes) via UART
FPGA → ESP32 : 0x06 (ACK_OK)
[FPGA computes GEMM]
FPGA → ESP32 : output activations (int8, M bytes) via UART
FPGA → ESP32 : 0x0D (DONE)
```

Layer 1: M=64, K=1024, weights=65536B, biases=256B, input=1024B, output=64B  
Layer 2: M=32, K=64,   weights=2048B,  biases=128B, input=64B,   output=32B  
Layer 3: M=2,  K=32,   weights=64B,    biases=8B,   input=32B,   output=2B  

---

## Model Details

- File: `model_thermal_int8.tflite` (70,240 bytes)
- Input: [1, 1024] int8, scale=0.003922, zp=-128
- Layer 1 weights: scale=0.003118, requant_shift=10, multiplier=0x2E1886BF
- Output: [1, 2] int8, class 0=no-human, class 1=human
- Test images: 190001-190004.jpg (human), test_no_human.jpg (background)
