# NeuralEdge — Runtime-Configurable FPGA NPU (Architecture Plan)

## 1. Problem Statement

The current FPGA accelerator ([`rtl/mlp_accel.v`](rtl/mlp_accel.v:76)) is a **single hardcoded 3-layer MLP**:

- Topology is baked in as [`localparam`](rtl/mlp_accel.v:83) (`L1_IN=1024, L1_OUT=64, L2_IN=32, L2_OUT=2`). Changing it requires editing RTL and re-synthesizing.
- Weights are loaded at **bitstream synthesis time** via [`$readmemh`](rtl/mlp_accel.v:111) from `.hex` files in [`rtl/hex/thermal/`](rtl/hex/thermal). There is **no runtime weight loading** — swapping models means regenerating the bitstream.
- Only Dense + ReLU + Argmax are supported. No Conv2D, DepthwiseConv2D, pooling, softmax, reshape.
- Fixed-point Q4.12 weights / Q8.8 activations, 16-bit — a private format that does not match TFLite.

The ESP32 firmware ([`firmware/src/inference_engine.cpp`](firmware/src/inference_engine.cpp:1)) already has a clean backend-agnostic facade with two backends: an FPGA backend that streams uint8 to the baked-in MLP, and an optional TFLite-Micro backend. The gap is that the **FPGA backend can only drive the one model baked into the bitstream**.

**Goal:** Make the FPGA a **fixed, reusable compute engine** (one bitstream, never re-synthesized per model) that accelerates **arbitrary user-uploaded int8 TFLite models** within scope, with the ESP32 running the graph interpreter and offloading heavy ops to the FPGA.

## 2. Locked Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Op scope | MLP + Conv2D CNNs: Conv2D, DepthwiseConv2D, MaxPool, AvgPool, FullyConnected, ReLU, ReLU6, Softmax, Reshape | Covers exported MNIST CNN and small mobile CNNs |
| Weight loading | Dedicated ESP32→FPGA **SPI** link (10–40 MHz) writing into BRAM; UART for activations/control | 2.5 MB loads in ~0.5 s vs ~217 s at 115200 baud |
| ESP32 variant | Plain ESP32-WROOM, no PSRAM, 520 KB SRAM, 4 MB flash | Model lives in flash (4 MB), streamed per layer; SRAM holds only activation buffers. MobileNetV1 0.25x@96 is the primary CNN target; MobileNetV2 0.35x@96 is achievable with two deltas (ESP32-side Add + weight-tiling) |
| Quantization | Full **int8** TFLite quantization (int8 weights, int8 activations, int8 I/O) | Matches TFLite int8 op semantics exactly; FPGA MAC = int8×int8→int32 accumulate + requantize |

## 3. Target Architecture

```mermaid
flowchart LR
    subgraph Host["Host PC / Phone"]
        U["Upload .tflite over Wi-Fi"]
    end
    subgraph ESP["ESP32-WROOM - graph interpreter"]
        FS["LittleFS - model.tflite in flash"]
        GR["TFLite graph parser"]
        SPI["SPI master - weights"]
        UA["UART2 - activations + commands"]
    end
    subgraph FPGA["FPGA - fixed soft-NPU bitstream"]
        SPIS["SPI slave -> weight BRAM"]
        SEQ["Layer sequencer + cmd parser"]
        GEMM["GEMM engine - int8xint8->int32"]
        CONV["Conv2D / DepthwiseConv2D - im2col"]
        POOL["MaxPool / AvgPool"]
        ACT["ReLU / ReLU6 + requantize"]
        UAIO["UART RX/TX - activations"]
    end
    U -->|HTTP POST /upload| FS
    FS --> GR
    GR -->|per-layer weights| SPI
    GR -->|per-layer command + input act| UA
    SPI -->|SPI clk/mosi/cs| SPIS
    SPIS --> GEMM
    UA -->|UART| UAIO
    UAIO --> SEQ
    SEQ --> GEMM
    SEQ --> CONV
    SEQ --> POOL
    SEQ --> ACT
    GEMM --> ACT
    CONV --> GEMM
    POOL --> ACT
    ACT --> UAIO
    UAIO -->|output act| UA
    UA --> GR
```

### Data flow per inference

```mermaid
sequenceDiagram
    participant H as Host
    participant E as ESP32 interpreter
    participant F as FPGA NPU
    H->>E: POST /infer with float32 input
    E->>E: dequantize input to int8
    loop for each layer in graph
        E->>F: UART: layer command packet
        Note over F: parse op, dims, stride, pad, quant params
        E->>F: SPI: stream this layer int8 weights into BRAM
        E->>F: UART: stream input activations
        F->>F: compute Conv/GEMM/Pool + ReLU + requantize
        F->>E: UART: stream output activations
        E->>E: store output as next layer input
    end
    E->>E: argmax + label lookup
    E->>H: JSON result
```

## 4. FPGA Soft-NPU Design (fixed bitstream)

### 4.1 Compute units

- **GEMM engine** — generalized from the existing [`mac`](rtl/mlp_accel.v:35) unit. int8 × int8 → int32 accumulate (standard TFLite int8 GEMM), then requantize to int8 using per-output-channel scale/zero-point. Serves **FullyConnected** and **Conv2D** (via im2col).
- **Conv2D** — **v1 (recommended): ESP32-side im2col.** The ESP32 unrolls each input patch into a flat vector in SRAM and sends every Conv2D layer to the FPGA as a plain GEMM call, identical to FullyConnected. This **deletes the CONV block from the FPGA entirely** — only GEMM + Pool + Activation remain in hardware. Cost is more UART traffic (im2col expands input by k_h×k_w) and more ESP32 SRAM for the patch buffer, but since we are already UART-bound and RTL risk is the biggest unknown, trading more of the bottleneck we already have for a big cut in RTL surface area is the right v1 tradeoff. **v2 (later optimization): FPGA-side im2col** — the FPGA builds the im2col matrix internally, reducing UART traffic. Deferred until the pipeline is proven and UART cost is measured.
- **DepthwiseConv2D** — per-channel MAC (one input channel → one output channel, no cross-channel sum). Needed for MobileNet. Small dedicated unit or a mode of the GEMM engine.
- **Pooling** — streaming MaxPool/AvgPool over a K×K window with stride; small, no weights.
- **Activation / requantize** — ReLU/ReLU6 clamp + int8 requantization (multiply + shift per TFLite int8 requantize spec). Applied after GEMM/Conv.
- **Softmax** — small output; compute on ESP32 to save FPGA logic (output tensor is tiny).
- **Reshape** — no compute; handled on ESP32 by reinterpreting the activation buffer.
- **Add (residual)** — **NOT in FPGA scope.** Handled in ESP32 software: the skip-connection tensor is already buffered in SRAM (inherent to residual connections), so the ESP32 adds elementwise into the buffer as the FPGA's streamed output for the project layer arrives. No extra UART round trip, no FPGA logic. Total data across all adds in MobileNetV2 0.35x@96 is ~15 KB — sub-millisecond on a 240 MHz core.

### 4.2 Memory map

- **Weight BRAM** (dual-port, int8) — holds **one layer's weights at a time**, overwritten each layer via SPI. Sized to the largest single layer that fits Artix-7 XC7A35T BRAM. **Corrected BRAM budget:** XC7A35T has 50 BRAM blocks × 36 Kb = 1,800 Kb ≈ **225 KB total raw BRAM** (not 600 KB as previously stated). After reserving BRAM for activation buffers, UART FIFOs, and im2col scratch, ~100 KB is available for weights — but this must be justified line-by-line, not assumed.
- **Weight-tiling** — layers whose int8 weights exceed the BRAM budget (e.g. MobileNetV2 0.35x@96's `conv_last_1x1` at 140 KB) are **tiled**: the ESP32 splits the layer into N sub-layer calls, loading ~70 KB of output-channel weight columns via SPI each time, running the GEMM, and concatenating the results. This is a general rule in the layer-command protocol, not a MobileNetV2 special case. A 1×1 conv is a plain GEMM over output channels, so tiling is trivial.
- **Activation buffers** — input and output activation buffers in BRAM. For scoped CNNs these are small (e.g. MNIST CNN: 28×28×16 = 12.5 KB, 14×14×32 = 6.3 KB) and fit on-chip.

### 4.3 Layer command packet (over UART)

A small binary header the ESP32 sends before each layer so the FPGA sequencer can configure the compute units. Tentative fields:

| Field | Width | Meaning |
|---|---|---|
| magic | 8 bit | 0xA5 — frame sync |
| op | 8 bit | 1=FC, 2=Conv2D, 3=DepthwiseConv2D, 4=MaxPool, 5=AvgPool, 6=ReLU, 7=ReLU6 |
| flags | 8 bit | has_bias, has_relu, etc. |
| in_h | 16 bit | input height (1 for FC) |
| in_w | 16 bit | input width |
| in_c | 16 bit | input channels |
| out_c | 16 bit | output channels |
| k_h | 8 bit | kernel height (1 for FC) |
| k_w | 8 bit | kernel width |
| stride | 8 bit | stride |
| pad | 8 bit | padding |
| weight_bytes | 32 bit | number of int8 weights to expect over SPI |
| in_act_bytes | 32 bit | number of int8 input activations over UART |
| out_act_bytes | 32 bit | number of int8 output activations FPGA will return |
| out_scale | 32 bit | float / fixed requantize scale |
| out_zero_point | 32 bit | int8 zero point |

Followed by: SPI weight stream, then UART input-activation stream, then FPGA returns UART output-activation stream.

### 4.4 SPI slave RTL (new)

- ESP32 SPI master (HSPI/VSPI) → FPGA SPI slave on 4 JA wires (SCK, MOSI, CS, optional MISO).
- Slave writes incoming bytes into weight BRAM with an auto-increment address; a `weight_bytes` count from the command packet terminates the write and arms the compute.
- Target 10–40 MHz; Basys3 JA pins are rated for this with careful XDC timing.

## 5. Activation Bandwidth — Design Note

Activations are larger than the current 1024-byte MLP input. At 115200 baud a 12.5 KB tensor takes ~1.1 s each way; a 4-layer CNN would be ~9 s — too slow.

**Recommendation:** raise UART to **2–4 Mbps** by parameterizing [`uart_rx.v`](rtl/uart/uart_rx.v:1) / [`uart_tx.v`](rtl/uart/uart_tx.v:1) (baud is already a parameter in the ESP32 driver via [`FPGA_UART_BAUD`](firmware/include/config.h:66)). At 4 Mbps, 12.5 KB ≈ 25 ms/transfer; a 4-layer CNN ≈ ~200 ms inference — acceptable for a prototype.

**Optional faster path (later):** retain intermediate activations on-FPGA between layers (they fit for scoped CNNs) so only the first input and final output cross UART. This needs the FPGA to sequence layers itself — a larger RTL effort, deferred.

## 6. ESP32 Firmware Changes

### 6.1 New SPI master driver

- `firmware/include/fpga_spi.h` + `firmware/src/fpga_spi.cpp` — ESP-IDF SPI master on HSPI, streams a layer's int8 weights (read directly from the TFLite flatbuffer in flash) to the FPGA.

### 6.2 New fpga-offload backend

- A new backend (alongside the existing FPGA-descriptor and TFLite-Micro backends) that:
  - Parses the TFLite graph: subgraphs, operators, tensor shapes, quantization params, and the weight data offsets in the flatbuffer.
  - For each supported op, drives the FPGA: send command packet (UART), stream weights (SPI from flash), stream input activations (UART), read output activations (UART).
  - Keeps only the current input + output activation buffers in SRAM (double-buffer). Weights are never fully resident in RAM — read from flash per layer.
  - Unsupported ops → fall back to TFLite-Micro local compute (hybrid) if compiled in, else reject the model with a clear error.
- Integrate into the facade in [`firmware/src/inference_engine.cpp`](firmware/src/inference_engine.cpp:1) as a third `BACKEND_FPGA_OFFLOAD` id, selected when a `.tflite` is uploaded and the FPGA link is up.

### 6.3 SRAM budget (ESP32-WROOM, 520 KB)

- Input activation buffer + output activation buffer (double-buffer): peak is the largest intermediate tensor × 2. For MobileNetV1 0.25x@96: 36,864 bytes × 2 = **72 KB**. For MobileNetV2 0.35x@96: 110,592 bytes × 2 = **216 KB**. Both fit in 520 KB.
- TFLite flatbuffer stays in flash (memory-mapped) — not copied to RAM. **The model size limit is flash (4 MB), not SRAM.** The earlier "300 KB total weights" limit was incorrect.
- Per-layer weight chunk read from flash into a small ring buffer before SPI streaming — a few KB.
- Skip-connection buffer for residual Add ops (MobileNetV2): max residual operand is 4,608 bytes — negligible.
- **#ifdef out the TFLM tensor arena** (`TENSOR_ARENA_SIZE=96KB`) in the offload build. The offload path only needs a flatbuffer *parser*, not a full TFLM runtime/arena. This frees 96 KB of SRAM that would otherwise be wasted.
- Other SRAM consumers to budget explicitly: lwIP/Wi-Fi stack (~40–70 KB), AsyncWebServer + TCP buffers, task stacks, heap fragmentation safety margin (~100–150 KB total for Wi-Fi+HTTP+heap).
- **Net SRAM budget for MobileNetV2 0.35x@96:** 216 KB (act buffers) + ~150 KB (Wi-Fi/HTTP/heap) + ~10 KB (ring/skip buffers) ≈ 376 KB, leaving ~144 KB headroom. Tight but feasible.
- **Net SRAM budget for MobileNetV1 0.25x@96:** 72 KB (act buffers) + ~150 KB (Wi-Fi/HTTP/heap) + ~10 KB ≈ 232 KB, leaving ~288 KB headroom. Comfortable.

## 7. Host / Training Changes

- Update [`host (1).py`](host (1).py:156) `export` to produce **full int8 quantized** TFLite (int8 weights, int8 activations, int8 I/O) using a representative dataset, instead of dynamic-range quantization. This is required so the FPGA int8 GEMM matches the reference exactly.
- Keep `upload` / `infer` / `status` / `fpga-descriptor` commands; the descriptor path remains for the legacy baked-in bitstream, the `.tflite` path now routes to the offload backend.
- Add a `verify` command that runs the same input through the ESP32+FPGA and through local TFLite and reports max abs difference.

## 8. Constraints & Scope Guards

- **FPGA BRAM** (~100 KB for weights out of 225 KB total raw): one layer's weights at a time. Layers exceeding this are **tiled** into sub-layer calls by the ESP32 (not rejected).
- **ESP32 SRAM** (520 KB): peak activation buffer (largest tensor × 2) + Wi-Fi/HTTP/heap (~150 KB) + ring/skip buffers (~10 KB). Model stays in flash (4 MB) — **no total-weight SRAM limit**.
- **Model size**: limited by flash (4 MB), not SRAM. MobileNetV1 0.25x@96 (~203 KB few-class, ~454 KB ImageNet-1000) and MobileNetV2 0.35x@96 (~0.7 MB) both fit.
- **Op coverage**: FC, Conv2D (via ESP32-side im2col + GEMM), DepthwiseConv2D, MaxPool, AvgPool, ReLU, ReLU6, Softmax (on ESP32), Reshape (on ESP32), Add (on ESP32, software). Models using other ops are rejected or fall back to local TFLite-Micro.
- **Accuracy**: int8 FPGA path must match TFLite int8 reference within 1-class / small tolerance, verified by the `verify` command.

## 9. Implementation Order (matches todo list)

1. Design + document the FPGA instruction protocol (this doc + a protocol spec).
2. SPI slave RTL + weight BRAM.
3. Refactor [`mlp_accel.v`](rtl/mlp_accel.v:76) MAC into a reusable int8 GEMM engine.
4. Conv2D / DepthwiseConv2D via im2col + GEMM.
5. Pooling unit.
6. Activation + requantize unit.
7. Layer sequencer + command-packet parser.
8. Raise UART baud; parameterize [`uart_rx.v`](rtl/uart/uart_rx.v:1) / [`uart_tx.v`](rtl/uart/uart_tx.v:1).
9. New FPGA top-level wiring everything.
10. XDC constraints for SPI pins.
11. ESP32 SPI master driver.
12. ESP32 TFLite graph parser + fpga-offload backend.
13. Integrate offload backend into the facade.
14. Host int8 export.
15. Host upload/infer verification.
16. End-to-end MNIST CNN test vs reference.
17. Docs (README, esp.md, docs/FPGA_INTEGRATION.md).

## 10. Risks

- **Artix-7 XC7A35T capacity**: a GEMM engine + pool + requantize + SPI slave must fit in ~20,800 LUTs and 225 KB BRAM. **Mitigation: v1 uses ESP32-side im2col**, deleting the CONV block from the FPGA entirely — only GEMM + Pool + Activation + SPI slave + sequencer remain. This is the single biggest RTL risk reduction. Verify LUT/BRAM usage with an explicit budget (weight buffer, in-act buffer, out-act buffer, UART FIFOs) before RTL starts.
- **im2col Conv2D address generation** (only relevant for v2 FPGA-side im2col): getting arbitrary kernel/stride/pad addressing correct while sharing one BRAM-backed weight buffer is the most bug-prone piece. **Mitigation: v1 avoids this entirely** by doing im2col on the ESP32. When v2 is attempted, bring up Conv2D incrementally with a testbench comparing one isolated conv layer's output bit-exactly against the TFLite reference.
- **SPI timing on Basys3 JA**: 10–40 MHz needs careful XDC setup/hold constraints. Mitigate by starting at 10 MHz and raising only if timing closes.
- **int8 requantize fidelity**: TFLite int8 requantize uses a specific multiply+round+shift. Must replicate exactly or accuracy drifts. Mitigate by unit-testing the requantize RTL against the TFLite reference values.
- **ESP32 flash read throughput** for weight streaming: memory-mapped flash read is fast enough at the SPI clock chosen; verify with the `verify` command.
- **UART bandwidth**: MobileNetV2 0.35x@96 transfers ~1.02 MB of activations across 54 layers. At 2 Mbaud (200 KB/s) → ~5.3 s; at 4 Mbaud (400 KB/s) → ~2.7 s. Slow but not a regression vs the current UART-bound path. On-FPGA activation retention is NOT feasible on XC7A35T (largest tensor 108 KB > weight BRAM budget). Defer.
