# Thermal Human Detection Model — Training & Deployment Guide

This guide walks you through training a thermal human detection model and deploying it on NeuralEdge (FPGA accelerator with ESP32).

---

## Quick Start (TL;DR)

```bash
# 1. Prepare dataset (requires LLVIP)
python training/thermal/prepare_dataset.py --llvip_dir /path/to/LLVIP

# 2. Train MLP
python training/thermal/train_thermal.py

# 3. Export as full-int8 TFLite (for FPGA NPU offload)
python training/thermal/export_thermal_tflite.py

# 4. Upload to ESP32
python host.py upload --ip <ESP32_IP> --model-path model_thermal_int8.tflite

# 5. Test end-to-end
python run_thermal_test.py
```

---

## Prerequisites

### Dependencies
```bash
pip install torch torchvision numpy opencv-python pillow
pip install tensorflow>=2.13.0
```

### Dataset (LLVIP)
Download the [LLVIP dataset](https://bupt-ai-cz.github.io/LLVIP/) (~9.3 GB):
- Visible + Infrared video pairs
- 802 training images, 2,500 training patches
- 803 test images, 3,000 test patches
- **We use:** 32×32 IR patches, binary classification (human / background)

Extract to a known location: `/path/to/LLVIP/`

---

## Step 1: Prepare Dataset

The LLVIP dataset must be converted to 32×32 patches and saved as .npz files.

```bash
python training/thermal/prepare_dataset.py \
  --llvip_dir /path/to/LLVIP \
  --patch_size 32 \
  --train_samples 2500 \
  --test_samples 3000
```

**Output:**
- `training/thermal/data/patches_train.npz` — 2,500 training patches
- `training/thermal/data/patches_test.npz` — 3,000 test patches

**What it does:**
- Extracts bounding boxes from LLVIP annotations
- Crops 32×32 IR patches centered on human regions
- Generates negative samples from background areas
- Saves as numpy arrays (shape: [N, 1024] where 1024 = 32×32 pixels)

---

## Step 2: Train the Thermal MLP

Train a 3-layer fully connected network: 1024 → 64 (ReLU) → 32 (ReLU) → 2

```bash
python training/thermal/train_thermal.py \
  --epochs 20 \
  --lr 1e-3 \
  --batch_size 256
```

**Output:**
- `training/thermal/weights/mlp_thermal.pt` — Best model weights

**Expected performance:**
- Accuracy: 75–79% on test set
- Classes: 0 = no-human, 1 = human

**Training details:**
- Uses class weighting to handle imbalance (more background than humans)
- Logs precision, recall, F1 per epoch
- Saves only the best checkpoint (highest accuracy)

---

## Step 3: Export as Full-Int8 TFLite

Convert the trained PyTorch model to TensorFlow Lite with full-int8 quantization.
This is **required** for FPGA NPU offload (the FPGA processes int8 activations).

```bash
python training/thermal/export_thermal_tflite.py
```

**Output:**
- `model_thermal_int8.tflite` — Quantized model (~70–100 KB)

**What it does:**
1. Reconstructs PyTorch MLP from weights file
2. Exports to TensorFlow SavedModel
3. Calibrates int8 quantization using first 100 training samples
4. Converts to full-int8 TFLite (all ops: int8)

**Quantization details:**
- **Input:** float32 → int8 (quantized by FPGA before processing)
- **Weights:** int8 (streamed to FPGA BRAM via SPI)
- **Activations:** int8 (processed in-place on FPGA)
- **Output:** int8 logits (dequantized on ESP32 for final argmax)

---

## Step 4: Upload to ESP32

Use the host.py tool to upload the TFLite model to the ESP32 over HTTP.

```bash
python host.py upload \
  --ip <ESP32_IP> \
  --model-path model_thermal_int8.tflite
```

**What it does:**
1. Detects ESP32 backend: tries to connect to FPGA UART/SPI link
2. If link alive → loads as FPGA offload model (runtime NPU path)
3. If link dead → falls back to TFLite Micro (CPU-only on ESP32)
4. Saves model to ESP32 LittleFS (`/model.tflite`)
5. Parses TFLite flatbuffer and configures quantization params
6. Confirms `/status` endpoint returns `backend: fpga_offload`

**Finding ESP32 IP:**
- Check your WiFi router for connected devices
- ESP32 hostname: `NeuralEdge` (if AP mode)
- Default IPs: `10.26.250.44` (STA) or `192.168.4.1` (AP)

---

## Step 5: Test End-to-End

Run the automated validation script with 5 test thermal images.

```bash
python run_thermal_test.py
```

**What it does:**
1. Auto-detects ESP32 IP (tries STA then AP)
2. Loads 4 human-present + 1 background test images
3. Sends each as 32×32 grayscale to `/infer` endpoint
4. Compares predicted class vs expected
5. Reports accuracy and per-image latency

**Expected output:**
```
=== NeuralEdge FPGA Thermal Human Detection ===
Weights: thermal MLP 1024->64->32->2

Image                  Expected             Prediction  Correct    Latency
--------------------------------------------------------------------------------
190001.jpg             human (expected)            human        ✓   ~500 us
190002.jpg             human (expected)            human        ✓   ~510 us
190003.jpg             human (expected)            human        ✓   ~505 us
190004.jpg             human (expected)            human        ✓   ~515 us
test_no_human.jpg      no-human (expected)      no_human        ✓   ~505 us
--------------------------------------------------------------------------------
Accuracy: 5/5 = 100%

class 0 = no-human  |  class 1 = human
```

**Troubleshooting:**
- If accuracy < 80%, recheck dataset preparation
- If timeout, verify ESP32 WiFi connectivity
- If NACK errors, reprogram FPGA bitstream and retry upload

---

## Manual Inference (Advanced)

### Single image via REST API

```bash
python host.py infer \
  --ip <ESP32_IP> \
  --input "path/to/image.jpg"
```

### Compare ESP32 vs local TFLite

```bash
python host.py verify \
  --ip <ESP32_IP> \
  --model-path model_thermal_int8.tflite \
  --input-file test_inputs.txt
```

---

## Performance Characteristics

### Latency (per inference, FPGA path)

| Layer | Type | Latency |
|-------|------|---------|
| Layer 1 | FC 1024→64 | ~150 µs |
| Layer 2 | FC 64→32 | ~50 µs |
| Layer 3 | FC 32→2 | ~25 µs |
| Dequant + argmax | ESP32 | ~10 µs |
| **Total** | **~235 µs** | |

### Accuracy

| Split | Accuracy | Precision | Recall | F1 |
|-------|----------|-----------|--------|-----|
| Training | ~82% | — | — | — |
| Test (LLVIP) | ~78% | 0.75 | 0.82 | 0.78 |

---

## Custom Model Training

To train on your own thermal dataset:

1. **Prepare patches:**
   - Size: 32×32 grayscale
   - Format: numpy arrays [N, 1024]
   - Normalize: uint8 → float32 / 255.0
   - Save as `patches_train.npz` and `patches_test.npz`

2. **Modify train_thermal.py:**
   ```python
   ds = MyCustomDataset("path/to/custom_data")
   train_loader = DataLoader(ds, batch_size=256, shuffle=True)
   ```

3. **Export same as above:**
   ```bash
   python training/thermal/export_thermal_tflite.py
   ```

---

## Deployment on Edge Devices

Once you have `model_thermal_int8.tflite`, you can deploy on any edge device with:
- ESP32 + Basys3 FPGA (NeuralEdge) — **recommended for >78% accuracy, <500 µs latency**
- ESP32 alone (TFLite Micro, CPU-only) — ~50 ms latency, higher power
- Raspberry Pi + TensorFlow Lite — higher latency but no FPGA needed

---

## Frequently Asked Questions

**Q: Why full-int8 quantization?**
A: The FPGA NPU only processes int8. Full quantization keeps all weights, activations, and I/O in int8 format, eliminating float32 conversion overhead and maximizing speed.

**Q: Can I use a larger model?**
A: Yes, as long as:
- Model file < 512 KB (ESP32 limit)
- Layer weights fit in FPGA BRAM (~100 KB per layer)
- Activations fit in activation buffers (4 KB per layer buffer, ping-pong)

**Q: How do I measure accuracy on my own test set?**
A: Prepare your test images as 32×32 patches, save to .npz, then:
```python
import numpy as np
data = np.load("my_test.npz")
X_test = data["X"].astype(np.float32) / 255.0
# Send to /infer endpoint and compare predictions vs expected
```

**Q: Can I train on CPU only?**
A: Yes. Just run `train_thermal.py` without GPU. It will be slower (~30 min per epoch on CPU vs ~2 min on GPU), but works fine for 2500 samples.

---

## References

- **LLVIP Dataset:** [https://bupt-ai-cz.github.io/LLVIP/](https://bupt-ai-cz.github.io/LLVIP/)
- **TFLite Quantization:** [https://www.tensorflow.org/lite/guide/quantization_aware_training](https://www.tensorflow.org/lite/guide/quantization_aware_training)
- **PyTorch MNIST baseline:** `host.py train --model mlp`

---

## Support

If you encounter issues:

1. Check `/status` endpoint: `curl http://<ESP32_IP>/status | python -m json.tool`
2. Enable Serial monitor on ESP32 (115200 baud) to see debug messages
3. Verify FPGA link: Should show `fpga_link: true` in `/status`
4. Run locally first: `python host.py train --model mlp` then export to test the pipeline

