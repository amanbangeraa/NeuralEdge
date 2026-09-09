# NeuralEdge — Situation Report for DeepSeek (round 3)

**Date:** 2026-09-08
**Author:** hardware-side engineer (Roo)
**Audience:** DeepSeek — please review, correct, or re-derive a fix.

---

## 1. Executive Summary

The NeuralEdge device is an ESP32 DevKit (**no PSRAM**) + Basys3 (Artix-7) FPGA soft-NPU
communicating over full-duplex SPI. The firmware hosts a multi-model TFLite catalog over
HTTP. The long-standing bug: **any runtime `select` of a model via the HTTP API fails**
(either HTTP 422 from an OOM'd load, or worse). After extensive serial evidence, the root
cause is **internal-heap fragmentation/insufficiency on the ESP32**, not FPGA logic.

A "persistent early-boot scratch buffer" fix was implemented (Option 2, requested by the
previous reviewer). The **first flash of that fix regressed the HTTP server** because the
adaptive sizing reserved the *entire largest heap block* (110,560 B) instead of just what a
loadable model needs (73 KB). The regression is understood and a corrected version is
already written but **not yet flashed**. This report documents the full chain so DeepSeek can
either approve the corrected approach or propose something better.

---

## 2. Hardware & System Context

| Item | Value |
|---|---|
| MCU | ESP32-WROOM-32D (ESP32-D0WD-V3), **no PSRAM**, ~320 KB RAM total |
| FPGA | Basys3 / Artix-7 soft-NPU (`rtl/npu/*.v`), full-SPI master on HSPI |
| SPI link | MOSI GPIO13→JA1, MISO GPIO12←JA2, SCK GPIO14→JA3, CS GPIO15→JA4; mode 0, 4 MHz, 4096 B max transfer, 0xA5 handshake |
| Firmware | PlatformIO `esp32dev` / Arduino core 2.0.17 / espressif32 7.0.1 |
| HTTP | ESPAsyncWebServer + AsyncTCP-esphome; device at `192.168.1.13`, mDNS `neuraledge.local` |
| Upload port | **Must be `/dev/ttyUSB0`** (CP2102). `/dev/ttyUSB2` is the Digilent FPGA cable and breaks upload. |
| Serial capture | RTS/DTR hardware reset: **DTR stays False**; RTS toggles EN. |

### Catalog models (file sizes, the crux)

| model_id | bytes | loads today? |
|---|---|---|
| `mlp` | 117,976 | **NO — physically impossible** (see §4) |
| `thermal_v1` | 72,528 | YES (largest model that fits the hardware) |

### Build state (last successful flash)

- RAM: 37.3% (122,264 / 327,680 B)
- Flash: 41.5% (1,304,941 / 3,145,728 B)

---

## 3. Root-Cause Chain (all serial-verified)

### 3.1 Round 1 — the original failure

- Every `POST /api/v1/models/select` returned **HTTP 422**.
- Model load path: `inference_engine_load()` → per-select `malloc()` of a full model buffer.
- Post-boot (WiFi + AsyncTCP + LittleFS running), `ESP.getMaxAllocHeap()` was pinned at
  **69,620 B** — below the *smallest* model (72,528 B). Every select OOM'd.
- The boot-time restore of `thermal_v1` succeeded only because it ran *before* HTTP init,
  while a large contiguous block still existed.

### 3.2 Round 2 — the hardware ceiling discovery

- A scratch reservation attempted at the **very start of `setup()`**, *before*
  `LittleFS.begin()`:
  - Total free heap: **216,808 B**
  - Largest contiguous block: **110,580 B**
- Consequence: **mlp (117,976 B) can never be held in one contiguous internal-heap buffer
  on this board.** Even the boot restore of mlp was impossible; only thermal_v1 ever loaded.
  This is a hardware limit, not a code bug.

### 3.3 Round 3 — the persistent scratch buffer (current fix, see §5)

- Because per-select `malloc()` always fails post-boot, the fix reserves ONE contiguous
  buffer at the very start of `setup()` and reuses it for every model load, never
  `free()`-ing it. Both backends (FPGA-offload graph parser and TFLite-Micro fallback)
  share it; they are never active simultaneously.

---

## 4. Serial Evidence (captured logs)

### 4.1 Clean boot with the *greedy* sizing (REG RESSION — the bad build)

From `/tmp/boot_scratch73k.log` (real hardware reset, /dev/ttyUSB0 @ 115200):

```
=== NeuralEdge ESP32 Face Recognition Firmware ===
[SCRATCH] Reserved 110560 B persistent model buffer (largest block 110580 B), free heap after: 106232
[FS] LittleFS mounted
[WiFi] Connecting to JustWhyy-Fi (attempt 1/3).....
[WiFi] Connected — IP: 192.168.1.13  free_heap: 54036 B
[mDNS] Device available at http://neuraledge.local/
[CAM] Disabled. Build with CAMERA_MODEL_AI_THINKER or CAMERA_MODEL_ESP32S3.
[FPGA SPI] Init HSPI CLK=14 MOSI=13 MISO=12 CS=15 @ 4000000 Hz (full-duplex)
[FPGA SPI] ready
[FPGA OFFLOAD] ready (full-SPI mode)
[TFLITE] Op resolver initialised
[INF] No saved model — awaiting upload
[SYS] Free heap before HTTP init: 46864 B
[  3091][E][AsyncTCP.cpp:1365] begin(): failed to start task
[HTTP] Server ready: http://192.168.1.13/
[HTTP] Stable hostname: http://neuraledge.local/
=================================
```

- `[SCRATCH] Reserved 110560 B` → 69% of the heap pinned forever.
- `Free heap before HTTP init: 46864 B` → AsyncTCP could not create its task
  (`begin(): failed to start task`). **The HTTP server printed "ready" but never served.**
- Live check: `curl http://192.168.1.13/api/v1/device/health` → **HTTP 000 (timeout)**.

### 4.2 Earlier round-2 failure (why the 118 KB floor was unattainable)

```
[SCRATCH] FATAL: largest free block 110580 B < required minimum 120832 B (free heap 216808)
```

This is why the floor was lowered to 73 KB.

---

## 5. Current Fix Status (corrected, NOT yet flashed)

### 5.1 What changed in code (already applied, ready to build)

**`firmware/src/model_scratch.cpp` — `model_scratch_init()`** now reserves **exactly
`MODEL_SCRATCH_MIN_BYTES` (73 KB = 74,752 B)** instead of the whole largest block:

```cpp
bool model_scratch_init() {
    if (s_buf) return true;

    // Reserve exactly MODEL_SCRATCH_MIN_BYTES (73 KB) — enough for the largest
    // model that FITS this no-PSRAM board (thermal_v1, 72,528 B; mlp at
    // 117,976 B can never be contiguous here — setup()-time ceiling ~110,580 B).
    // Do NOT greedily take the whole largest block: a 110,560 B reservation
    // starved the runtime and AsyncTCP could not start its task at 46,864 B
    // free heap, which killed the HTTP server (boot capture, measured).
    const size_t largest = ESP.getMaxAllocHeap();
    const size_t target  = MODEL_SCRATCH_MIN_BYTES;

    if (largest < target) {
        Serial.printf("[SCRATCH] FATAL: largest free block %u B < required %u B "
                      "(free heap %u)\n",
                      (unsigned)largest, (unsigned)target,
                      (unsigned)ESP.getFreeHeap());
        s_cap = 0;
        return false;
    }

    s_cap = target;
    s_buf = (uint8_t*)malloc(s_cap);
    if (!s_buf) {
        Serial.printf("[SCRATCH] FATAL: malloc(%u) failed, free heap: %u\n",
                      (unsigned)s_cap, (unsigned)ESP.getFreeHeap());
        s_cap = 0;
        return false;
    }
    Serial.printf("[SCRATCH] Reserved %u B persistent model buffer "
                  "(target %u B, largest block %u B), free heap after: %u\n",
                  (unsigned)s_cap, (unsigned)target, (unsigned)largest,
                  (unsigned)ESP.getFreeHeap());
    return true;
}
```

**`firmware/include/model_scratch.h`** — floor kept at `73 * 1024`; comments updated to
document the greedy-sizing regression and the ~110,580 B hardware ceiling.

### 5.2 What is already in place from earlier rounds (verified)

- `model_scratch_init()` is called **first** in `setup()` — before `LittleFS.begin()` —
  and halts fatally if it fails. ([`main.cpp`](firmware/src/main.cpp:298))
- Both load paths use the scratch buffer with a capacity check:
  - `tflite_graph.cpp::tflite_graph_load()` (FPGA-offload parser)
  - `inference_engine.cpp::tflite_backend::load()` (TFLite-Micro fallback)
- **All `free()` calls on the scratch region were removed** — 4 remaining ones in
  `tflite_graph.cpp` failure paths were replaced with `graph->buf = nullptr;` to prevent
  heap corruption of the persistent buffer. `tflite_graph_free()` drops the reference only.
- `tflite_backend::reset()` still frees only the separate 48 KB tensor arena (intentional).

### 5.3 Expected behavior after the next flash

- Boot line: `[SCRATCH] Reserved 74752 B persistent model buffer ...` and **no** AsyncTCP
  task failure; HTTP responsive.
- `select thermal_v1` → HTTP 200, loads, infers (device, FPGA-offload or TFLite fallback).
- `select mlp` → **clean, controlled failure**: "model 117976 B exceeds scratch capacity
  74752 B" (HTTP 4xx with a readable message), NOT an OOM/reboot. This is the best
  possible outcome on this hardware.
- Repeated `thermal_v1` ↔ (mlp) switching overwrites the shared buffer; no stale-bleed.

---

## 6. What DeepSeek Should Decide / Fix

1. **Approve** the exact-73 KB reservation (already written) and the verification plan below.
2. **Optional, bigger questions** (all are real options for actually running mlp someday):
   - **Smaller mlp**: re-export/quantize `mlp` under ~110 KB so it fits the ceiling.
   - **PSRAM**: move to a PSRAM-equipped ESP32 module and use `ps_malloc()` for the
     scratch (this board has none, so currently impossible).
   - **Streaming parse**: parse the TFLite flatbuffer in chunks (read from LittleFS
     instead of a full-file buffer) so the contiguous-RAM requirement disappears. This is
     the only software-only path to mlp on the current board.
   - **Split load**: load model in halves into two smaller buffers (fragile; not
     recommended — flatbuffer offset fields are absolute).
3. If DeepSeek has a different architectural approach (e.g., smaller arena, HTTP-init
   reorder, heap defrag by reserving scratch *after* network init), it must still satisfy:
   - model buffer contiguous and ≥ 72,528 B for thermal_v1,
   - AsyncTCP task creation must succeed (needs > ~50 KB free heap at HTTP init),
   - no `free()` of the persistent buffer while a model is loaded.

---

## 7. Files Referenced

| File | Role |
|---|---|
| [`firmware/src/model_scratch.cpp`](firmware/src/model_scratch.cpp) | Scratch reservation logic (corrected, §5.1) |
| [`firmware/include/model_scratch.h`](firmware/include/model_scratch.h) | Sizing constants + docs |
| [`firmware/src/main.cpp`](firmware/src/main.cpp) | `setup()` order: scratch → LittleFS → WiFi → HTTP |
| [`firmware/src/tflite_graph.cpp`](firmware/src/tflite_graph.cpp) | FPGA-offload TFLite parser (uses scratch) |
| [`firmware/src/inference_engine.cpp`](firmware/src/inference_engine.cpp) | Backend selection, TFLite fallback (uses scratch) |
| [`host/host.py`](host/host.py) | Host CLI: upload / models / select / verify / infer |
| [`CLAUDE_REPORT.md`](CLAUDE_REPORT.md) | Round-2 report (fragmentation root cause) |

---

## 8. Reproduction / Verification Plan (next steps)

```bash
# 1. Rebuild + flash (explicit port!):
cd firmware && pio run -t upload --upload-port /dev/ttyUSB0

# 2. Boot capture (hardware reset) — expect:
#    [SCRATCH] Reserved 74752 B ... ; no AsyncTCP error; HTTP ready
.venv/bin/python /tmp/boot_capture.py 25 /tmp/boot_fixed.log

# 3. Health check — expect HTTP 200:
curl -s http://192.168.1.13/api/v1/device/health

# 4. Select thermal_v1 — expect HTTP 200:
.venv/bin/python /tmp/select_one.py thermal_v1

# 5. Select mlp — expect a CLEAN capacity failure, not a hang/reboot:
.venv/bin/python /tmp/select_one.py mlp

# 6. Host verify:
.venv/bin/python host/host.py verify --model-id thermal_v1 ...
```

---

## 9. Key Measurements (for reference)

| Measurement | Value | Where |
|---|---|---|
| Post-boot largest contiguous block | 69,620 B | Round-1 report |
| Setup-time (pre-LittleFS) largest block | 110,580 B | Round-2 fatal line |
| Setup-time total free heap | 216,808 B | Round-2 fatal line |
| Free heap after greedy 110,560 B reservation | 106,232 B | boot_scratch73k.log |
| Free heap right before HTTP init (greedy build) | 46,864 B | boot_scratch73k.log |
| mlp size / thermal_v1 size | 117,976 B / 72,528 B | catalog |
