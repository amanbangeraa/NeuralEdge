# NeuralEdge — ESP32-WROVER (4 MB PSRAM) Upgrade Path

This is a **delta plan** that builds on [`plans/runtime_fpga_npu.md`](plans/runtime_fpga_npu.md:1). It describes what changes when the ESP32 module is upgraded from the plain WROOM (520 KB SRAM, no PSRAM) to an **ESP32-WROVER with 4 MB external PSRAM**. The FPGA soft-NPU bitstream and the host tooling are unchanged; only the ESP32 firmware and the achievable model scope change.

## 1. Why this upgrade matters

The base plan targets **MobileNetV1 0.25x@96** on WROOM (model in 4 MB flash, streamed per layer; SRAM holds only activation buffers). MobileNetV2 0.35x@96 is also achievable on WROOM with ESP32-side Add + weight-tiling. With 4 MB PSRAM on the WROVER:

- The **full model can be resident in RAM** (loaded once at upload time), so per-layer weight reads from flash are eliminated.
- **Larger intermediate activation tensors** fit (up to 256 KB each), enabling deeper/wider CNNs like MobileNetV2 1.0x@224.
- **MobileNetV2-class CNNs (~2.5 MB int8 weights)** run faster — weights in PSRAM, no flash-read latency.
- **Repeated inference is faster** because weights are already in PSRAM; only the SPI transfer to the FPGA remains.
- **Note:** MobileNetV2 is already runnable on WROOM (with ESP32-side Add + weight-tiling); the WROVER makes it faster and unlocks larger variants.

## 2. What stays the same

- The **FPGA soft-NPU bitstream** — identical RTL (GEMM, Conv2D, DepthwiseConv2D, Pool, ReLU, requantize, SPI slave, sequencer). The FPGA does not know or care whether the ESP32 has PSRAM.
- The **layer command packet protocol** over UART and the **SPI weight-streaming protocol** — unchanged.
- The **host tooling** ([`host (1).py`](host (1).py:1)) — `export` still produces full int8 TFLite; `upload` / `infer` / `status` / `verify` unchanged.
- The **inference_engine facade** ([`firmware/src/inference_engine.cpp`](firmware/src/inference_engine.cpp:1)) — same three-backend structure; the offload backend just uses PSRAM-backed buffers.

## 3. What changes on the ESP32

### 3.1 Build config

In [`firmware/platformio.ini`](firmware/platformio.ini:1):

```ini
build_flags =
    -DCORE_DEBUG_LEVEL=0
    -DBOARD_HAS_PSRAM=1
    -DESP32_ENABLE_PSRAM_MODEL_CACHE
```

In [`firmware/include/config.h`](firmware/include/config.h:1):

```c
#define BOARD_HAS_PSRAM 1
// Full model can be resident in PSRAM
#define MODEL_MAX_BYTES (4 * 1024 * 1024)   // 4 MB — fits MobileNetV2 int8
// Larger activation buffers now fit in PSRAM
#define ACT_BUFFER_MAX_BYTES (256 * 1024)  // 256 KB per activation tensor
```

### 3.2 Model residency (new)

On the WROOM, the `.tflite` file stays in flash and weights are read per layer. On the WROVER, the offload backend **loads the entire model into PSRAM once** at upload time:

- `POST /upload` writes the file to LittleFS (flash) for persistence, **and** copies it into a PSRAM buffer for fast access.
- At boot, if a model is persisted, it is copied from flash into PSRAM during `setup()`.
- Per-layer weight streaming now reads from the PSRAM buffer (fast, deterministic) instead of flash (slower, variable latency).

This is the single biggest firmware difference. It is gated behind `BOARD_HAS_PSRAM` so the same source compiles for both modules.

### 3.3 Activation buffers in PSRAM

The input/output activation double-buffer moves to PSRAM, allowing much larger tensors (e.g. MobileNetV2 early layers: 112×112×32 int8 = 400 KB — impossible on WROOM, trivial in PSRAM).

### 3.4 Optional weight cache for repeated inference

Because weights are in PSRAM, the ESP32 can keep the **most-recently-used layer's weights** ready for the next SPI transfer without re-reading. For models run repeatedly (e.g. a live camera loop) this removes flash-read overhead entirely after the first frame.

## 4. Expanded model scope

| Class | Example | Total int8 weights | WROOM | WROVER |
|---|---|---|---|---|
| Tiny CNN | MNIST CNN | ~50 KB | ✓ | ✓ |
| Small CNN | custom 16/32-channel | ~300 KB | ✓ (limit) | ✓ |
| MobileNetV1 | 0.25/0.5 top | ~0.5–1.3 MB | ✗ | ✓ |
| MobileNetV2 | 1.0x, 224×224 | ~2.5 MB | ✗ | ✓ |
| MobileNetV2 | 0.35x, 96×96 | ~0.7 MB | ✗ | ✓ (good edge fit) |

**Recommended edge target on WROVER**: MobileNetV2 0.35x at 96×96 input — small, fast, and a strong transfer-learning base for custom edge datasets.

## 5. FPGA BRAM is still the bottleneck

Even with PSRAM on the ESP32, the FPGA still loads **one layer's weights at a time** into its ~100 KB BRAM (out of 225 KB total raw BRAM on XC7A35T) over SPI. PSRAM does **not** remove this constraint — it only removes the ESP32-side flash-read cost. Layers whose weights exceed FPGA BRAM are **tiled** into sub-layer calls by the ESP32 (not rejected).

For MobileNetV2 0.35x@96, the largest single layer (`conv_last_1x1`, 112→1280 channels, 1×1) is 140 KB — tiled into 2 sub-layer calls of ~70 KB each. For MobileNetV2 1.0x@224, the largest layer is larger but still tileable.

## 6. Activation bandwidth — still the limiting factor

MobileNetV2 has many layers; even at 4 Mbps UART, streaming every intermediate activation both ways adds up. Two strategies, selectable at build time:

1. **Stream-all (default, simple)**: every layer's input and output crosses UART. Works, but MobileNetV2 0.35x@96 may take ~1–2 s per inference.
2. **On-FPGA retention (later optimization)**: keep small intermediate activations on-FPGA between adjacent layers so only the first input and final output cross UART. Needs the FPGA to sequence multiple layers per command — a larger RTL effort, deferred. This is the same optimization noted in the base plan and becomes more valuable on the WROVER because the models are bigger.

## 7. Firmware changes summary (delta vs base plan)

| File | WROOM (base) | WROVER (this plan) |
|---|---|---|
| [`firmware/platformio.ini`](firmware/platformio.ini:1) | `BOARD_HAS_PSRAM=0` | `BOARD_HAS_PSRAM=1` + cache flag |
| [`firmware/include/config.h`](firmware/include/config.h:1) | `MODEL_MAX_BYTES 512KB`, small act buffers | `MODEL_MAX_BYTES 4MB`, `ACT_BUFFER_MAX_BYTES 256KB` |
| `firmware/src/inference_engine.cpp` offload backend | read weights from flash per layer | load full model into PSRAM; read weights from PSRAM per layer |
| Activation buffers | SRAM (small) | PSRAM (large) |
| Weight source | flash (memory-mapped) | PSRAM buffer |

All changes are `#ifdef BOARD_HAS_PSRAM` gated so one source tree serves both modules.

## 8. Implementation order (delta)

These steps are **in addition to** the base plan's 17 steps and apply only when targeting the WROVER:

1. Flip `BOARD_HAS_PSRAM=1` in [`firmware/platformio.ini`](firmware/platformio.ini:1) and [`firmware/include/config.h`](firmware/include/config.h:1).
2. Add a PSRAM model-residency path in the offload backend: copy uploaded `.tflite` into a `ps_malloc`'d buffer; read weights from it per layer.
3. Move activation double-buffers to PSRAM; raise `ACT_BUFFER_MAX_BYTES`.
4. Add the optional weight-cache for repeated-inference loops.
5. Export a MobileNetV2 0.35x@96 int8 model from the host and run the end-to-end `verify` test on the WROVER+FPGA.
6. Document the WROVER path in `docs/FPGA_INTEGRATION.md`.

## 9. Risks specific to the WROVER path

- **PSRAM access latency** is higher than SRAM; weight streaming from PSRAM over SPI must be benchmarked. Mitigate by DMA-ing weight chunks from PSRAM to the SPI TX FIFO.
- **PSRAM stability** at the SPI clock chosen for the FPGA link — the FPGA SPI and PSRAM share the ESP32's SPI bus resources on some pin mappings. Verify pin assignments avoid conflicts (use VSPI for FPGA, HSPI is shared with flash on some boards).
- **Power**: 4 MB PSRAM + MobileNetV2 inference draws more current than the WROOM path; confirm the WROVER module's regulator and the FPGA board's shared supply can handle it.
