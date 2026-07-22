# NeuralEdge — Runnable Model Reference

This document lists which models can run on the NeuralEdge FPGA soft-NPU, given the locked architecture decisions. Three constraints determine compatibility:

1. **Op coverage** — the FPGA accelerates: Conv2D (via ESP32-side im2col + GEMM), DepthwiseConv2D, MaxPool, AvgPool, FullyConnected, ReLU, ReLU6. Softmax, Reshape, and Add (residual) run on the ESP32. Any model using an op outside this set is rejected (or falls back to local TFLite-Micro if compiled in).
2. **Single-layer weight size** — the FPGA loads one layer's int8 weights at a time into ~100 KB BRAM (out of 225 KB total raw BRAM on XC7A35T). Layers exceeding this are **tiled** into sub-layer calls by the ESP32 (not rejected).
3. **Peak activation buffer size** — the ESP32 SRAM (520 KB on WROOM) must hold the largest intermediate activation tensor × 2 (double-buffer) plus Wi-Fi/HTTP/heap (~150 KB). The model itself lives in **flash (4 MB)**, not SRAM — there is **no total-weight SRAM limit**. WROVER (4 MB PSRAM) raises the activation buffer limit to 256 KB.

---

## Constraint 1: Op-level compatibility

| Op | FPGA offload? | Notes |
|---|---|---|
| Conv2D | ✓ | v1: ESP32-side im2col + GEMM (no FPGA conv block); v2: FPGA im2col (later) |
| DepthwiseConv2D | ✓ | per-channel MAC |
| MaxPool2D | ✓ | streaming window |
| AvgPool2D | ✓ | streaming window |
| FullyConnected | ✓ | GEMM (1×1 conv) |
| ReLU / ReLU6 | ✓ | clamp + requantize |
| Softmax | ESP32 | output is tiny |
| Reshape | ESP32 | no compute, reinterpret buffer |
| **Add (residual)** | **ESP32 (software)** | skip-connection buffer already in SRAM; add elementwise as FPGA output streams in. No extra UART round trip, no FPGA logic. ~15 KB total across all adds in MobileNetV2 0.35x@96. |
| Mul | ✗ | element-wise multiply |
| Concat | ✗ | tensor concatenation |
| Pad | ✗ | padding |
| Resize/NearestNeighbor | ✗ | upsampling |
| TransposeConv | ✗ | deconvolution |
| Logistic/Sigmoid | ✗ | (TFLite-Micro resolver has it but FPGA doesn't) |
| Mean | ✗ | global average pooling (reducible to AvgPool) |

### Decision: `Add` handled on ESP32, NOT in FPGA

MobileNetV2's inverted residual blocks use element-wise `Add` for skip connections. After computing the actual numbers:

- The skip-connection tensor is **already buffered in SRAM** regardless (inherent to residual connections, not an FPGA-offload artifact).
- Doing the add in ESP32 software costs **no extra UART round trip** — the ESP32 adds elementwise into the buffer as the FPGA's streamed output for the project layer arrives.
- Total data across all 10 adds in MobileNetV2 0.35x@96 is ~15 KB — sub-millisecond on a 240 MHz core.
- Adding `Add` to FPGA scope buys nothing and adds RTL surface area. **Decision: keep `Add` out of FPGA scope, handle in ESP32 software.**

---

## Runnable models on ESP32-WROOM (no PSRAM, 520 KB SRAM, 4 MB flash)

**Corrected:** The model lives in flash (4 MB), not SRAM. There is **no total-weight SRAM limit**. The real SRAM constraint is peak activation buffer size (largest tensor × 2) + Wi-Fi/HTTP/heap (~150 KB). Single layers exceeding ~100 KB BRAM are tiled, not rejected.

| Model | Weights | Largest act tensor | Peak SRAM | Ops used | Runnable? | Notes |
|---|---|---|---|---|---|---|
| MNIST MLP (784→64→32→10) | ~50 KB | 784 B | ~10 KB | FC, ReLU, Softmax | ✓ | current use case |
| Thermal MLP (1024→64→32→2) | ~70 KB | 1024 B | ~10 KB | FC, ReLU | ✓ | current use case |
| MNIST CNN (Conv16→Conv32→FC) | ~50 KB | 6.3 KB | ~25 KB | Conv2D, ReLU, MaxPool, FC, Softmax | ✓ | exported by `host.py`; first end-to-end test |
| Small custom CNN (16–32 ch) | ~100–300 KB | varies | varies | Conv2D, DepthwiseConv2D, Pool, FC | ✓ | transfer-learn on small datasets |
| Keyword-spotting CNN (1D conv) | ~50–200 KB | small | ~20 KB | Conv2D, FC, ReLU, Softmax | ✓ | audio/sensor classification |
| Tiny image classifier (32×32) | ~100–250 KB | small | ~30 KB | Conv2D, Pool, FC | ✓ | CIFAR-10 class |
| **MobileNetV1 0.25x@96 (few-class)** | **~203 KB** | **36 KB** | **~222 KB** | Conv2D, DepthwiseConv2D, ReLU, AvgPool, FC | **✓** | **best WROOM CNN target — zero op-scope gaps, no weight tiling, comfortable margin** |
| MobileNetV1 0.25x@96 (ImageNet-1000) | ~454 KB | 36 KB | ~222 KB | same | ✓ | larger head, still fits in flash |
| **MobileNetV2 0.35x@96** | **~0.7 MB** | **108 KB** | **~376 KB** | Conv2D, DepthwiseConv2D, ReLU6, Add (ESP32) | **✓** | **achievable with 2 deltas: ESP32-side Add + weight-tiling for one 140 KB layer. Tight SRAM but fits (~144 KB headroom).** |
| MobileNetV1 0.5x@96 | ~1.3 MB | ~72 KB | ~294 KB | same as V1 | ✓ | fits in flash, larger act buffers |
| MobileNetV2 0.5x@96 | ~1.0 MB | ~108 KB+ | ~376 KB+ | + Add (ESP32) | ✓ | tight, needs tiling |
| MobileNetV2 1.0x@224 | ~2.5 MB | large | > 520 KB | + Add (ESP32) | ✗ (SRAM) | activation buffers exceed 520 KB |

### Recommended WROOM targets
- **MNIST CNN** — first end-to-end test (bring-up target, exercises the GEMM engine with runtime weights).
- **MobileNetV1 0.25x@96 (few-class)** — **best WROOM CNN target.** Zero op-scope gaps, no weight tiling needed, 3x smaller peak activation buffer than V2, ~288 KB SRAM headroom. Proven embedded architecture (visual wake words reference model).
- **MobileNetV2 0.35x@96** — stretch goal. Achievable with ESP32-side Add + weight-tiling for one layer, but strictly more moving parts. Target after the pipeline is proven.
- **Sensor / audio classifier** — 1D or small 2D CNN for edge sensor data.

---

## Runnable models on ESP32-WROVER (4 MB PSRAM)

Total int8 weights must be < ~4 MB (PSRAM). Single layer < ~100 KB (tiled if larger). Activation buffers up to 256 KB each (PSRAM).

| Model | Weights | Ops used | Runnable? | Notes |
|---|---|---|---|---|
| All WROOM models above | as above | as above | ✓ | faster (weights in PSRAM, larger act buffers) |
| MobileNetV1 0.25x | ~203–454 KB | Conv2D, DepthwiseConv2D, ReLU, AvgPool, FC | ✓ | pure feedforward, no Add needed |
| MobileNetV1 0.5x | ~1.3 MB | same | ✓ | good accuracy/size tradeoff |
| MobileNetV1 0.75x | ~2.6 MB | same | ✓ | near limit, slower |
| MobileNetV1 1.0x | ~4.2 MB | same | ✗ (size) | exceeds 4 MB PSRAM |
| MobileNetV2 0.35x@96 | ~0.7 MB | Conv2D, DepthwiseConv2D, ReLU6, Add (ESP32) | ✓ | best edge fit; Add on ESP32, weight-tiling for one layer |
| MobileNetV2 0.35x@160 | ~0.8 MB | + Add (ESP32) | ✓ | |
| MobileNetV2 0.5x@96 | ~1.0 MB | + Add (ESP32) | ✓ | |
| MobileNetV2 1.0x@224 | ~2.5 MB | + Add (ESP32) | ✓ | slow (many layers, activation streaming) |
| SqueezeNet | ~1.2 MB | Conv2D, **Concat**, MaxPool, ReLU | ✗ (Concat) | needs Concat op |
| ResNet-18 | ~11 MB | Conv2D, Add (ESP32), ReLU | ✗ (size) | too large for 4 MB PSRAM |
| EfficientNet-Lite0 | ~3.3 MB | Conv2D, Add, **Mul**, ReLU, Swish | ✗ (Mul, Swish) | |
| SSD MobileNet (detection) | ~3 MB | + many detection ops | ✗ | detection head uses unsupported ops |
| U-Net / segmentation | varies | + TransposeConv, Concat | ✗ | unsupported deconv/concat |

### Recommended WROVER targets
- **MobileNetV1 0.5x** — best model that fits the locked op scope (no Add needed). Good accuracy on ImageNet, transfer-learns well.
- **MobileNetV2 0.35x@96** — best edge model. Add handled on ESP32 (free), weight-tiling for one layer. Small, fast, modern architecture.

---

## Decision: `Add` handled on ESP32, NOT added to FPGA

After computing the actual numbers, `Add` is handled in ESP32 software — it is **free** (the skip-connection buffer already exists in SRAM, no extra UART round trip, ~15 KB total data across all adds). Adding it to FPGA scope buys nothing and adds RTL surface area. **MobileNetV2 is unlocked on both WROOM and WROVER without any FPGA change.**

---

## Summary matrix

```
                        WROOM (520KB SRAM, 4MB flash)    WROVER (4MB PSRAM)
                        ──────────────────────────────    ──────────────────
MNIST MLP               ✓                                ✓
Thermal MLP             ✓                                ✓
MNIST CNN               ✓  ← first test                  ✓
Small custom CNN        ✓                                ✓
MobileNetV1 0.25x@96    ✓  ← best WROOM CNN              ✓
MobileNetV1 0.5x@96     ✓                                ✓  ← best no-Add option
MobileNetV2 0.35x@96    ✓  (Add on ESP32 + 1 tiled layer) ✓  ← best edge fit
MobileNetV2 0.5x@96     ✓  (tight SRAM)                  ✓
MobileNetV2 1.0x@224    ✗ (SRAM)                         ✓  (slow)
SqueezeNet              ✗ (Concat)                       ✗ (Concat)
ResNet-18               ✗ (SRAM)                         ✗ (size)
Object detection        ✗                                ✗ (detection ops)
Segmentation            ✗                                ✗ (TransposeConv/Concat)
```

### Key corrections from architecture review
- **WROOM is NOT limited to 300 KB total weights** — the model lives in flash (4 MB), streamed per layer. No total-weight SRAM limit.
- **MobileNetV2 0.35x@96 IS runnable on WROOM** — 216 KB double-buffer fits in 520 KB SRAM (~144 KB headroom). Needs ESP32-side Add (free) + weight-tiling for one 140 KB layer.
- **MobileNetV1 0.25x@96 is the better WROOM target** — zero op-scope gaps, no tiling, 3x smaller peak activation, ~288 KB headroom.
- **`Add` stays out of FPGA scope** — handled in ESP32 software (free, no extra UART round trip).
- **XC7A35T has 225 KB raw BRAM** (not 600 KB) — ~100 KB for weights after activation buffers/FIFOs.
- **v1 uses ESP32-side im2col** — deletes the CONV block from FPGA, big RTL risk reduction.
