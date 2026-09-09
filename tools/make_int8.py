"""
tools/make_int8.py — DEPRECATED (Stage 1 / T3).

Historical converter from models/model_mlp.pt to full-int8 TFLite. Its Keras
re-implementation (784 -> 64 -> 32 -> 10) does not match the PyTorch source
(784 -> 128 -> 64 -> 10), so the weight copy crashes and no valid artifact is
produced. Use instead:
    python host/host.py train --model mlp
    python host/host.py export --model mlp --quantize
See plans/multi_model_npu_stage1.md (T3). Kept for reference only.
"""
import os
os.environ['TF_ENABLE_ONEDNN_OPTS'] = '0'
os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'

import numpy as np
import tensorflow as tf
import torch
import torch.nn as nn

print("[int8] Loading PyTorch weights from models/model_mlp.pt ...")
pt_model = nn.Sequential(
    nn.Flatten(),
    nn.Linear(784, 128), nn.ReLU(),
    nn.Linear(128, 64),  nn.ReLU(),
    nn.Linear(64, 10)
)
pt_model.load_state_dict(torch.load("models/model_mlp.pt", map_location="cpu", weights_only=True))
pt_model.eval()

# Quick PyTorch reference
with torch.no_grad():
    dummy = torch.zeros(1, 1, 28, 28)
    pt_out = pt_model(dummy).numpy()
print(f"[int8] PyTorch output (zeros input): class {np.argmax(pt_out)}")

# Build Keras model with same architecture
inp = tf.keras.Input(shape=(28, 28, 1))
x   = tf.keras.layers.Flatten()(inp)
x   = tf.keras.layers.Dense(64, activation='relu')(x)
x   = tf.keras.layers.Dense(32, activation='relu')(x)
out = tf.keras.layers.Dense(10)(x)
keras_model = tf.keras.Model(inp, out)
keras_model(tf.zeros([1, 28, 28, 1]))  # build

# Copy weights from PyTorch → Keras
# PyTorch Linear weight shape: [out, in]  Keras Dense: [in, out]
sd = pt_model.state_dict()
dense_layers = [l for l in keras_model.layers if isinstance(l, tf.keras.layers.Dense)]
pt_keys = [k for k in sd.keys()]
print(f"[int8] PyTorch keys: {pt_keys}")

for i, layer in enumerate(dense_layers):
    w_key = pt_keys[i * 2]
    b_key = pt_keys[i * 2 + 1]
    w = sd[w_key].numpy().T   # transpose: [out,in] → [in,out]
    b = sd[b_key].numpy()
    layer.set_weights([w, b])
    print(f"[int8]   Dense{i+1}: {w.shape}, bias {b.shape}")

# Verify Keras matches PyTorch
keras_out = keras_model(tf.zeros([1, 28, 28, 1])).numpy()
print(f"[int8] Keras output (zeros input): class {np.argmax(keras_out)}")
assert np.argmax(keras_out) == np.argmax(pt_out), "Weight transfer mismatch!"
print("[int8] Weight transfer verified ✓")

# Save as SavedModel
saved_dir = "build/saved_model_mlp_tmp"
keras_model.export(saved_dir)
print(f"[int8] SavedModel saved → {saved_dir}/")

# Load MNIST calibration data
print("[int8] Loading MNIST calibration data...")
(x_train, _), _ = tf.keras.datasets.mnist.load_data()
x_train = x_train.astype('float32') / 255.0
x_train = (x_train - 0.1307) / 0.3081
x_train = x_train.reshape(-1, 28, 28, 1)

def representative_dataset():
    for i in range(200):
        yield [x_train[i:i+1]]

# Full-int8 quantization
print("[int8] Quantizing to full-int8 (200 calibration samples)...")
converter = tf.lite.TFLiteConverter.from_saved_model(saved_dir)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
converter.representative_dataset = representative_dataset
converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
converter.inference_input_type  = tf.int8
converter.inference_output_type = tf.int8
tflite_model = converter.convert()

out_path = "models/model_mlp_int8.tflite"
with open(out_path, 'wb') as f:
    f.write(tflite_model)
print(f"[int8] ✓ Saved → {out_path}  ({len(tflite_model)//1024} KB)")

# Sanity check int8 model matches PyTorch
interp = tf.lite.Interpreter(out_path)
interp.allocate_tensors()
in_det  = interp.get_input_details()[0]
out_det = interp.get_output_details()[0]
print(f"[int8] Input  dtype: {in_det['dtype'].__name__}  shape: {in_det['shape']}  scale/zp: {in_det['quantization']}")
print(f"[int8] Output dtype: {out_det['dtype'].__name__}  shape: {out_det['shape']}")

# Test with MNIST sample 0
scale, zp = in_det['quantization']
test_int8 = np.clip(np.round(x_train[0:1] / scale + zp), -128, 127).astype(np.int8)
interp.set_tensor(in_det['index'], test_int8)
interp.invoke()
int8_out = interp.get_tensor(out_det['index'])

# Also run keras for reference
keras_ref = keras_model(x_train[0:1][..., np.newaxis] if x_train[0:1].ndim==3 else x_train[0:1]).numpy()
print(f"[int8] Keras class: {np.argmax(keras_ref)}  |  Int8 FPGA model class: {np.argmax(int8_out)}")
print("[int8] Done — ready to upload to ESP32")
