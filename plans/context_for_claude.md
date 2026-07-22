# NeuralEdge — Comprehensive Context & Questions for Review

> **Purpose:** This document gives a reviewing AI assistant (Claude) complete context about the NeuralEdge project, the planned architecture transformation, and the open technical questions that need answering before implementation begins. Questions for the reviewer are in **[Q]** blocks at the end of each section and consolidated in Section 9.

---

## 1. Project Overview

**NeuralEdge** is an FPGA AI co-processor system. Today it consists of:

- A **Digilent Basys3 FPGA board** (Xilinx Artix-7 XC7A35T-1CPG236C) running a **hardcoded 3-layer MLP** accelerator bitstream.
- An **ESP32-WROOM** microcontroller that handles Wi-Fi, HTTP server, model upload, and streams input pixels to the FPGA over UART.
- A **host PC toolkit** ([`host (1).py`](host (1).py:1)) for training, exporting, uploading, and running inference.

The system currently works for two hardcoded use cases:
1. **Thermal human detection** — a 1024→64→32→2 MLP baked into the FPGA bitstream.
2. **MNIST digit recognition** — a 784→64→32→10 MLP.

### The problem

The FPGA accelerator is **model-specific**: the MLP topology is baked in as Verilog `localparam` and the weights are loaded at synthesis time via `$readmemh` from `.hex` files. Changing the model requires editing RTL and re-synthesizing the bitstream. The user wants the FPGA to become a **fixed, reusable compute engine** (one bitstream, never re-synthesized per model) that can accelerate **arbitrary user-uploaded int8 TFLite models** within a defined op scope.

### The goal

Transform the FPGA from a hardcoded MLP into a **runtime-configurable soft-NPU** where:
- The **ESP32** runs a TFLite graph interpreter, parsing the uploaded `.tflite` model and dispatching layers to the FPGA.
- The **FPGA** is a fixed bitstream with reusable compute units (GEMM, Conv2D, Pool, Activation) that load weights at runtime over SPI and stream activations over UART.
- The **user** uploads any in-scope int8 TFLite model over Wi-Fi and runs inference without touching the FPGA bitstream.

---

## 2. Current Codebase Structure

### 2.1 FPGA RTL ([`rtl/`](rtl/))

| File | Role |
|---|---|
| [`rtl/mlp_accel.v`](rtl/mlp_accel.v:76) | The hardcoded 3-layer MLP accelerator. Topology via `localparam L1_IN=1024, L1_OUT=64, L2_IN=64, L2_OUT=32, L3_IN=32, L3_OUT=2` (line 83). Weights via `$readmemh("hex/thermal/bias_l1.hex", b1_mem)` (line 111). Has a MAC unit (line 35), FSM with 18 states (lines 87-96), weight BRAMs (lines 136-141), activation buffers (lines 161-163), ReLU (line 178). Fixed-point Q4.12 weights / Q8.8 activations, 16-bit — a private format that does NOT match TFLite. |
| [`rtl/top_basys3.v`](rtl/top_basys3.v:1) | Basys3 top-level: UART RX/TX + 1024-byte pixel buffer, starts the accelerator after receiving 1024 bytes. |
| [`rtl/top_loopback_basys3.v`](rtl/top_loopback_basys3.v:1) | UART loopback test top-level. |
| [`rtl/uart/uart_rx.v`](rtl/uart/uart_rx.v:1) | UART receiver (baud is a parameter). |
| [`rtl/uart/uart_tx.v`](rtl/uart/uart_tx.v:1) | UART transmitter (baud is a parameter). |
| [`syn/basys3.xdc`](syn/basys3.xdc:1) | Constraints: 100 MHz clock, USB-RS232 on B18/A18, PMOD JA1/JA2 for ESP32 UART, LEDs. Artix-7 XC7A35T-1CPG236C. |

### 2.2 ESP32 Firmware ([`firmware/`](firmware/))

PlatformIO project. Backend-agnostic facade with two existing backends:

| File | Role |
|---|---|
| [`firmware/include/config.h`](firmware/include/config.h:1) | Config: Wi-Fi creds, `MODEL_MAX_BYTES=512KB`, `TENSOR_ARENA_SIZE=96KB`, `FPGA_UART_NUM=UART_NUM_2`, `FPGA_UART_TX_PIN=25`, `FPGA_UART_RX_PIN=26`, `FPGA_UART_BAUD=115200`, `FPGA_INPUT_MAX_BYTES=1024`, `BOARD_HAS_PSRAM=0` (implied). |
| [`firmware/include/inference_engine.h`](firmware/include/inference_engine.h:27) | Defines `InferenceBackendId {BACKEND_NONE, BACKEND_FPGA, BACKEND_TFLITE}` and `InferenceResult` struct. |
| [`firmware/src/inference_engine.cpp`](firmware/src/inference_engine.cpp:1) | Facade. FPGA backend (lines 231-320): streams uint8 to FPGA, reads 1-byte class. TFLite backend (lines 46-224, `#ifdef ESP32_ENABLE_TFLITE`): op resolver with Conv2D, DepthwiseConv2D, MaxPool2D, AveragePool2D, Reshape, Softmax, Relu, Relu6, Add, Mul, Pad, Quantize, Dequantize, Logistic (lines 106-120). |
| [`firmware/src/fpga_accel.cpp`](firmware/src/fpga_accel.cpp:1) | UART2 driver: `uart_driver_install`, `uart_write_bytes`, `uart_read_bytes`. |
| [`firmware/src/model_descriptor.cpp`](firmware/src/model_descriptor.cpp:1) | Parses JSON descriptor (name, input_size, input_scale, input_zero_point, num_classes, labels). Quantize: `q = lroundf(x / desc->input_scale + (float)desc->input_zero_point)` clamped [0,255]. |
| [`firmware/src/http_server.cpp`](firmware/src/http_server.cpp:1) | AsyncWebServer: POST /upload (multipart .tflite OR JSON descriptor), POST /infer (float32 binary body), GET /status, DELETE /model, GET / (HTML dashboard). |
| [`firmware/src/main.cpp`](firmware/src/main.cpp:1) | Wi-Fi connect + setup/loop. |

### 2.3 Host Tooling

| File | Role |
|---|---|
| [`host (1).py`](host (1).py:1) | CLI: `train` (PyTorch), `export` (PyTorch→ONNX→TFLite via onnx2tf, optional dynamic-range quantization `-odrqt`), `upload`, `infer`, `status`, `fpga-descriptor`. |
| [`host/thermal_detect.py`](host/thermal_detect.py:1) | Live thermal camera → FPGA inference. |
| [`host/webcam_detect.py`](host/webcam_detect.py:1) | Webcam → FPGA digit inference. |
| [`training/thermal/`](training/thermal/) | Thermal MLP training + quantization to Q4.12 hex. |

---

## 3. Locked Architecture Decisions

These were decided through Q&A with the user and are **locked**:

| Decision | Choice | Rationale |
|---|---|---|
| **Op scope** | MLP + Conv2D CNNs: Conv2D, DepthwiseConv2D, MaxPool, AvgPool, FullyConnected, ReLU, ReLU6, Softmax, Reshape | Covers exported MNIST CNN and small mobile CNNs |
| **Weight loading** | Dedicated ESP32→FPGA **SPI** link (10–40 MHz) writing into BRAM; UART for activations/control | 2.5 MB loads in ~0.5 s vs ~217 s at 115200 baud |
| **ESP32 variant** | Plain ESP32-WROOM, no PSRAM, 520 KB SRAM, 4 MB flash | User's current hardware |
| **Quantization** | Full **int8** TFLite quantization (int8 weights, int8 activations, int8 I/O) | Matches TFLite int8 op semantics; FPGA MAC = int8×int8→int32 accumulate + requantize |

**Note:** The user does NOT have a WROVER. A WROVER upgrade path was documented as a future option ([`plans/wrover_psram_upgrade.md`](plans/wrover_psram_upgrade.md:1)) but is NOT the current target.

---

## 4. Target Architecture

### 4.1 System diagram

```mermaid
flowchart LR
    subgraph Host["Host PC / Phone"]
        U["Upload .tflite over Wi-Fi"]
    end
    subgraph ESP["ESP32-WROOM - graph interpreter"]
        FS["LittleFS - model.tflite in flash 4MB"]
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

### 4.2 Per-inference data flow

```mermaid
sequenceDiagram
    participant H as Host
    participant E as ESP32 interpreter
    participant F as FPGA NPU
    H->>E: POST /infer with float32 input
    E->>E: quantize input to int8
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

### 4.3 FPGA compute units

- **GEMM engine** — generalized from the existing MAC unit. int8 × int8 → int32 accumulate, then requantize to int8 using per-output-channel scale/zero-point. Serves FullyConnected and Conv2D (via im2col).
- **Conv2D / DepthwiseConv2D** — Conv2D = im2col + GEMM (reuse the GEMM engine). DepthwiseConv2D = per-channel MAC (one input channel → one output channel, no cross-channel sum).
- **Pooling** — streaming MaxPool/AvgPool over K×K window with stride; no weights.
- **Activation / requantize** — ReLU/ReLU6 clamp + int8 requantization (multiply + shift per TFLite int8 requantize spec).
- **Softmax** — on ESP32 (output tensor is tiny).
- **Reshape** — on ESP32 (no compute, reinterpret buffer).

### 4.4 Layer command packet (over UART, before each layer)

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
| weight_bytes | 32 bit | int8 weights to expect over SPI |
| in_act_bytes | 32 bit | int8 input activations over UART |
| out_act_bytes | 32 bit | int8 output activations FPGA returns |
| out_scale | 32 bit | requantize scale |
| out_zero_point | 32 bit | int8 zero point |

Followed by: SPI weight stream → UART input-activation stream → FPGA returns UART output-activation stream.

### 4.5 Memory architecture

- **Weight BRAM** (dual-port, int8) — holds **one layer's weights at a time**, overwritten each layer via SPI. Sized to the largest single layer that fits Artix-7 XC7A35T BRAM (~100 KB usable).
- **Activation buffers** — input and output activation buffers. On the FPGA these are in BRAM; on the ESP32 these are in SRAM (WROOM) or PSRAM (WROVER).
- **Model storage** — the `.tflite` file stays in **flash** (4 MB on WROOM), memory-mapped. Weights are read per-layer from flash and streamed to the FPGA over SPI. The model is NOT copied to SRAM.

---

## 5. The Critical Open Question: MobileNetV2 on WROOM

The user asked: **"I don't have WROVER — is there any other alternative so that I can run MobileNetV2?"**

### 5.1 My earlier (possibly incorrect) analysis

In [`plans/runnable_models.md`](plans/runnable_models.md:1), I stated that WROOM is limited to **< ~300 KB total int8 weights** and that MobileNetV2 (any variant) is **not runnable on WROOM**. The rationale was "520 KB SRAM, model must fit."

### 5.2 Why this may be wrong

With the **streaming FPGA-offload architecture**, the model lives in **flash (4 MB)**, not SRAM. The ESP32 streams weights per-layer from flash to the FPGA over SPI. The SRAM only needs to hold:

1. **Input activation buffer** (current layer's input)
2. **Output activation buffer** (current layer's output, being received)
3. **Small ring buffer** for flash→SPI streaming (a few KB)
4. **Skip-connection buffer** (for residual `Add` ops — hold the input tensor until the Add)

So the **total model size** is limited by **flash (4 MB)**, not SRAM (520 KB). MobileNetV2 0.35x@96 at ~0.7 MB int8 weights fits in 4 MB flash easily.

The **real constraints** for MobileNetV2 on WROOM are:

1. **Op coverage**: MobileNetV2 uses element-wise `Add` for residual connections — NOT in the locked op scope. This is a hard blocker unless we add `Add` or handle it on the ESP32.
2. **Single-layer weight size**: Each layer's int8 weights must fit in FPGA BRAM (~100 KB). Need to verify the largest layer in MobileNetV2 0.35x@96.
3. **Activation buffer size in SRAM**: The largest intermediate activation tensor (with double-buffering for input+output) must fit in 520 KB SRAM. MobileNetV2's expansion layers (ratio t=6) create large intermediate tensors. This is the key unknown.

### 5.3 What needs to be computed

For **MobileNetV2 0.35x@96** (width multiplier 0.35, input 96×96×3):

- What are the actual channel counts per layer (TFLite rounds these)?
- What is the **largest intermediate activation tensor** (the expansion layers are the concern)?
- Does the largest tensor × 2 (double-buffer) fit in 520 KB SRAM?
- What is the **largest single layer's int8 weight count**? Does it fit in ~100 KB FPGA BRAM?
- How many layers are there, and what is the total UART activation transfer time at 2-4 Mbps?

### 5.4 Alternatives if MobileNetV2 0.35x@96 doesn't fit in WROOM SRAM

1. **MobileNetV2 with reduced expansion ratio** (t=3 instead of t=6) — halves the expansion tensor sizes at some accuracy cost.
2. **MobileNetV2 0.1x or smaller width multiplier** — extremely small, may fit but accuracy drops.
3. **MobileNetV1 0.25x** — pure feedforward (no Add), ~460 KB weights, fits in flash. Need to check activation sizes.
4. **Handle `Add` on the ESP32** — the Add op runs in software on the ESP32: read both operand tensors over UART, add in software, write back. No FPGA change needed. Adds 2 extra UART transfers per residual block (slow but functional).
5. **On-FPGA activation retention** — keep intermediate activations on the FPGA between adjacent layers so they don't cross UART. Reduces SRAM pressure on ESP32 but increases FPGA BRAM usage. Larger RTL effort.

---

## 6. Existing Plan Documents

Three plan documents have been created in [`plans/`](plans/):

### 6.1 [`plans/runtime_fpga_npu.md`](plans/runtime_fpga_npu.md:1) — Base architecture (WROOM)

Full architecture plan. Contains: problem statement, locked decisions, target architecture (mermaid diagrams), FPGA soft-NPU design (GEMM/Conv/Pool/Activation units, memory map, layer command packet format, SPI slave RTL spec), activation bandwidth note (raise UART to 2-4 Mbps), ESP32 firmware changes (SPI master driver, fpga-offload backend as BACKEND_FPGA_OFFLOAD, SRAM budget), host changes (full int8 export, verify command), scope guards, 17-step implementation order, risks.

### 6.2 [`plans/wrover_psram_upgrade.md`](plans/wrover_psram_upgrade.md:1) — WROVER upgrade (future)

Delta plan for ESP32-WROVER 4MB PSRAM. Changes: `BOARD_HAS_PSRAM=1`, `MODEL_MAX_BYTES=4MB`, `ACT_BUFFER_MAX_BYTES=256KB`, full model resident in PSRAM, activation buffers in PSRAM, optional weight cache. Unlocks MobileNetV2-class CNNs. FPGA bitstream and host tooling unchanged. All changes `#ifdef BOARD_HAS_PSRAM` gated. **NOT the current target — user does not have WROVER.**

### 6.3 [`plans/runnable_models.md`](plans/runnable_models.md:1) — Runnable model reference

Lists runnable models for WROOM and WROVER. Contains the op-level compatibility table, the critical finding that MobileNetV2 needs `Add`, and a summary matrix. **Note: the WROOM "300 KB total weights" limit in this document may be incorrect** — see Section 5 above.

---

## 7. Implementation Todo List (23 items)

The full implementation plan is tracked as a 23-item todo list:

**Base (WROOM) — items 1-17:**
1. Design and document the FPGA soft-NPU instruction protocol
2. Write SPI slave RTL: ESP32 master → FPGA slave, auto-increment writes into weight BRAM
3. Refactor mlp_accel.v into a reusable GEMM engine with runtime-loaded int8 weights
4. Add Conv2D / DepthwiseConv2D support via im2col + GEMM reuse
5. Add MaxPool / AvgPool streaming unit
6. Add ReLU/ReLU6 activation + int8 requantization unit
7. Add layer-sequencer FSM + command-packet parser in FPGA
8. Parameterize UART baud up to 2-4 Mbps for activation streaming
9. Update FPGA top-level to wire SPI slave + compute units + UART + sequencer
10. Update syn/basys3.xdc constraints for SPI pins on JA header
11. ESP32: add SPI master driver (fpga_spi) for weight streaming
12. ESP32: add TFLite graph parser / fpga-offload backend that drives the FPGA per-layer
13. ESP32: integrate the offload backend into the inference_engine facade
14. Host: update export to produce full-int8 quantized TFLite with int8 I/O
15. Host: verify upload/infer work with the new offload path
16. End-to-end test: MNIST CNN on ESP32+FPGA, verify accuracy vs TFLite reference
17. Update README, esp.md, and add docs/FPGA_INTEGRATION.md

**WROVER upgrade — items 18-23 (future, not current target):**
18-23. PSRAM model residency, PSRAM activation buffers, weight cache, MobileNetV2 test, docs.

---

## 8. Key Technical Constraints

| Resource | Limit | Impact |
|---|---|---|
| FPGA BRAM (Artix-7 XC7A35T) | ~100 KB usable | One layer's int8 weights at a time |
| FPGA LUTs | ~16,800 (XC7A35T) | GEMM array + conv + pool + requantize + SPI slave must fit |
| ESP32 SRAM (WROOM) | 520 KB | Activation buffers (input + output double-buffer) + ring buffers |
| ESP32 flash (WROOM) | 4 MB | Model storage (memory-mapped, streamed per layer) |
| UART bandwidth | 115200 baud (current) → 2-4 Mbps (planned) | Activation streaming latency |
| SPI bandwidth | 10-40 MHz (planned) | Weight loading (~0.5s for 2.5 MB at 40 MHz) |
| int8 requantize | Must match TFLite exactly | multiply + round + shift per TFLite spec |

---

## 9. Questions for the Reviewer

The following questions need answers before implementation begins. Please answer each one with specific numbers and reasoning.

### [Q1] MobileNetV2 0.35x@96 on WROOM — activation buffer sizing

For **MobileNetV2 0.35x@96** (width multiplier 0.35, input 96×96×3, int8 quantized):

a) What are the actual per-layer tensor shapes (H×W×C) after TFLite's channel rounding? List every layer's output shape.

b) What is the **single largest intermediate activation tensor** in bytes? (The expansion layers with t=6 are the concern.)

c) With **double-buffering** (input + output activation buffers both in SRAM), what is the peak SRAM usage? Does it fit in 520 KB?

d) If it does NOT fit, what is the smallest MobileNetV2 variant (width multiplier + input resolution + expansion ratio) that WOULD fit in 520 KB SRAM with double-buffering?

### [Q2] MobileNetV2 0.35x@96 — single-layer weight sizing

a) What is the **largest single layer's int8 weight count** in MobileNetV2 0.35x@96? (Must fit in ~100 KB FPGA BRAM.)

b) If any layer exceeds 100 KB, which layer is it and by how much?

### [Q3] The `Add` op — should it be in FPGA or ESP32?

MobileNetV2 uses element-wise `Add` for residual connections. Three options:

a) **Add `Add` to the FPGA scope** — element-wise int8 add + requantize, no weights, no MAC. How much FPGA logic (LUTs/BRAM) would this cost? Is it trivial?

b) **Handle `Add` on the ESP32** — read both operand tensors over UART, add in software, write back. For MobileNetV2 0.35x@96, how many `Add` ops are there, and what is the total extra UART transfer time at 2 Mbps and 4 Mbps?

c) Which option do you recommend for the WROOM target, and why?

### [Q4] MobileNetV1 0.25x on WROOM — the no-Add alternative

**MobileNetV1 0.25x** is pure feedforward (no residual Add). It fits the locked op scope perfectly.

a) What is its total int8 weight size? (I estimated ~460 KB — confirm.)

b) What is the largest intermediate activation tensor? Does it fit in 520 KB SRAM with double-buffering?

c) What is the largest single layer's int8 weight count? Does it fit in ~100 KB FPGA BRAM?

d) Is MobileNetV1 0.25x a better WROOM target than MobileNetV2 0.35x@96? Compare accuracy, size, and feasibility.

### [Q5] Corrected WROOM model size limit

My earlier document stated WROOM is limited to "< ~300 KB total int8 weights." But with the streaming architecture, the model lives in flash (4 MB), not SRAM.

a) Is the 300 KB limit wrong? What is the actual total-model-size limit for WROOM with the streaming FPGA-offload path?

b) Is the only real SRAM constraint the **peak activation buffer size** (largest tensor × 2 for double-buffering)?

c) Are there any other SRAM costs I'm missing (TFLite flatbuffer parse state, stack, heap, Wi-Fi stack, HTTP server, etc.)?

### [Q6] UART activation bandwidth for MobileNetV2

For MobileNetV2 0.35x@96:

a) How many layers are there?

b) What is the total activation bytes transferred (sum of all input + output activations across all layers)?

c) At 2 Mbps and 4 Mbps UART, what is the estimated inference time from activation streaming alone (excluding compute and weight loading)?

d) Is this acceptable for an edge device, or is on-FPGA activation retention necessary?

### [Q7] On-FPGA activation retention feasibility

The plan mentions keeping intermediate activations on the FPGA between adjacent layers to avoid UART round-trips.

a) How much BRAM would this require for MobileNetV2 0.35x@96's intermediate activations?

b) Is this feasible on Artix-7 XC7A35T alongside the weight BRAM and compute logic?

c) Is this worth the extra RTL complexity for the WROOM target, or should it be deferred?

### [Q8] Recommended model for first end-to-end test

Given the constraints above:

a) What model do you recommend for the **first end-to-end test** on WROOM+FPGA? (The plan suggests MNIST CNN.)

b) What model do you recommend as the **best achievable CNN** on WROOM+FPGA (best accuracy within all constraints)?

c) Should we add the `Add` op to the FPGA scope before starting implementation, or defer it and target MobileNetV1 first?

### [Q9] Implementation risk assessment

a) Will the GEMM engine + Conv2D im2col + Pool + ReLU + requantize + SPI slave + sequencer fit in Artix-7 XC7A35T (~16,800 LUTs, 50 BRAM blocks = 600 KB total BRAM but ~100 KB usable after weight storage)?

b) What is the biggest implementation risk, and how would you mitigate it?

c) Is there a simpler architecture that achieves the same goal with less RTL risk?

---

## 10. Summary of What We Need From You

1. **Correct the WROOM model size limit** — is it 300 KB (SRAM) or 4 MB (flash)?
2. **Compute MobileNetV2 0.35x@96 activation buffer sizes** — does it fit in 520 KB SRAM?
3. **Decide on the `Add` op** — FPGA, ESP32, or skip MobileNetV2?
4. **Recommend the best WROOM target model** — MobileNetV2 0.35x@96, MobileNetV1 0.25x, or something else?
5. **Assess FPGA capacity risk** — will all the compute units fit in XC7A35T?

Your answers will determine whether we add the `Add` op to the scope, which model to target first, and whether the implementation plan needs revision before coding begins.
