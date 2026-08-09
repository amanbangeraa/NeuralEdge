# NeuralEdge — Progress & Handoff

## Project Overview

FPGA-based AI accelerator for real-time thermal human detection.

- **Hardware**: Digilent Basys3 (Artix-7 XC7A35T) + ESP32-WROOM
- **Model**: MLP 1024→64→32→2, full-int8 TFLite, 70 KB
- **Task**: Binary classification on 32×32 grayscale IR images (human / no-human)
- **Performance target**: ~500 µs per inference, <500 mW

### Architecture

```
Host PC
  └─ Python test scripts
       └─ HTTP POST to ESP32 (WiFi, IP: 10.26.250.44)
            └─ ESP32 parses TFLite flatbuffer
                 └─ Per layer: command → weights → activations → output
                      ├─ UART2 @ 2 Mbps: commands + activations (GPIO25/26)
                      └─ SPI @ 8 MHz: weights + biases (GPIO14/13/15)
                           └─ Basys3 FPGA: int8 GEMM → requantize → next layer
```

---

## Hardware Connections

| ESP32 GPIO | Signal | Basys3 PMOD JA |
|-----------|--------|----------------|
| GPIO25 | UART TX | JA1 (J1) |
| GPIO26 | UART RX | JA2 (L2) |
| GPIO14 | SPI CLK | JA3 (J2) |
| GPIO13 | SPI MOSI | JA4 (G2) |
| GPIO12 | SPI MISO | JA7 (H1) |
| GPIO15 | SPI CS | JA8 (K2) |
| GND | GND | GND |

- ESP32 serial port: **COM5** (CP210x, Silicon Labs)
- Basys3 JTAG port: **COM3** (FTDI)
- WiFi SSID: JustWhyy-Fi | ESP32 IP: **10.26.250.44**
- AP fallback IP: 192.168.4.1

---

## Key Files

```
NeuralEdge/
├── firmware/
│   ├── platformio.ini          ESP32 build (upload_port=COM5, OTA ready)
│   ├── include/config.h        Pins, WiFi creds, timeouts
│   ├── src/main.cpp            Boot + OTA
│   ├── src/inference_engine.cpp  Backend dispatcher (FPGA offload path)
│   ├── src/tflite_graph.cpp    FlatBuffer parser + per-layer FPGA dispatch  ← KEY
│   ├── src/fpga_offload.cpp    UART/SPI phase transport
│   └── src/fpga_spi.cpp        SPI master driver (fpga_spi_write2)
├── rtl/
│   ├── top_npu.v               FPGA top-level
│   ├── npu/sequencer.v         Protocol FSM  ← BUG FIXED HERE
│   ├── npu/npu_core.v          int8 GEMM / DWCONV / POOL FSM
│   ├── npu/requant.v           TFLite int8 requantization (2-cycle pipeline)
│   ├── npu/cmd_parser.v        64-byte UART command parser
│   └── spi/spi_slave.v         SPI weight receiver
├── vivado_gui/npu_basys3/
│   └── npu_basys3.xpr          Vivado project ← open this to rebuild
├── model_thermal_int8.tflite   Trained model (70,240 bytes)
├── run_thermal_test.py         End-to-end test (5 images)
└── host.py                     Upload / infer / verify CLI
```

---

## FPGA Inference Protocol (Per Layer)

```
Phase 1  ESP32 → FPGA : 64-byte command packet (UART)
         FPGA → ESP32 : 0x06 ACK_OK

Phase 2  ESP32 → FPGA : weights (int8) + biases (int32) via SPI
         FPGA → ESP32 : 0x06 ACK_OK

Phase 3  ESP32 → FPGA : input activations (int8) via UART
         FPGA → ESP32 : 0x06 ACK_OK

Phase 4  FPGA computes GEMM / requantization

Phase 5  FPGA → ESP32 : output activations (int8) via UART
         FPGA → ESP32 : 0x0D DONE
```

Layer sizes:
- Layer 1: M=64,  K=1024, weights=65536B, biases=256B
- Layer 2: M=32,  K=64,   weights=2048B,  biases=128B
- Layer 3: M=2,   K=32,   weights=64B,    biases=8B

---

## All Bugs Found & Status

| # | Bug | File | Status |
|---|-----|------|--------|
| 1 | FlatBuffer opcode default=0 skipped | tflite_graph.cpp | ✅ Fixed |
| 2 | STREAM_INPUT/OUTPUT flags never set | tflite_graph.cpp | ✅ Fixed |
| 3 | vec_len check rejected large tensors | tflite_graph.cpp | ✅ Fixed |
| 4 | malloc(65792) fails — heap fragmentation | fpga_spi.cpp | ✅ Fixed |
| 5 | FPGA RESET timeout on cold boot | inference_engine.cpp | ✅ Mitigated (retry) |
| 6 | Stale RX bytes corrupt phase ACKs | fpga_offload.cpp | ✅ Fixed (flush) |
| **7** | **core_start held HIGH every clock — core loops forever** | **sequencer.v** | ⏳ **Fix written, NOT in bitstream yet** |

---

## Bug 7 — The Current Blocker

### Symptom
- Phases 1–3 all succeed (command ACK ✅, SPI ACK ✅, input ACK ✅)
- Phase 4 (compute) never completes — ESP32 times out after 2 seconds waiting for output
- After timeout, FPGA PING still works → sequencer eventually returns to IDLE

### Root Cause

In `rtl/npu/sequencer.v`, original `S_COMPUTE` state:
```verilog
S_COMPUTE: begin
    core_start <= 1;   // BUG: asserted every clock cycle
    state <= core_done ? S_OUT_PRIME : S_COMPUTE;
end
```

`npu_core` checks `if (start)` in `S_IDLE`. When `core_done` pulses (1 cycle) and the sequencer moves to `S_OUT_PRIME`, the npu_core returns to `S_IDLE` and immediately sees `core_start=1` still high — so it **restarts**. This loops indefinitely. The sequencer never reaches the output streaming states.

Confirmed by Basys3 LEDs during inference:
- LED0=1 (seq_busy), LED[4:1]=0111=7 (S_COMPUTE), LED7=1 (spi_done), LED8=0 (core_done never fired)

### Fix Written in sequencer.v

```verilog
// NEW: core_started_r ensures core_start is a one-cycle pulse only
reg core_started_r;
reg [23:0] compute_wdog;  // safety watchdog ~167ms @ 100MHz

S_COMPUTE: begin
    if (!core_started_r) begin
        core_start     <= 1;        // pulse once
        core_started_r <= 1;
        compute_wdog   <= 0;
    end else begin
        compute_wdog <= compute_wdog + 1'b1;
    end
    if (core_done || compute_wdog == 24'hFFFFFF)
        state <= S_OUT_PRIME;
end
```

`core_started_r` is reset to 0 when entering S_COMPUTE (from S_ACK_INPUT or S_ACK_SPI).

### Why Fix Is Not In Bitstream Yet

Vivado used a **cached synthesis result** and did not re-synthesize the modified `sequencer.v`. The bitstream on the FPGA still has the original buggy code.

---

## IMMEDIATE NEXT ACTION

**Force Vivado to re-synthesize from scratch:**

**Option A — Vivado Tcl Console** (fastest):
```tcl
reset_run synth_1
reset_run impl_1
launch_runs impl_1 -to_step write_bitstream -jobs 4
wait_on_run impl_1
```

**Option B — Vivado GUI:**
1. Open `vivado_gui/npu_basys3/npu_basys3.xpr`
2. Flow Navigator → right-click **Run Synthesis** → **Reset Runs**
3. Check both `synth_1` and `impl_1` → OK
4. Click **Generate Bitstream** (~20–25 min)
5. Hardware Manager → Auto Connect → Program Device

**Verify the fix was compiled in** (check synthesis log for `core_started_r`):
```
vivado_gui/npu_basys3/npu_basys3.runs/synth_1/runme.log
```

**After programming, test:**
```bash
python NeuralEdge/run_thermal_test.py
```

Expected result: 4–5 of 5 images correct, ~500 µs latency.

---

## Commands Reference

```bash
# Check ESP32 status
curl http://10.26.250.44/status

# Check FPGA link
curl http://10.26.250.44/ping_fpga

# Upload thermal model
python NeuralEdge/host.py upload --ip 10.26.250.44 --model-path NeuralEdge/model_thermal_int8.tflite

# Run end-to-end test
python NeuralEdge/run_thermal_test.py

# Flash firmware (hold BOOT + press EN on ESP32, then run)
cd NeuralEdge/firmware && pio run -e esp32dev -t upload

# Serial monitor
cd NeuralEdge/firmware && pio device monitor -p COM5 -b 115200
```

---

## LED Debug Guide (Basys3)

```
LED[0]   = seq_busy
LED[4:1] = sequencer FSM state (4 bits)
LED[5]   = cmd_valid
LED[6]   = cmd_error
LED[7]   = spi_done
LED[8]   = core_done
LED[15:9]= spi_byte_count[6:0]
```

Sequencer states:
```
0=IDLE  1=ACK_CMD  2=SPI_START  3=SPI_WAIT  4=ACK_SPI
5=INPUT 6=ACK_INPUT 7=COMPUTE   8=OUT_PRIME 9=OUT_SEND
10=DONE_SEND  11=NACK
```

If stuck: LED[4:1]=7 + LED8=0 → S_COMPUTE, core never done → Bug 7
If stuck: LED[4:1]=9 + LED8=1 → S_OUT_SEND, UART TX issue
