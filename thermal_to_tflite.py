"""
thermal_to_tflite.py — Reconstruct thermal MLP from hex files and export as int8 TFLite.

Hex format (from training/quantize.py):
  Weights : Q4.12  signed 16-bit  (scale = 4096)
  Biases  : Q8.8   signed 16-bit  (scale = 256)

Architecture: 1024 -> 64 (ReLU) -> 32 (ReLU) -> 2
"""
import os
os.environ['TF_ENABLE_ONEDNN_OPTS'] = '0'
os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'

import numpy as np
import tensorflow as tf

HEX_DIR = 'rtl/hex/thermal'
W_SCALE = 4096.0   # Q4.12
B_SCALE = 256.0    # Q8.8

def load_hex_signed16(path):
    vals = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line:
                v = int(line, 16)
                if v >= 0x8000: v -= 0x10000
                vals.append(v)
    return np.array(vals, dtype=np.float32)

print("Loading thermal hex weights...")
w1 = load_hex_signed16(f'{HEX_DIR}/weight_l1.hex').reshape(64, 1024) / W_SCALE
w2 = load_hex_signed16(f'{HEX_DIR}/weight_l2.hex').reshape(32, 64)   / W_SCALE
w3 = load_hex_signed16(f'{HEX_DIR}/weight_l3.hex').reshape(2,  32)   / W_SCALE
b1 = load_hex_signed16(f'{HEX_DIR}/bias_l1.hex')  / B_SCALE
b2 = load_hex_signed16(f'{HEX_DIR}/bias_l2.hex')  / B_SCALE
b3 = load_hex_signed16(f'{HEX_DIR}/bias_l3.hex')  / B_SCALE

print(f"  L1: {w1.shape}  bias: {b1.shape}  w_range: [{w1.min():.4f}, {w1.max():.4f}]")
print(f"  L2: {w2.shape}  bias: {b2.shape}")
print(f"  L3: {w3.shape}  bias: {b3.shape}")

# Build Keras model: input is 1024-element flat vector (32x32 thermal pixels)
inp   = tf.keras.Input(shape=(1024,))
x     = tf.keras.layers.Dense(64, activation='relu')(inp)
x     = tf.keras.layers.Dense(32, activation='relu')(x)
out   = tf.keras.layers.Dense(2)(x)
model = tf.keras.Model(inp, out)
model(tf.zeros([1, 1024]))  # build

# Load weights — Keras Dense weight shape: [in, out], PyTorch/hex is [out, in]
dense_layers = [l for l in model.layers if isinstance(l, tf.keras.layers.Dense)]
dense_layers[0].set_weights([w1.T, b1])
dense_layers[1].set_weights([w2.T, b2])
dense_layers[2].set_weights([w3.T, b3])
print("Weights loaded into Keras model OK")

# Quick sanity check
zeros_out = model(tf.zeros([1, 1024])).numpy()
ones_out  = model(tf.ones([1, 1024]) * 0.5).numpy()
print(f"  zeros input  -> logits: {zeros_out[0]}  class: {np.argmax(zeros_out)}")
print(f"  0.5 input    -> logits: {ones_out[0]}   class: {np.argmax(ones_out)}")

# Save SavedModel for TFLite converter
saved_dir = 'saved_model_thermal_tmp'
model.export(saved_dir)
print(f"SavedModel saved -> {saved_dir}/")

# Representative dataset: random float32 in [0,1] range (thermal pixel values)
# Real range is 0-255 normalised to 0-1 (8-bit thermal camera)
rng = np.random.default_rng(42)
def representative_dataset():
    for _ in range(200):
        sample = rng.random((1, 1024), dtype=np.float32)
        yield [sample]

print("Running full-int8 quantization (per-tensor weights for FPGA compatibility)...")
converter = tf.lite.TFLiteConverter.from_saved_model(saved_dir)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
converter.representative_dataset = representative_dataset
converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
# Force per-tensor (not per-channel) weight quantization so the FPGA's
# single requant multiplier per layer is correct.
converter.target_spec.experimental_supported_backends = ["arm", "x86"]
converter._experimental_disable_per_channel = True
converter.inference_input_type  = tf.int8
converter.inference_output_type = tf.int8
tflite_model = converter.convert()

out_path = 'model_thermal_int8.tflite'
with open(out_path, 'wb') as f:
    f.write(tflite_model)
print("Saved -> %s  (%d KB)" % (out_path, len(tflite_model)//1024))

# Verify int8 model
interp = tf.lite.Interpreter(out_path)
interp.allocate_tensors()
in_det  = interp.get_input_details()[0]
out_det = interp.get_output_details()[0]
print("  Input  dtype: %s  shape: %s" % (in_det['dtype'].__name__, in_det['shape']))
print("  Input  scale/zp: %s" % str(in_det['quantization']))
print("  Output dtype: %s  shape: %s" % (out_det['dtype'].__name__, out_det['shape']))

# Run same test through int8
scale, zp = in_det['quantization']
test_in = np.clip(np.round(np.zeros((1,1024), np.float32) / scale + zp), -128, 127).astype(np.int8)
interp.set_tensor(in_det['index'], test_in)
interp.invoke()
int8_out = interp.get_tensor(out_det['index'])
print("  zeros input int8 -> raw output: %s  class: %d" % (int8_out, np.argmax(int8_out)))
print("  (float ref class: %d)" % np.argmax(zeros_out))

if np.argmax(int8_out) == np.argmax(zeros_out):
    print("OK Float and int8 agree on class")
else:
    print("MISMATCH - quantization may have degraded accuracy")

print("\nDone. Upload model_thermal_int8.tflite to the ESP32.")
