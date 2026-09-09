# NeuralEdge — Post-Fix-1 Report: Heap Fragmentation Blocks All Runtime Model Selects (Report #2 for Claude)

## 1. Executive Summary

This is a **follow-up report after applying your Fix 1** (swap `fpga_offload_ready()` → `fpga_offload_link_ready()` at the two call sites in `inference_engine.cpp`). Fix 1 is **verified working**: at boot, the catalog restore now loads `thermal_v1` (72,528 B) through the **NPU offload** path — `[FPGA-OFL] Loaded: NPU offload | ops=3 | tensors=10 | io=1/1`.

However, **every runtime `select` still fails with HTTP 422 — including a re-select of the very same `thermal_v1` that loaded fine at boot.** Fresh, clean serial captures (hardware reset to clear the FIFO, then one HTTP select) prove the true root cause:

```
[TFG] malloc failed for 72528 bytes, largest block: 69620, free heap: 136620   ← thermal_v1 (smallest model!)
[FPGA-OFL] Graph parse failed
[INF] NPU offload load failed, trying TFLite fallback
[TFLITE] OOM — cannot allocate 72528 B model buffer, free heap: 136904
[RTM] select: backend load failed for 'thermal_v1'
```

**Root cause: post-boot internal-heap fragmentation.** The free heap is ~136–137 KB, but the **largest contiguous free block is capped at 69,620 B** — below the smallest model (72,528 B). At boot, before the HTTP stack is initialised, the largest block is larger (thermal loaded with `heap free: 80448`). Once AsyncWebServer / AsyncTCP / LwIP finish allocating and freeing their buffers, the heap is fragmented so no model can allocate its buffer. This affects **all** models regardless of size.

**Also resolved (negative result):** the device is **NOT live-looping**. The earlier multi-MB serial flood of `[RTM] select: backend load failed for 'mlp'` was **100% stale kernel-FIFO replay** — the CP2102 FIFO was draining old bytes faster than the 115200-baud physical rate. After a hardware reset, the device sat completely silent (0 bytes in 18 s of idle capture), and one HTTP select produced exactly one failure burst (441 B).

## 2. Fix 1 Status (applied, built, flashed, verified)

| Item | Status |
|------|--------|
| Fix 1 applied: `fpga_offload_ready()` → `fpga_offload_link_ready()` at 2 call sites in `inference_engine.cpp` (`inference_engine_load` line 496 and `fpga_offload_backend::load` line 289) | ✅ Done |
| Fix 2 (static buffers): **Not applied** — infeasible. `dram0_0_seg` budget = 124,580 B; static `.dram0.data` 27,512 + `.dram0.bss` 94,744 = 122,256 B → only ~2.3 KB linker headroom. No room for static model/arena buffers. | ⛔ Skipped |
| Build + flash (`pio run -t upload`, esp32dev env) | ✅ Done |
| Boot restore of thermal_v1 via NPU offload | ✅ `[FPGA-OFL] Loaded: NPU offload \| ops=3 \| tensors=10 \| io=1/1` |

## 3. Definitive Serial Evidence (hardware-reset capture, /dev/ttyUSB0 @ 115200)

Method: esptool-style reset via RTS/DTR (clears kernel FIFO + device state), 18 s boot capture, exactly one `POST /api/v1/models/select`, 18 s post-select capture.

### 3.1 Boot (complete, clean)
```
E (354) psram: PSRAM ID read error: 0xffffffff        ← no PSRAM (expected, esp32dev)
=== NeuralEdge ESP32 Face Recognition Firmware ===
[FS] LittleFS mounted
[WiFi] Connected — IP: 192.168.1.13  free_heap: 164636 B
...
[FPGA SPI] Init HSPI CLK=14 MOSI=13 MISO=12 CS=15 @ 4000000 Hz (full-duplex)
[FPGA SPI] ready
[FPGA OFFLOAD] ready (full-SPI mode)
[TFLITE] Op resolver initialised
[STORE] catalog loaded: 3 model(s), active='thermal_v1'
[INF] Restoring catalog model 'thermal_v1'
[TFG] Read 72528/72528 bytes, heap free: 80448          ← alloc OK at boot
[TFG] Parsed: 10 tensors, 3 ops, 1 inputs, 1 outputs
[FPGA-OFL] Loaded: NPU offload | ops=3 | tensors=10 | io=1/1
[STORE] active model now 'thermal_v1'
[RTM] active model now 'thermal_v1'
[INF] Catalog model ready
[SYS] Free heap before HTTP init: 84168 B
[HTTP] Server ready: http://192.168.1.13/
```
Boot bytes: 1,963. **Idle after boot: 0 bytes** (no chatter, no polling loop).

### 3.2 select('mlp') — 117,976 B
```
===== SELECT HTTP ERROR: HTTP Error 422 =====
[TFG] malloc failed for 117976 bytes, largest block: 69620, free heap: 135024
[FPGA-OFL] Graph parse failed
[INF] NPU offload load failed, trying TFLite fallback
[TFLITE] OOM — cannot allocate 117976 B model buffer, free heap: 135024
[RTM] select: backend load failed for 'mlp'
```
Post-select bytes: 441 (one burst, then silent).

### 3.3 select('thermal_v1') — 72,528 B, the SMALLEST model (re-select, same id that booted fine)
```
===== SELECT thermal_v1 HTTP ERROR: HTTP Error 422 =====
[TFG] malloc failed for 72528 bytes, largest block: 69620, free heap: 136620
[FPGA-OFL] Graph parse failed
[INF] NPU offload load failed, trying TFLite fallback
[TFLITE] OOM — cannot allocate 72528 B model buffer, free heap: 136904
[RTM] select: backend load failed for 'thermal_v1'
```
Post-select bytes: 441 (one burst, then silent).

## 4. Root-Cause Analysis

### 4.1 The 69,620 B ceiling — a fixed post-boot fragmentation bound

| Context | Requested | Largest free block | Free heap | Result |
|---------|-----------|-------------------|-----------|--------|
| Boot, thermal (before HTTP init) | 72,528 B | ≥ 72,528 B | 80,448 B (after alloc) | ✅ loaded |
| Runtime, thermal | 72,528 B | 69,620 B | 136,620 B | ❌ |
| Runtime, mlp | 117,976 B | 69,620 B | 135,024 B | ❌ |

Two independent selects report the **same largest block: 69,620 B** even though total free heap is ~136–137 KB. This is a stable fragmentation ceiling: ~66 KB of free heap is scattered in blocks < 69 KB (WiFi/LwIP/AsyncTCP allocations pinned between them). The 69,620 B figure matching across calls (not decaying) indicates the fragmentation pattern is stable post-boot, not incremental leak growth.

### 4.2 Why the boot restore succeeds but runtime selects fail

Boot order in `setup()` ([`main.cpp:297`](firmware/src/main.cpp:297)): FS → WiFi → camera (disabled) → **runtime restore of thermal_v1** (line 337) → HTTP init (line 374). At restore time, free heap ≈ 84 KB (after the 72.5 KB model buffer is already allocated: `[TFG] Read 72528/72528 bytes, heap free: 80448` → the ~84 KB before HTTP init). The **HTTP stack then allocates** (AsyncWebServer + AsyncTCP tasks, LwIP buffers) after the model buffer is already in place, so the restore succeeds. At runtime, `inference_engine_load()` frees all backends first ([`inference_engine.cpp:483-489`](firmware/src/inference_engine.cpp:483)) — freeing the 72.5 KB buffer — but the freed hole is **below** the pinned HTTP/LwIP allocations, so the resulting contiguous block is capped at 69,620 B.

### 4.3 Why earlier captures looked like a live loop

The CP2102 USB-UART kernel FIFO accumulated megabytes of stale bytes during repeated select attempts. On a new monitor open, the FIFO replays them **faster than the 115200-baud physical rate** (observed ~42–46 KB/s vs ~11.5 KB/s physical max), producing apparent "floods" and truncated line tails. Hardware reset + fresh capture disproves the loop hypothesis definitively.

## 5. Current Device State (HTTP, correct SDK endpoints)

`GET /api/v1/device/health` + `/api/v1/device/info` + `/api/v1/models`:
- Platform: `NeuralEdge ESP32 Runtime Manager`, api v1, health `ok`, uptime stable (no reboots)
- `model_ready: false`, `active_backend: "none"`, `model_info: "No model loaded"`, `fpga_link: true`
- `free_heap: ~142,700 B` idle; `active_model_id: "thermal_v1"` (persisted catalog id, but not loaded in RAM)
- Models: `iris_v1` (117,976 B, labels setosa/versicolor/virginica), `thermal_v1` (72,528 B, labels cold/warm/hot), `mlp` (117,976 B, no labels)

## 6. What We Need From Claude

A concrete, minimal fix that gets a model loaded **at runtime** (post-HTTP-init) on the no-PSRAM esp32dev with ~137 KB free but a ~69,620 B contiguous ceiling. Fix 2 (static buffers) is off the table (no linker headroom — see §2).

Candidate directions we can evaluate/implement immediately:

1. **Defragment before select** — the freed model-buffer hole sits below pinned HTTP/LwIP allocations. Can we reorder allocations so the model buffer lands in the large top region (e.g., allocate model buffer BEFORE AsyncWebServer/LwIP init and keep it resident across selects; or on select, temporarily tear down / re-init HTTP)? What exactly is pinned where, and can any of it be made movable/reducible (AsyncTCP task stack `CONFIG_ASYNC_TCP_STACK_SIZE=8192`, LwIP PBUF pools, `tcpip` task, mDNS, catalog struct ~4.4 KB freed before load)?
2. **Allocate the model buffer once at boot, reuse across selects** — a single persistent buffer sized to the largest model (118 KB) grabbed during the pre-HTTP window (free heap ~164 KB at WiFi connect, ~84 KB post-restore), then memcpy models into it on select. Requires the boot restore to be deferred/restructured; ~118 KB persistent buffer leaves little headroom — evaluate.
3. **Stream/parse from LittleFS without a full-buffer malloc** — TFLite Micro `GetModel` needs a contiguous flatbuffer, but the NPU-offload parser ([`tflite_graph.cpp`](firmware/src/tflite_graph.cpp:253)) reads fields via offsets — could it consume the file directly (memory-mapped read per field, or chunked read) instead of a single 118 KB `malloc`? This would make offload effectively fragmentation-proof.
4. **Reduce the fragmentation ceiling** — identify the 66 KB of scattered blocks via `heap_caps_get_info(MALLOC_CAP_8BIT)` at select time (we can add a one-line debug print of `heap_caps_get_free_size` + largest block before/after each alloc) and shrink/eliminate the largest pinning allocations.

Please specify: (a) which approach is most robust, (b) the exact code/config change with file:line references, (c) verification steps (we have flash + serial + HTTP available).

## 7. Reproduction & Verification (for us to run after your fix)

```
# After re-flash, from repo root:
.venv/bin/python /tmp/select_one.py mlp        # expect HTTP 200 + [FPGA-OFL] Loaded or TFLite OK
.venv/bin/python /tmp/select_one.py thermal_v1 # expect HTTP 200
python host/host.py verify --ip 192.168.1.13 --model-path models/model_mlp_int8.tflite --input 5.1,3.5,1.4,0.2
```

## 8. Key File References

- [`inference_engine.cpp:483`](firmware/src/inference_engine.cpp:483) — `inference_engine_load()`: resets all backends, then offload → TFLite fallback
- [`inference_engine.cpp:280`](firmware/src/inference_engine.cpp:280) — `fpga_offload_backend::load()`: calls `tflite_graph_load()`, frees graph on parse failure
- [`tflite_graph.cpp:253`](firmware/src/tflite_graph.cpp:253) — `tflite_graph_load()`: `ps_malloc`→`malloc`, OOM print at line 275 with `heap_caps_get_largest_free_block`
- [`inference_engine.cpp:142`](firmware/src/inference_engine.cpp:142) — `tflite_backend::load()`: model buffer alloc, OOM print, `ensure_arena()` (48 KB)
- [`runtime_manager.cpp:172`](firmware/src/runtime/runtime_manager.cpp:172) — `runtime_manager_model_select()`: the `[RTM] select:` failure print
- [`main.cpp:297`](firmware/src/main.cpp:297) — `setup()`: restore-before-HTTP ordering
- [`platformio.ini`](firmware/platformio.ini) — esp32dev env: `-DTENSOR_ARENA_SIZE=49152`, `-DCONFIG_ASYNC_TCP_STACK_SIZE=8192`
