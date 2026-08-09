"""
export_thermal_tflite.py — Export thermal MLP as full-int8 TFLite model.

Uses representative dataset from training samples to calibrate int8 quantization.
Full-int8 means: weights, biases, activations, inputs, and outputs are all int8.
This model can be deployed directly on the FPGA NPU via ESP32 offload transport.

Prerequisites:
  1. Run training/thermal/train_thermal.py to generate training data
  2. Ensure training/thermal/data/patches_train.npz exists

Usage:
    python training/thermal/export_thermal_tflite.py

Output:
    model_thermal_int8.tflite
"""

import os
import sys
import numpy as np
from pathlib import Path


def _require(pkg, pip_name=None):
    """Import or raise helpful error if package missing."""
    try:
        return __import__(pkg)
    except ImportError:
        pip = pip_name or pkg
        print(f"ERROR: {pkg} not installed. Install with:")
        print(f"  pip install {pip}")
        sys.exit(1)


def main():
    # ── Check prerequisites ───────────────────────────────────────────
    torch = _require("torch")
    tf = _require("tensorflow")
    
    pt_file = "training/thermal/weights/mlp_thermal.pt"
    train_data_file = "training/thermal/data/patches_train.npz"
    
    if not Path(pt_file).exists():
        print(f"ERROR: {pt_file} not found")
        print("Run: python training/thermal/train_thermal.py")
        sys.exit(1)
    
    if not Path(train_data_file).exists():
        print(f"ERROR: {train_data_file} not found")
        print("Run: python training/thermal/prepare_dataset.py first")
        sys.exit(1)
    
    # ── Reconstruct PyTorch model and load weights ─────────────────────
    import torch.nn as nn
    
    class ThermalMLP(nn.Module):
        def __init__(self, in_features=1024, hidden1=64, hidden2=32, num_classes=2):
            super().__init__()
            self.fc1 = nn.Linear(in_features, hidden1)
            self.fc2 = nn.Linear(hidden1, hidden2)
            self.fc3 = nn.Linear(hidden2, num_classes)
        
        def forward(self, x):
            x = torch.relu(self.fc1(x))
            x = torch.relu(self.fc2(x))
            return self.fc3(x)
    
    model = ThermalMLP()
    model.load_state_dict(torch.load(pt_file, map_location="cpu", weights_only=True))
    model.eval()
    print(f"[export] Loaded PyTorch model from {pt_file}")
    
    # ── Export to SavedModel (TensorFlow format) ──────────────────────
    # Create a concrete function with the expected input signature
    concrete_func = tf.function(
        model.forward,
        input_signature=[tf.TensorSpec(shape=[1, 1024], dtype=tf.float32)]
    )
    
    # Convert to tf.Module for SavedModel export
    class ThermalTFModule(tf.Module):
        def __init__(self, torch_model):
            super().__init__()
            self.torch_model = torch_model
        
        @tf.function(input_signature=[tf.TensorSpec(shape=[1, 1024], dtype=tf.float32)])
        def __call__(self, x):
            # Convert numpy to torch, run model, convert back
            x_torch = torch.from_numpy(x.numpy())
            with torch.no_grad():
                y_torch = self.torch_model(x_torch)
            return tf.convert_to_tensor(y_torch.numpy(), dtype=tf.float32)
    
    tf_model = ThermalTFModule(model)
    saved_model_dir = "thermal_saved_model"
    tf.saved_model.save(tf_model, saved_model_dir)
    print(f"[export] Saved TensorFlow SavedModel to {saved_model_dir}/")
    
    # ── Load training data for representative dataset ──────────────────
    data = np.load(train_data_file)
    X_train = data["X"].astype(np.float32) / 255.0  # normalize to [0, 1]
    
    print(f"[export] Using {len(X_train)} training samples for quantization calibration")
    
    # ── Create representative dataset generator ──────────────────────
    def representative_dataset():
        """Yield sample batches for int8 calibration."""
        # Use first N samples (representative of training distribution)
        n_samples = min(100, len(X_train))
        for i in range(0, n_samples, 32):
            batch = X_train[i:i+32]
            # Pad to batch of 32 if needed
            if len(batch) < 32:
                batch = np.pad(batch, ((0, 32-len(batch)), (0, 0)), mode='constant')
            # Reshape to [batch, 1024] if needed
            batch = batch.reshape(-1, 1024).astype(np.float32)
            yield [batch]
    
    # ── Convert SavedModel to full-int8 TFLite ────────────────────────
    converter = tf.lite.TFLiteConverter.from_saved_model(saved_model_dir)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = representative_dataset
    
    # Full int8: input, output, and all operations are int8
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.int8
    converter.inference_output_type = tf.int8
    
    print("[export] Converting to full-int8 TFLite…")
    tflite_model = converter.convert()
    
    # ── Save TFLite model ─────────────────────────────────────────────
    output_path = "model_thermal_int8.tflite"
    with open(output_path, "wb") as f:
        f.write(tflite_model)
    
    size_kb = os.path.getsize(output_path) // 1024
    size_b = os.path.getsize(output_path)
    print(f"[export] ✓ Full-int8 TFLite saved → {output_path}")
    print(f"         Size: {size_kb} KB ({size_b} bytes)")
    
    # Verify file is valid
    if size_b < 1024:
        print("[export] WARNING: Output file suspiciously small — conversion may have failed")
        sys.exit(1)
    
    if size_b > 512 * 1024:
        print(f"[export] WARNING: Model exceeds ESP32 MAX_MODEL_BYTES (512 KB)")
    
    # ── Print model info ──────────────────────────────────────────────
    print("\n[export] Model ready for deployment:")
    print(f"  Quantization: Full-int8 (weights, biases, activations, input, output)")
    print(f"  Input shape: [1, 1024] (float32 at inference, converted to int8 by FPGA)")
    print(f"  Output shape: [1, 2] (logits for 2 classes)")
    print(f"  Classes: 0=no-human, 1=human")
    print(f"\nUpload to ESP32:")
    print(f"  python host.py upload --ip <ESP32_IP> --model-path {output_path}")
    print(f"\nTest inference:")
    print(f"  python run_thermal_test.py")
    
    # ── Cleanup temporary files ───────────────────────────────────────
    import shutil
    if Path(saved_model_dir).exists():
        shutil.rmtree(saved_model_dir)
        print(f"\n[export] Cleaned up {saved_model_dir}/")


if __name__ == "__main__":
    main()
