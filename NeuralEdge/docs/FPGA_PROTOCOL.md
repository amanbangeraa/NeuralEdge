# NeuralEdge — FPGA Soft-NPU Instruction Protocol

**Status:** v1 (implementation spec)
**Target:** Basys3 Artix-7 XC7A35T + ESP32-WROOM
**Scope:** Defines the byte-level protocol between the ESP32 (graph interpreter / host) and the FPGA (fixed compute engine) for running arbitrary int8 TFLite models layer-by-layer.

---

## 1. Design Principles

1. **FPGA is a fixed, reusable compute engine.** No per-model synthesis. Weights arrive at runtime.
2. **Two physical channels:**
   - **UART** (JA1/JA2, 2 Mbps) — command packets + activation stream (bidirectional).
   - **SPI** (new pins on JA header, 10–40 MHz) — weight stream (ESP32 master → FPGA slave, one-way).
3. **Per-layer execution model.** ESP32 drives the FPGA one layer (or one tile) at a time. Activations ping-pong over UART every layer (on-FPGA retention is infeasible on XC7A35T — peak activation tensors are 36–108 KB, exceeding available BRAM after weights).
4. **ESP32-side im2col (v1).** Conv2D is unrolled into a flat GEMM by the ESP32. The FPGA has **no conv/address-generation block** — it only does flat int8 GEMM, depthwise conv, pooling, and requantization. This is the single biggest RTL risk reduction.
5. **Add (residual) on ESP32.** Skip-connection addition is done in ESP32 software as the FPGA output streams in. No FPGA Add op.
6. **Weight-tiling, not rejection.** Layers whose weight tensor exceeds the FPGA BRAM budget (~100 KB) are split into multiple sub-calls by the ESP32. The protocol supports cached weights across input tiles to avoid re-streaming.

---

## 2. Physical Pin Map

### 2.1 UART (existing, reparameterized to 2 Mbps)

| Signal | Basys3 Pin | ESP32 GPIO | Direction |
|--------|-----------|------------|-----------|
| FPGA RX (ESP32 TX) | JA1 (J1) | GPIO25 (UART2 TX) | ESP32 → FPGA |
| FPGA TX (ESP32 RX) | JA2 (L2) | GPIO26 (UART2 RX) | FPGA → ESP32 |

8N1, little-endian byte stream, 2,000,000 baud (configurable via `BAUD` parameter).

### 2.2 SPI (new — weight stream)

| Signal | Basys3 Pin | ESP32 GPIO | Direction |
|--------|-----------|------------|-----------|
| SCK  | JA3 (J2)  | GPIO14 (HSPI/VSPI CLK) | ESP32 → FPGA |
| MOSI | JA4 (G2)  | GPIO13 (HSPI/VSPI MOSI)| ESP32 → FPGA |
| MISO | JA7 (H1)  | GPIO12 (HSPI/VSPI MISO)| FPGA → ESP32 (unused v1, drive 0) |
| CS_n | JA8 (K2)  | GPIO15 (HSPI/VSPI CS)  | ESP32 → FPGA |

SPI Mode 0 (CPOL=0, CPHA=0), MSB-first, CS active-low. MISO is wired for future bidirectional use; in v1 the FPGA drives it to 0.

---

## 3. Op Codes

| Op    | Value | Name             | Description |
|-------|-------|------------------|-------------|
| GEMM  | 0x01  | Matrix multiply  | `out[i][j] = Σ_k w[i][k] * in[k][j] + bias[i]`, then requantize + clamp. Handles FC and im2col-Conv2D. |
| DWCONV| 0x02  | Depthwise Conv2D | Per-channel 2D conv. FPGA does 2D addressing using `in_h/in_w/kernel/stride/pad`. |
| MAXPOOL| 0x03 | Max pooling 2D   | Per-channel max over kernel window. |
| AVGPOOL| 0x04 | Avg pooling 2D   | Per-channel avg over kernel window (rounded). |
| LDW   | 0x05  | Load weights     | Stream weights (+biases) over SPI into weight BRAM. No compute. |
| PING  | 0x07  | Handshake        | FPGA echoes the command back; used for link test. |
| RESET | 0x08  | Soft reset      | FPGA clears all BRAMs and state. |
| ARGMAX| 0x09  | Argmax          | Find max index across M output channels; returns 1 byte (class). Final layer. |
| RELU  | 0x0A  | Standalone ReLU | In-place clamp to [zp, 127]. Rarely needed (clamp is built into GEMM/DWCONV). |
| RELU6 | 0x0B  | Standalone ReLU6 | In-place clamp to [zp, 6+output_zp]. Rarely needed. |

> **Note:** ReLU/ReLU6 are normally applied as a post-GEMM clamp via `act_min`/`act_max` in the command packet. The standalone ops exist only for layers that are pure activations.

### 3.1 Status / ACK bytes (FPGA → ESP32)

| Byte | Name     | Meaning |
|------|----------|---------|
| 0x06 | ACK_OK   | Phase accepted / ready for next phase. |
| 0x15 | NACK_ERR | Bad magic, bad checksum, or buffer overflow. FPGA goes to IDLE. |
| 0x0D | DONE     | Compute finished, output fully streamed. |

---

## 4. Command Packet (64 bytes, over UART)

Sent by ESP32 → FPGA at the start of every layer/tile. Little-endian. All multi-byte fields are uint32 LE unless noted.

```
Offset  Size  Field               Notes
------  ----  ------------------  -----------------------------------------------
0       1     magic               0xA5 (frame sync)
1       1     version             0x01
2       1     op                  See §3
3       1     flags               See §4.1
4       4     M                   out_channels (GEMM/DWCONV/ARGMAX) or out_classes
8       4     N                   spatial positions (out_h*out_w) or batch
12      4     K                   inner dim: kh*kw*in_ch (GEMM) or kh*kw (DWCONV)
16      4     in_h                input feature-map height (DWCONV/POOL)
20      4     in_w                input feature-map width  (DWCONV/POOL)
24      4     kernel_h            kernel height (DWCONV/POOL)
28      4     kernel_w            kernel width  (DWCONV/POOL)
32      4     stride_h            vertical stride (DWCONV/POOL)
36      4     stride_w            horizontal stride (DWCONV/POOL)
40      4     weight_bytes        total SPI bytes: weights (+ biases if HAS_BIAS)
44      4     in_act_bytes        UART input activation bytes (0 = use on-chip buf)
48      4     out_act_bytes       UART output activation bytes to stream back
52      1     input_zero_point    int8, TFLite input zp (used for padding too)
53      1     output_zero_point   int8, TFLite output zp
54      4     requant_multiplier  int32 LE, Q2.30 (TFLite effective multiplier)
58      1     requant_shift       int8, right-shift amount (TFLite shift)
59      1     act_min             clamp min (post-requant), 0 = -128
60      1     act_max             clamp max (post-requant), 0 = 127
61      1     pad_h               symmetric vertical padding (DWCONV/POOL)
62      1     pad_w               symmetric horizontal padding (DWCONV/POOL)
63      1     checksum            XOR of bytes 0..62
```

### 4.1 Flags byte (offset 3)

| Bit | Mask | Name              | Meaning |
|-----|------|-------------------|---------|
| 0   | 0x01 | USE_CACHED_WEIGHTS| Skip SPI weight stream; reuse weights already in BRAM (N-tiling). |
| 1   | 0x02 | STREAM_INPUT      | Expect `in_act_bytes` over UART. (Always set in v1.) |
| 2   | 0x04 | STREAM_OUTPUT     | Stream `out_act_bytes` back over UART. (Always set in v1.) |
| 3   | 0x08 | LAST_TILE         | Last tile of a tiled layer (FPGA ignores; for ESP32 bookkeeping). |
| 4   | 0x10 | HAS_BIAS          | Last `M*4` bytes of SPI stream are int32 LE biases. |
| 5   | 0x20 | RESERVED          | 0 |
| 6   | 0x40 | RESERVED          | 0 |
| 7   | 0x80 | RESERVED          | 0 |

### 4.2 Weight stream layout (SPI, `weight_bytes` total)

When `HAS_BIAS` is set:
```
[0 .. M*K-1]              int8 weights, row-major (w[out_ch][k])
[M*K .. M*K + M*4 - 1]    int32 LE biases, one per output channel
```
When `HAS_BIAS` is clear: all `weight_bytes` are int8 weights.

The FPGA splits the stream using `M` and `K` from the command packet. Weights go to weight BRAM; biases go to a bias register file (M entries × 32 bits).

---

## 5. Execution Phases

Every GEMM/DWCONV/POOL layer executes in 5 phases. LDW uses only phases 1–2. PING/RESET/ARGMAX use only phase 1.

### Phase 1 — Command (UART, ESP32 → FPGA)
1. ESP32 sends 64-byte command packet.
2. FPGA validates `magic == 0xA5` and `checksum`.
3. FPGA sends **ACK_OK (0x06)** or **NACK_ERR (0x15)**.
4. On NACK, FPGA returns to IDLE; ESP32 must retransmit or reset.

### Phase 2 — Weights (SPI, ESP32 → FPGA) — skipped if USE_CACHED_WEIGHTS
1. ESP32 asserts CS low and clocks `weight_bytes` bytes on MOSI.
2. FPGA writes bytes to weight BRAM at auto-increment address (reset to 0 at phase 1).
3. ESP32 may split into multiple SPI transactions (ESP32 HW-SPI max transfer ~4 KB); the FPGA address counter persists across CS cycles until `weight_bytes` is reached.
4. When the byte counter reaches `weight_bytes`, FPGA sends **ACK_OK (0x06)** over UART.

### Phase 3 — Input activations (UART, ESP32 → FPGA)
1. ESP32 sends `in_act_bytes` bytes (int8 activations, row-major).
2. FPGA writes to input activation BRAM.
3. When the byte counter reaches `in_act_bytes`, FPGA sends **ACK_OK (0x06)** and begins compute.

### Phase 4 — Compute (no I/O)
1. FPGA runs the op. For GEMM: M×N outputs, K inner MACs each. For DWCONV/POOL: per-channel 2D traversal.
2. Each output element: int8 × int8 → int32 accumulate over K, add int32 bias, requantize (multiply by Q2.30 multiplier, shift right, add output_zero_point), clamp to [act_min, act_max].

### Phase 5 — Output activations (UART, FPGA → ESP32)
1. FPGA streams `out_act_bytes` bytes (int8, row-major) to ESP32.
2. After the last byte, FPGA sends **DONE (0x0D)**.
3. ESP32 stores the output in its SRAM activation buffer (and may element-wise Add a skip connection here).

---

## 6. Weight-Tiling Strategy

The FPGA weight BRAM budget is ~100 KB. Layers exceeding this are tiled by the ESP32 — **never rejected**.

### 6.1 M-tiling (output-channel tiling) — for weight budget

Split the M output channels into tiles of `M_tile` where `M_tile * K ≤ 100 KB`.

```
for m_tile in 0 .. M step M_tile:
    LDW(M=M_tile, K, weight_bytes=M_tile*K + (HAS_BIAS? M_tile*4 : 0))
    GEMM(M=M_tile, N, K, USE_CACHED_WEIGHTS=0, in_act_bytes=K*N, out_act_bytes=M_tile*N)
    # ESP32 stores output rows [m_tile .. m_tile+M_tile) into full output buffer
```

### 6.2 N-tiling (spatial tiling) — for input activation budget

If the im2col input `K * N` exceeds the input BRAM budget (~50 KB), tile N (spatial positions). Weights are loaded **once** and reused across N-tiles via `USE_CACHED_WEIGHTS`.

```
LDW(M, K, weight_bytes=M*K + biases)          # load weights once
for n_tile in 0 .. N step N_tile:             # K*N_tile ≤ 50 KB
    GEMM(M, N=N_tile, K, USE_CACHED_WEIGHTS=1,
         in_act_bytes=K*N_tile, out_act_bytes=M*N_tile)
    # ESP32 stores output cols [n_tile .. n_tile+N_tile)
```

### 6.3 Combined M×N tiling

For the largest layers (e.g. MobileNetV2 0.35x `conv_last_1x1`: M=1280, K=320 → 400 KB weights), use both:
1. Outer loop: M-tiling (2 tiles of 640 → 200 KB each → still > 100 KB, so 4 tiles of 320 → 102 KB... use M_tile=256 → 80 KB ✓).
2. Inner loop: N-tiling with `USE_CACHED_WEIGHTS=1`.

The ESP32 offload backend computes tile sizes from the layer dims and the BRAM budgets (constants in `config.h`).

---

## 7. Requantization Math (int8)

TFLite int8 requantization per output element:

```
acc32   = Σ_k (in[k] - in_zp) * w[k]          // int8 * int8 -> int32, w_zp = 0 for int8 weights
acc32  += bias[i]                              // int32 bias (pre-scaled by TFLite)
// requantize:
scaled  = acc32 * multiplier                   // int32 * int32(Q2.30) -> int64, take high 32 bits
shifted = scaled >> (requant_shift)            // arithmetic right shift (can be negative -> left)
out    = clamp(shifted + out_zp, act_min, act_max)
```

The FPGA implements this with a single int32×int32→int64 multiplier (DSP48) and a barrel shifter. `multiplier` and `requant_shift` are pre-computed by TFLite's `QuantizeMultiplier` and passed verbatim in the command packet — the FPGA does **not** compute them.

### 7.1 Clamp / activation

`act_min`/`act_max` implement ReLU and ReLU6:
- ReLU:  `act_min = output_zero_point`, `act_max = 127`
- ReLU6: `act_min = output_zero_point`, `act_max = 6 * (1/scale) + output_zero_point` (pre-computed by ESP32)
- None:  `act_min = -128`, `act_max = 127`

If `act_min == 0` the FPGA treats it as -128; if `act_max == 0` it treats it as 127 (so a zeroed field = no clamp).

---

## 8. FPGA BRAM Budget (XC7A35T, 225 KB raw = 50 × 36 Kb blocks)

| Region        | Size    | Blocks | Purpose |
|---------------|---------|--------|---------|
| Weight BRAM   | 100 KB  | 25     | int8 weights (+ int32 biases in LUT RAM) for current layer/tile |
| Input act BRAM| 50 KB   | 12     | int8 input activations (im2col matrix or feature map) |
| Output act buf| 50 KB   | 12     | int8 output activations (streamed out, can be smaller) |
| Bias / params | 1 KB    | LUT    | int32 biases (M × 4 B), quant params in registers |
| **Total**     | **201 KB** | 49   | Fits in 225 KB with 24 KB margin |

> The output buffer can be reduced: since outputs are streamed out over UART as they are produced, only a small FIFO (1–4 KB) is needed, not the full M×N. This frees BRAM for larger weight tiles. v1 uses a 4 KB output FIFO; v2 may shrink it.

---

## 9. ESP32 SRAM Budget (WROOM, 520 KB)

| Region                        | MobileNetV1 0.25x@96 | MobileNetV2 0.35x@96 |
|-------------------------------|----------------------|----------------------|
| Activation double-buffer (A/B)| 72 KB (36 KB × 2)    | 216 KB (108 KB × 2)  |
| Skip-connection buffer        | 36 KB                | 108 KB               |
| WiFi + HTTP stack             | ~150 KB              | ~150 KB              |
| TFLM arena (#ifdef'd out)     | 0 (offload build)    | 0 (offload build)    |
| **Total**                     | **258 KB** (262 free) | **474 KB** (46 free) |

The TFLite-Micro tensor arena (96 KB) is `#ifdef`'d out in the offload build — only the flatbuffer parser is needed, not the full TFLM interpreter.

---

## 10. End-to-End Inference Flow (ESP32 side)

```
load model.tflite from flash
parse flatbuffer -> list of layers (op, dims, weights, quant params)
for each layer:
    if op == ADD:
        # ESP32 software: add skip connection into current activation buffer
        add_inplace(act_buf, skip_buf)
        continue
    if op == CONV2D:
        im2col the input -> im2col_buf   # ESP32-side im2col
        op = GEMM
    compute tile sizes from layer dims + BRAM budgets
    for each (M_tile, N_tile):
        if first N_tile of this M_tile:
            send LDW command + SPI weights
        send GEMM command (USE_CACHED_WEIGHTS = !first_N_tile)
        stream input tile over UART
        read output tile over UART -> store into act_buf
    if layer output is a skip-connection source:
        copy act_buf -> skip_buf
argmax over final act_buf -> class index
```

---

## 11. Error Handling

| Condition | FPGA action | ESP32 action |
|-----------|-------------|---------------|
| Bad magic / checksum | NACK_ERR (0x15), return to IDLE | Retry once, then RESET + retry |
| `weight_bytes` > BRAM size | NACK_ERR | Reduce M_tile, retry |
| `in_act_bytes` > input BRAM | NACK_ERR | Reduce N_tile, retry |
| No ACK within timeout | — | RESET (0x08) and restart layer |
| UART overrun | FPGA flushes, NACK_ERR | RESET and restart |

---

## 12. Versioning

- `version = 0x01` (current). The FPGA checks this field; mismatch → NACK_ERR.
- Future versions may add: on-FPGA im2col (Conv2D v2), fused Add, multi-tile accumulation, DMA-style SPI.

---

## 13. File Map (implementation)

| File | Purpose |
|------|---------|
| `docs/FPGA_PROTOCOL.md` | This document |
| `rtl/spi/spi_slave.v` | SPI slave (ESP32 master → FPGA weight BRAM) |
| `rtl/npu/gemm_engine.v` | Reusable int8 GEMM (int8×int8→int32, requantize) |
| `rtl/npu/npu_core.v` | Unified GEMM, DepthwiseConv2D, MaxPool, AvgPool core |
| `rtl/npu/requant.v` | Requantization + clamp unit |
| `rtl/npu/cmd_parser.v` | 64-byte command packet parser + checksum |
| `rtl/npu/sequencer.v` | Top-level FSM: phases 1–5, op dispatch |
| `rtl/top_npu.v` | New top-level (replaces top_basys3.v for NPU mode) |
| `rtl/uart/uart_rx.v` | Existing, reparameterized to 2 Mbps |
| `rtl/uart/uart_tx.v` | Existing, reparameterized to 2 Mbps |
| `syn/basys3_npu.xdc` | Constraints with SPI pins on JA3/4/7/8 |
| `firmware/src/fpga_spi.cpp` | ESP32 SPI master driver for weight streaming |
| `firmware/src/fpga_offload.cpp` | Low-level NPU command/weight/input/output transport |
| `firmware/include/fpga_offload.h` | Low-level offload transport API |
