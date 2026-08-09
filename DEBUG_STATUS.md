# NeuralEdge — Debug Status (Updated)

## What Works

- ESP32 boots, connects to WiFi (10.26.250.44), HTTP server + OTA runs
- FPGA programs with `top_npu.bit`
- UART2 @ 2 Mbps and SPI @ 8 MHz both initialize
- PING to FPGA returns ACK_OK when FPGA is freshly programmed
- TFLite flatbuffer parser correctly reads 3 FC ops
- Model loads: input [1,1024], layers 1024→64→32→2
- FPGA RESET command works (with retry loop)
- Command ACK works (ESP32 gets 0x06 back)
- SPI weight streaming starts correctly

---

## Fixed Bugs (Bugs 1-4 from original)

1. ✅ Opcode field absent treated as missing
2. ✅ STREAM_INPUT / STREAM_OUTPUT flags never set
3. ✅ vec_len sanity check too aggressive
4. ✅ malloc(65792) — replaced with contiguous buffer malloc
5. ✅ FPGA RESET timeout on cold boot — has retry loop

---

## Current Active Bug — core_done never fires

### Symptom
- FPGA ACKs the 64-byte command ✅
- FPGA receives SPI weights ✅ 
- FPGA ACKs SPI ✅
- FPGA receives 1024 input activations ✅
- FPGA ACKs input ✅
- ESP32 waits for 64 output bytes — **times out after 2 seconds** ❌
- After timeout, FPGA is still alive (PING works) — sequencer returned to S_IDLE

### Root Cause Analysis
The sequencer exits S_COMPUTE only when `core_done` pulses.
`core_done` comes from npu_core `S_DONE` state.
npu_core runs GEMM: M=64, K=1024, N=1 = ~65,536 MAC cycles = 0.65ms at 100MHz.
But it takes >2 seconds — 700x slower than expected.

**Bug identified in sequencer.v S_COMPUTE (original code):**
```verilog
S_COMPUTE: begin
    core_start <= 1;  // ← HELD HIGH EVERY CLOCK CYCLE
    state <= core_done ? S_OUT_PRIME : S_COMPUTE;
```
`core_start` was being asserted every clock while in S_COMPUTE.
When `core_done` pulsed and sequencer moved to S_OUT_PRIME,
npu_core went back to S_IDLE and immediately re-triggered (start still high).
This creates a loop: core starts → finishes one neuron → restarts.

**Fix applied (sequencer.v build 3):**
- Added `core_started_r` flag — one-shot pulse for `core_start`
- Added `compute_wdog` 24-bit watchdog — breaks deadlock if core stalls
- Removed any-state RESET detector (was causing UART TX to corrupt)

### Build History
| Build | Change | Result |
|-------|--------|--------|
| Original | core_start held high | S_COMPUTE infinite loop |
| Build 2 | core_start one-shot | core_done still not firing?? |
| Build 2b | Added RESET detector | UART TX corrupted, 0x45 loop |
| Build 3 | Removed RESET detector + watchdog | Testing... |

### Next Debug Step
After Build 3 bitstream:
1. If inference works → core_start one-shot was the fix
2. If watchdog fires (output junk but no timeout) → core_done still not firing
3. Check Basys3 LEDs: LED[4:1]=0111(7) = stuck S_COMPUTE, LED[8]=core_done

---

## Boot Race Condition (unchanged)

On power-up, ESP32 UART buffer has garbage bytes from FPGA startup.
FPGA not in IDLE when RESET arrives → RESET fails.
Workaround: retry loop (3 attempts). Works after manual FPGA reprogram.
Not critical for inference once FPGA is manually reprogrammed fresh.

---

## Summary Table

| # | Issue | Status |
|---|---|---|
| 1 | Opcode always 0 — flatbuffer default | ✅ Fixed |
| 2 | STREAM flags never set | ✅ Fixed |
| 3 | vec_len rejects large weights | ✅ Fixed |
| 4 | malloc fails — heap fragmentation | ✅ Fixed (contiguous malloc) |
| 5 | FPGA RESET timeout on boot | ✅ Mitigated (retry loop) |
| 6 | core_done never fires in 2s | 🔄 Build 3 testing |

---

## Files Changed This Session

### Firmware
- `firmware/src/fpga_spi.cpp` — added `fpga_spi_write2` (contiguous malloc approach)
- `firmware/src/fpga_offload.cpp` — flush RX before SPI, use fpga_spi_write2
- `firmware/src/tflite_graph.cpp` — RESET + flush before each inference
- `firmware/src/main.cpp` — added OTA support (wireless flash)
- `firmware/platformio.ini` — upload port COM5, OTA fallback

### FPGA RTL
- `rtl/npu/sequencer.v` — core_start one-shot, watchdog, removed RESET detector

---

## How to Continue After Context Reset

1. FPGA bitstream in: `vivado_gui/npu_basys3/npu_basys3.runs/impl_1/top_npu.bit`
2. Program FPGA → press EN on ESP32 → run: `python NeuralEdge/run_test_now.py`
3. If still failing, check LEDs: LED[4:1] = sequencer state, LED[8] = core_done
4. State 7 = S_COMPUTE stuck, State 8 = S_OUT_PRIME stuck, State 9 = S_OUT_SEND stuck
