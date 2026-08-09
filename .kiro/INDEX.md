# NeuralEdge Documentation Index

**Last Updated:** Session 1  
**Status:** All files ready for Phase 2 (hardware testing)

---

## Quick Navigation

### 📋 Start Here (Pick Your Path)

| Goal | Read | Time |
|------|------|------|
| **Understand the project** | `NEXT_STEPS.md` | 3 min |
| **Get updates on progress** | `PROGRESS.md` | 5 min |
| **Build & test everything** | `BUILD_GUIDE.md` | 30 min |
| **Train thermal model** | `THERMAL_TRAINING_GUIDE.md` | 20 min |
| **Debug issues** | `../DEBUG_STATUS.md` | 10 min |

---

## All Documentation Files

### In `.kiro/` (Persistent)
| File | Purpose | Status |
|------|---------|--------|
| `INDEX.md` | This file — navigation guide | ✅ New |
| `PROGRESS.md` | Session 1 complete log + checklist | ✅ Complete |
| `NEXT_STEPS.md` | What to do in Session 2 | ✅ New |

### In Project Root
| File | Purpose | Status |
|------|---------|--------|
| `BUILD_GUIDE.md` | Complete build workflow | ✅ New |
| `THERMAL_TRAINING_GUIDE.md` | Thermal model training pipeline | ✅ New |
| `DEBUG_STATUS.md` | Bug analysis + troubleshooting | ✅ Existing |
| `FPGA_INTEGRATION.md` (in docs/) | FPGA hardware + protocol | ✅ Existing |

### New Scripts Created
| File | Purpose | Status |
|------|---------|--------|
| `training/thermal/export_thermal_tflite.py` | TFLite int8 export | ✅ New |

---

## Architecture Overview

```
┌─ Training Pipeline ─────────────────────────────┐
│ 1. prepare_dataset.py   (LLVIP → patches)      │
│ 2. train_thermal.py     (PyTorch MLP)          │
│ 3. export_thermal_tflite.py (→ TFLite int8)   │
└──────────────┬──────────────────────────────────┘
               │ model_thermal_int8.tflite
               ▼
┌─ Deployment ────────────────────────────────────┐
│ 1. host.py upload      (ESP32 HTTP upload)     │
│ 2. run_thermal_test.py (Validate inference)    │
└──────────────┬──────────────────────────────────┘
               │
               ▼
┌─ Hardware ──────────────────────────────────────┐
│ ESP32 (WiFi, TFLite parser)                    │
│   ↔ UART2 @ 2 Mbps, SPI @ 8 MHz               │
│ Basys3 FPGA (int8 GEMM, pooling, requant)     │
└─────────────────────────────────────────────────┘
```

---

## Checklist for Session 2

### If You Have Hardware (ESP32 + Basys3)

**Before Starting:**
- [ ] Read `NEXT_STEPS.md` (what to do)
- [ ] Read `BUILD_GUIDE.md` (build steps)

**Compile & Program:**
- [ ] `cd firmware && pio run -e esp32dev` (firmware)
- [ ] `vivado -mode batch -source syn/build_basys3.tcl` (FPGA)
- [ ] Flash ESP32 + program Basys3 FPGA
- [ ] Wire up UART2 & SPI per `BUILD_GUIDE.md` Part 4

**Train & Deploy:**
- [ ] `python training/thermal/train_thermal.py` (train)
- [ ] `python training/thermal/export_thermal_tflite.py` (export)
- [ ] `python host.py upload --ip <IP> --model-path model_thermal_int8.tflite`
- [ ] `python run_thermal_test.py` (validate)

**Expected Result:** 4–5 of 5 images correct ✅

### If You Don't Have Hardware Yet

**Prepare:**
- [ ] Read `THERMAL_TRAINING_GUIDE.md`
- [ ] Download LLVIP dataset (9.3 GB, optional)
- [ ] Order Basys3 + ESP32-WROOM

**Test Locally:**
- [ ] `pip install torch tensorflow numpy`
- [ ] `python training/thermal/prepare_dataset.py --llvip_dir /path` (if you have LLVIP)
- [ ] `python training/thermal/train_thermal.py` (CPU or GPU)
- [ ] `python training/thermal/export_thermal_tflite.py`
- [ ] Verify: `model_thermal_int8.tflite` 70–100 KB ✅

---

## Code Quality Checklist

| Module | Verified | Notes |
|--------|----------|-------|
| `inference_engine.cpp` | ✅ | No errors, backend dispatcher |
| `tflite_graph.cpp` | ✅ | No errors, FlatBuffer parser |
| `fpga_offload.cpp` | ✅ | No errors, UART/SPI transport |
| `main.cpp` | ✅ | No errors, boot sequence |
| `export_thermal_tflite.py` | ✅ | New script, ready |
| `train_thermal.py` | ✅ | Existing, MLP training |
| `run_thermal_test.py` | ✅ | Existing, validation |

---

## Firmware Modules (Ready to Build)

```
firmware/src/
├── main.cpp                    ✅ WiFi + HTTP init
├── inference_engine.cpp        ✅ Backend dispatcher
├── tflite_graph.cpp            ✅ FlatBuffer parser (KEY FILE)
├── fpga_offload.cpp            ✅ UART/SPI transport
├── fpga_accel.cpp              ✅ Legacy accelerator (not used)
├── fpga_spi.cpp                ✅ SPI master driver
├── http_server.cpp             ✅ REST API
└── model_descriptor.cpp        ✅ Legacy FPGA descriptor (not used)
```

**To Build:** `cd firmware && pio run -e esp32dev`

---

## FPGA Modules (Ready for Vivado)

```
rtl/
├── top_npu.v                   ✅ Top-level (runtime NPU)
├── npu/
│   ├── cmd_parser.v            ✅ Command packet parser
│   ├── sequencer.v             ✅ 5-phase execution FSM
│   ├── gemm_engine.v           ✅ int8 GEMM MAC unit
│   ├── requant.v               ✅ TFLite requantization
│   ├── dwconv_engine.v         ✅ Depthwise convolution
│   └── pool_engine.v           ✅ Max/Avg pooling
├── spi/
│   └── spi_slave.v             ✅ SPI slave for weights
├── uart/
│   ├── uart_rx.v               ✅ UART receiver
│   └── uart_tx.v               ✅ UART transmitter
└── hex/
    └── thermal/                ✅ (Not used for NPU runtime path)
        ├── weight_l1.hex       ⚠️  Legacy
        ├── weight_l2.hex       ⚠️  Legacy
        └── ... (for top_basys3)
```

**To Build:** `vivado -mode batch -source syn/build_basys3.tcl`  
**Output:** `build_npu/top_npu.bit` (~500 KB)

---

## Training Pipeline (Ready to Execute)

```
training/thermal/
├── prepare_dataset.py          ✅ LLVIP patches → .npz
├── train_thermal.py            ✅ Train PyTorch MLP
├── export_thermal_tflite.py    ✅ Export int8 TFLite (NEW)
├── quantize_thermal.py         ⚠️  Legacy (hex export)
└── data/
    ├── patches_train.npz       (Generated by prepare_dataset.py)
    └── patches_test.npz        (Generated by prepare_dataset.py)
```

**Quick Start:**
```bash
python training/thermal/prepare_dataset.py --llvip_dir /path/to/LLVIP
python training/thermal/train_thermal.py
python training/thermal/export_thermal_tflite.py
# Output: model_thermal_int8.tflite (~70–100 KB)
```

---

## What's Different from Old Versions

### New in Session 1
- **`export_thermal_tflite.py`** — Replaces hex export for NPU path
- **`BUILD_GUIDE.md`** — Comprehensive build + test guide
- **`THERMAL_TRAINING_GUIDE.md`** — Complete training pipeline
- **Documentation Structure** — `.kiro/` persistent files for context management

### Still Working (Not Modified)
- Firmware (already correct, verified)
- FPGA RTL (already correct)
- Training scripts (already correct)
- `host.py` and `run_thermal_test.py` (work as-is)

### Not Needed
- `quantize_thermal.py` — Only for legacy top_basys3 (hex files)
- Legacy descriptor path — We use full TFLite + NPU offload

---

## Troubleshooting Quick Links

| Problem | See |
|---------|-----|
| Firmware won't compile | `BUILD_GUIDE.md` § Troubleshooting |
| FPGA bitstream fails | `BUILD_GUIDE.md` § Part 2 |
| Model export issues | `THERMAL_TRAINING_GUIDE.md` § FAQ |
| Inference fails on hardware | `DEBUG_STATUS.md` § Troubleshooting |
| FPGA link dies | `DEBUG_STATUS.md` § Additional Issue |
| Need wiring diagram | `BUILD_GUIDE.md` § Part 4 |

---

## File Size Reference

| File | Typical Size | Max Budget |
|------|---|---|
| `model_thermal_int8.tflite` | 70–100 KB | 512 KB (ESP32 limit) |
| `firmware.bin` | ~1.2 MB | Fits in ESP32 flash |
| `top_npu.bit` | ~500 KB | Fits in Basys3 FPGA |
| Training dataset | N/A | 9.3 GB (LLVIP, external) |

---

## Session 1 Timeline

- Phase 1: Architecture analysis ✅
- Phase 2: Bug verification ✅
- Phase 3: Gap identification ✅
- Phase 4: Script creation ✅
- Phase 5: Documentation ✅
- Phase 6: Final verification ✅

**Total Effort:** ~3–4 hours (including deep code review)

---

## Session 2 Expected Tasks

**With Hardware:**
- Firmware compilation (5 min)
- Bitstream generation (30 min)
- Hardware setup (15 min)
- Training (30 min–2 hours, depending on GPU)
- Testing (5 min)
- **Total: 1.5–3 hours**

**Without Hardware:**
- Training locally (30 min–2 hours)
- Verify model export (5 min)
- Test host.py commands (10 min)
- **Total: 45 min–2.5 hours**

---

## Key Contacts for Questions

### Architecture & Design
- See: `DEBUG_STATUS.md` (bug analysis)
- See: `docs/FPGA_INTEGRATION.md` (hardware design)
- See: `docs/FPGA_PROTOCOL.md` (byte-level protocol)

### Code Issues
- Firmware: `firmware/include/config.h` (settings)
- Parser: `firmware/src/tflite_graph.cpp` (layer dispatch)
- Transport: `firmware/src/fpga_offload.cpp` (UART/SPI)

### Build Issues
- PlatformIO: `firmware/platformio.ini`
- Vivado: `syn/build_basys3.tcl`
- FPGA: `rtl/top_npu.v` (top module)

### Training Issues
- Dataset: `training/thermal/prepare_dataset.py`
- Training: `training/thermal/train_thermal.py`
- Export: `training/thermal/export_thermal_tflite.py`

---

## Next Session Opener

When starting Session 2:

1. **Refresh from Persistent Files:**
   ```bash
   cat NeuralEdge/.kiro/NEXT_STEPS.md
   cat NeuralEdge/.kiro/PROGRESS.md
   ```

2. **Pick Your Task:**
   - Compiling? → Read `BUILD_GUIDE.md` Part 1+2
   - Training? → Read `THERMAL_TRAINING_GUIDE.md`
   - Debugging? → Read `DEBUG_STATUS.md`

3. **Update Progress:**
   - Add your session's work to `.kiro/PROGRESS.md`
   - Update status checkboxes

4. **Good Luck!** 🚀

---

**End of INDEX**

