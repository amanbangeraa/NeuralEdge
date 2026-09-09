#!/usr/bin/env python3
"""
NeuralEdge ESP32 — host.py
Complete host-side toolkit:
  • train a simple MLP or CNN on MNIST (demo)
  • quantize & export to .tflite
  • upload .tflite to ESP32 over Wi-Fi (TFLite backend)
  • build & upload an FPGA model descriptor JSON (FPGA backend)
  • run inference via HTTP
  • check device status

Two inference backends are supported (selected on the ESP32):
  • fpga   — ESP32 streams quantized uint8 input to the Basys3 FPGA
             accelerator over UART2 and reads back a 1-byte class index.
             "Loading a model" means uploading a descriptor JSON that
             carries input size, quantization params, and class labels.
             The model weights themselves are baked into the FPGA bitstream.
  • tflite — ESP32 runs TFLite Micro locally (requires -DESP32_ENABLE_TFLITE).

Usage:
  python host/host.py train     [--model mlp|cnn]
  python host/host.py export    [--model mlp|cnn] [--quantize]
  python host/host.py upload    --ip <ESP32_IP> [--model-path path/to/model.tflite]
  python host/host.py fpga-descriptor --ip <ESP32_IP> --input-size 784 --num-classes 10 [--labels 0,1,...,9]
  python host/host.py infer     --ip <ESP32_IP> --input "0.1,0.5,..." [--label-map labels.txt]
  python host/host.py verify    --ip <ESP32_IP> --model-path models/model_cnn_int8.tflite --input "0.1,0.5,..."
  python host/host.py status    --ip <ESP32_IP>

Inference byte-packing:
  POST /infer always accepts a raw float32 little-endian byte buffer
  (struct.pack(f"{N}f", *values)). The ESP32 quantizes to uint8 internally
  when the FPGA backend is active — the host never needs to pre-quantize.
  Use quantize_input() below to preview the uint8 bytes for verification.
"""

import argparse
import struct
import sys
import time
from pathlib import Path

# Add sdk/python to path so host.py uses NeuralEdge SDK for device operations
_sdk_dir = Path(__file__).resolve().parent.parent / "sdk" / "python"
if _sdk_dir.exists() and str(_sdk_dir) not in sys.path:
    sys.path.insert(0, str(_sdk_dir))

try:
    from neuraledge import NeuralEdge
except ImportError:
    NeuralEdge = None

# ---------------------------------------------------------------
# Lazy imports so the script starts fast even without all deps
# ---------------------------------------------------------------
def _require(pkg, pip_name=None):
    import importlib
    try:
        return importlib.import_module(pkg)
    except ImportError:
        print(f"[error] Missing '{pip_name or pkg}'. Run: pip install {pip_name or pkg}")
        sys.exit(1)


# ---------------------------------------------------------------
# QUANTIZE HELPER  (matches firmware's descriptor_quantize())
#
# q = round(x / scale + zero_point), clamped to [0, 255]
#
# The ESP32 performs this quantization internally when the FPGA backend
# is active. This helper is provided so you can preview / verify the
# exact uint8 bytes that will be streamed to the FPGA over UART2.
# ---------------------------------------------------------------
def quantize_input(values, scale=1.0, zero_point=0):
    """Quantize an iterable of float32 values to a bytearray of uint8.

    Mirrors firmware/include/model_descriptor.cpp descriptor_quantize():
        q = round(x / scale + zero_point), clamped to [0, 255]
    """
    out = bytearray()
    for x in values:
        if scale == 0.0:
            q = round(x)
        else:
            q = round(x / scale + zero_point)
        out.append(max(0, min(255, int(q))))
    return out


# ---------------------------------------------------------------
# TRAIN
# ---------------------------------------------------------------
def cmd_train(args):
    torch = _require("torch")
    tv    = _require("torchvision")
    nn    = torch.nn
    F     = torch.nn.functional
    optim = _require("torch.optim")
    transforms = tv.transforms

    print(f"[train] Training {args.model} on MNIST …")

    transform = transforms.Compose([
        transforms.ToTensor(),
        transforms.Normalize((0.1307,), (0.3081,))
    ])
    train_ds = tv.datasets.MNIST("build/data", train=True,  download=True, transform=transform)
    test_ds  = tv.datasets.MNIST("build/data", train=False, download=True, transform=transform)
    train_dl = torch.utils.data.DataLoader(train_ds, batch_size=64,  shuffle=True)
    test_dl  = torch.utils.data.DataLoader(test_ds,  batch_size=256, shuffle=False)

    if args.model == "mlp":
        model = nn.Sequential(
            nn.Flatten(),
            nn.Linear(784, 128), nn.ReLU(),
            nn.Linear(128, 64),  nn.ReLU(),
            nn.Linear(64, 10)
        )
    else:  # cnn
        model = nn.Sequential(
            nn.Conv2d(1, 16, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Flatten(),
            nn.Linear(32*7*7, 64), nn.ReLU(),
            nn.Linear(64, 10)
        )

    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    for epoch in range(5):
        model.train()
        for x, y in train_dl:
            loss = F.cross_entropy(model(x), y)
            opt.zero_grad(); loss.backward(); opt.step()
        # Quick accuracy
        model.eval()
        correct = total = 0
        with torch.no_grad():
            for x, y in test_dl:
                correct += (model(x).argmax(1) == y).sum().item()
                total   += len(y)
        print(f"  Epoch {epoch+1}: acc={100*correct/total:.1f}%")

    save_path = f"models/model_{args.model}.pt"
    Path(save_path).parent.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), save_path)
    print(f"[train] Saved weights → {save_path}")


# ---------------------------------------------------------------
# EXPORT  (PyTorch → ONNX → TFLite)
#
# Strategy:
#   1. PyTorch → ONNX  (opset 18, static batch=1, no dynamo issues)
#   2. onnx2tf → SavedModel + float32 .tflite
#   3. optional TensorFlow full-int8 conversion from the SavedModel
#
# Full-int8 export uses tf.lite.TFLiteConverter with a representative
# MNIST calibration stream. The output model has int8 weights and int8
# activations/I/O, which is the format expected by the runtime FPGA
# soft-NPU path.
#
# onnx2tf creates (under <out_dir>/):
#   model_<name>_float32.tflite
# TensorFlow full-int8 export writes:
#   model_<name>_int8.tflite   (only with --quantize)
# ---------------------------------------------------------------
def cmd_export(args):
    import torch
    import torch.nn as nn
    import subprocess
    import os
    import glob

    def find_saved_model_dir(root):
        candidates = [Path(p).parent for p in glob.glob(f"{root}/**/saved_model.pb",
                                                        recursive=True)]
        if Path(root, "saved_model.pb").exists():
            candidates.insert(0, Path(root))
        return candidates[0] if candidates else None

    def representative_dataset():
        tv = _require("torchvision")
        transforms = tv.transforms
        transform = transforms.Compose([
            transforms.ToTensor(),
            transforms.Normalize((0.1307,), (0.3081,)),
        ])
        ds = tv.datasets.MNIST("build/data", train=True, download=True,
                               transform=transform)
        count = min(args.int8_samples, len(ds))
        for i in range(count):
            x, _ = ds[i]
            yield [x.unsqueeze(0).numpy().astype("float32")]

    print(f"[export] Converting {args.model} to TFLite …")
    Path("models").mkdir(parents=True, exist_ok=True)
    Path("build").mkdir(parents=True, exist_ok=True)

    # ── Rebuild model ────────────────────────────────────────
    if args.model == "mlp":
        model = nn.Sequential(
            nn.Flatten(), nn.Linear(784, 128), nn.ReLU(),
            nn.Linear(128, 64), nn.ReLU(), nn.Linear(64, 10)
        )
    else:
        model = nn.Sequential(
            nn.Conv2d(1, 16, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(16, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Flatten(), nn.Linear(32 * 7 * 7, 64), nn.ReLU(),
            nn.Linear(64, 10)
        )

    weight_file = f"models/model_{args.model}.pt"
    if not Path(weight_file).exists():
        print(f"[export] Run 'python host/host.py train --model {args.model}' first")
        sys.exit(1)
    model.load_state_dict(torch.load(weight_file, map_location="cpu",
                                     weights_only=True))
    model.eval()

    # ── Step 1: PyTorch → ONNX ──────────────────────────────
    # Use opset 18 (matches what new torch.onnx actually emits).
    # Use the legacy exporter (torch.onnx.export with dynamo=False)
    # to avoid the dynamic_axes/dynamic_shapes conflict.
    onnx_path = f"models/model_{args.model}.onnx"
    dummy = torch.randn(1, 1, 28, 28)
    torch.onnx.export(
        model, dummy, onnx_path,
        opset_version=18,
        input_names=["input"],
        output_names=["output"],
        dynamo=False,           # use legacy exporter — stable & well-tested
    )
    print(f"[export] ONNX saved → {onnx_path}")

    # ── Step 2: ONNX → SavedModel + float32 .tflite (via onnx2tf) ──
    out_dir = f"build/onnx2tf_out_{args.model}"
    cmd = [
        sys.executable, "-m", "onnx2tf",
        "-i", onnx_path,
        "-o", out_dir,
        "--non_verbose",
    ]
    print(f"[export] Running onnx2tf …")
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print("[export] onnx2tf stderr:\n", result.stderr[-2000:])
        sys.exit(1)

    # ── Select or create the requested .tflite file ─────────────
    if args.quantize:
        tf = _require("tensorflow", "tensorflow")
        saved_model_dir = find_saved_model_dir(out_dir)
        if not saved_model_dir:
            print(f"[export] No SavedModel found under {out_dir}/ for full-int8 conversion")
            sys.exit(1)

        print(f"[export] Full-int8 calibration samples: {args.int8_samples}")
        converter = tf.lite.TFLiteConverter.from_saved_model(str(saved_model_dir))
        converter.optimizations = [tf.lite.Optimize.DEFAULT]
        converter.representative_dataset = representative_dataset
        converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
        converter.inference_input_type = tf.int8
        converter.inference_output_type = tf.int8

        tflite_model = converter.convert()
        tflite_path = f"models/model_{args.model}_int8.tflite"
        Path(tflite_path).write_bytes(tflite_model)
        print(f"[export] TensorFlow converted SavedModel: {saved_model_dir}")
    else:
        # Plain float32 model (skip quantized/float16 variants).
        float32_files = [
            f for f in glob.glob(f"{out_dir}/**/*.tflite", recursive=True)
            if "float16" not in f and "dynamic_range_quant" not in f and "integer_quant" not in f
        ]
        if not float32_files:
            print(f"[export] No float32 .tflite found under {out_dir}/")
            print(f"         Files found: "
                  f"{glob.glob(f'{out_dir}/**/*.tflite', recursive=True)}")
            sys.exit(1)
        onnx2tf_tflite = float32_files[0]
        tflite_path = f"models/model_{args.model}.tflite"
        print(f"[export] onnx2tf wrote: {onnx2tf_tflite}")
        import shutil
        shutil.copy(onnx2tf_tflite, tflite_path)

    size_kb = Path(tflite_path).stat().st_size // 1024
    print(f"[export] ✓ TFLite saved → {tflite_path}  ({size_kb} KB)")
    if args.quantize:
        print("[export] Note: full-int8 quantization applied "
              "(weights, activations, input, and output are int8).")


# ---------------------------------------------------------------
# UPLOAD
# ---------------------------------------------------------------
def cmd_upload(args):
    tflite = Path(args.model_path)
    if not tflite.exists():
        print(f"[upload] File not found: {tflite}")
        sys.exit(1)

    model_id = getattr(args, "model_id", None) or None
    labels   = getattr(args, "labels",   None) or None

    print(f"[upload] Sending {tflite.name} ({tflite.stat().st_size//1024} KB) → http://{args.ip}/upload"
          + (f" (id={model_id})" if model_id else ""))
    if NeuralEdge:
        try:
            client = NeuralEdge(args.ip)
            data = client.installModel(tflite, model_type="tflite",
                                       model_id=model_id, labels=labels)
            print("[upload] ✓ Model installed via SDK")
            print(f"[upload]   Model id:   {data.get('model_id', '—')}")
            print(f"[upload]   Model info: {data.get('model_info', '—')}")
            return
        except Exception as e:
            print(f"[upload] SDK install error: {e}")

    import requests
    url = f"http://{args.ip}/upload"
    fields = {}
    if model_id:
        fields["model_id"] = (None, model_id)
    if labels:
        lp = Path(labels)
        fields["labels"] = (None, lp.read_text() if lp.exists() else labels.replace(",", "\n"))
    with open(tflite, "rb") as f:
        files = {"model": (tflite.name, f, "application/octet-stream")}
        files.update(fields)
        r = requests.post(url, files=files)
    print(f"[upload] HTTP {r.status_code}")
    try:
        data = r.json()
        if data.get("ok"):
            print(f"[upload] ✓ {data.get('message')}")
            print(f"[upload]   Model id:   {data.get('model_id', '—')}")
            print(f"[upload]   Model info: {data.get('model_info', '—')}")
        else:
            print(f"[upload] ✗ {data.get('message')}")
    except Exception:
        print(r.text)


# ---------------------------------------------------------------
# MODELS  (list catalog)
# ---------------------------------------------------------------
def cmd_models(args):
    if NeuralEdge:
        try:
            client = NeuralEdge(args.ip)
            models = client.listModels()
            import json as _json
            print(_json.dumps({"models": models}, indent=2))
            return
        except Exception as e:
            print(f"[models] SDK error: {e}")

    import requests
    r = requests.get(f"http://{args.ip}/models", timeout=5)
    print(f"[models] HTTP {r.status_code}")
    try:
        import json as _json
        data = r.json()
        models = data.get("models", [])
        active = data.get("active_model_id")
        print(f"[models] Catalog count: {data.get('count', len(models))}")
        if active:
            print(f"[models] Active model:  {active}")
        for m in models:
            active_marker = " *" if m.get("id") == active else ""
            lbls = ", ".join(m.get("labels", [])[:5])
            print(f"[models]   {m['id']}{active_marker}  {m.get('size',0)//1024} KB  [{lbls}]")
    except Exception:
        print(r.text)


# ---------------------------------------------------------------
# SELECT  (activate a catalog model)
# ---------------------------------------------------------------
def cmd_select(args):
    if NeuralEdge:
        try:
            client = NeuralEdge(args.ip)
            data = client.selectModel(args.model_id)
            print(f"[select] ✓ Active model: {data.get('model_id')}")
            print(f"[select]   Backend:      {data.get('backend', '?')}")
            print(f"[select]   Model info:   {data.get('model_info', '?')}")
            return
        except Exception as e:
            print(f"[select] SDK error: {e}")

    import requests
    r = requests.post(
        f"http://{args.ip}/models/select",
        data={"model_id": args.model_id},
        timeout=10,
    )
    print(f"[select] HTTP {r.status_code}")
    try:
        data = r.json()
        if data.get("ok"):
            print(f"[select] ✓ Active: {data.get('model_id')}, backend: {data.get('backend')}")
        else:
            print(f"[select] ✗ {data.get('message')}")
    except Exception:
        print(r.text)


# ---------------------------------------------------------------
# FPGA DESCRIPTOR  (build + upload descriptor JSON)
# ---------------------------------------------------------------
def cmd_fpga_descriptor(args):
    import json

    # ── Resolve labels ──────────────────────────────────────
    labels = []
    if args.labels:
        if Path(args.labels).exists():
            labels = [l.strip() for l in Path(args.labels).read_text().splitlines()
                      if l.strip()]
        else:
            labels = [l.strip() for l in args.labels.split(",") if l.strip()]

    if not labels:
        labels = [str(i) for i in range(args.num_classes)]

    if len(labels) < args.num_classes:
        print(f"[fpga-descriptor] Warning: {len(labels)} labels for "
              f"{args.num_classes} classes — remaining will be '?'.")
    labels = labels[:args.num_classes]

    descriptor = {
        "name":             args.name,
        "input_size":       args.input_size,
        "input_scale":      args.input_scale,
        "input_zero_point": args.input_zero_point,
        "num_classes":      args.num_classes,
        "labels":           labels,
    }
    json_str = json.dumps(descriptor, indent=2)

    if args.out:
        Path(args.out).write_text(json_str)
        print(f"[fpga-descriptor] Saved descriptor → {args.out}")

    print(f"[fpga-descriptor] Descriptor:\n{json_str}")

    if not args.ip:
        if not args.out:
            print("[fpga-descriptor] No --ip and no --out: nothing to do.")
        return

    if NeuralEdge:
        try:
            client = NeuralEdge(args.ip)
            tmp_path = Path("build/tmp_descriptor.json")
            tmp_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path.write_text(json_str)
            data = client.installModel(tmp_path, model_type="descriptor")
            print("[fpga-descriptor] ✓ Descriptor loaded via SDK")
            print(f"[fpga-descriptor]   Backend:    {data.get('backend')}")
            print(f"[fpga-descriptor]   Model info: {data.get('model_info')}")
            return
        except Exception as e:
            print(f"[fpga-descriptor] SDK upload error: {e}")

    import requests
    url = f"http://{args.ip}/upload"
    print(f"[fpga-descriptor] Uploading → {url}")
    r = requests.post(url, data=json_str,
                      headers={"Content-Type": "application/json"})

    print(f"[fpga-descriptor] HTTP {r.status_code}")
    try:
        data = r.json()
        if data.get("ok"):
            print(f"[fpga-descriptor] ✓ {data.get('message')}")
            print(f"[fpga-descriptor]   Backend:    {data.get('backend')}")
            print(f"[fpga-descriptor]   Model info: {data.get('model_info')}")
        else:
            print(f"[fpga-descriptor] ✗ {data.get('message')}")
    except Exception:
        print(r.text)


# ---------------------------------------------------------------
# INFER
# ---------------------------------------------------------------
def cmd_infer(args):
    vals = [float(v.strip()) for v in args.input.split(",")]

    if NeuralEdge:
        try:
            client = NeuralEdge(args.ip)
            data = client.run(vals, dtype="float32")
            backend = data.get("backend", "?")
            lat = data.get("latency_us", 0)
            compat = data.get("compat", {})
            cls = compat.get("class_id", data.get("class_id", 0))
            label = compat.get("label", data.get("label", str(cls)))
            conf = compat.get("confidence", data.get("confidence"))

            print(f"[infer] Backend:    {backend}")
            print(f"[infer] Class:      {cls} ({label})")
            if conf is not None:
                print(f"[infer] Confidence: {conf:.4f}")
            else:
                print(f"[infer] Confidence: — (FPGA backend)")
            print(f"[infer] Latency:    {lat} µs  ({lat/1000:.2f} ms)")
            return
        except Exception as e:
            print(f"[infer] SDK run error: {e}")

    import requests
    import struct
    buf = struct.pack(f"{len(vals)}f", *vals)
    url = f"http://{args.ip}/infer"
    r = requests.post(url, data=buf, headers={"Content-Type": "application/octet-stream"})

    print(f"[infer] HTTP {r.status_code}")
    try:
        data = r.json()
        if data.get("ok"):
            cls     = data.get("class_id")
            backend = data.get("backend", "?")
            lat     = data.get("latency_us")
            conf    = data.get("confidence")
            raw     = data.get("raw_outputs")

            if args.label_map and Path(args.label_map).exists():
                labels = Path(args.label_map).read_text().splitlines()
                label = labels[cls] if cls < len(labels) else str(cls)
            else:
                label = data.get("label") or str(cls)

            print(f"[infer] Backend:    {backend}")
            print(f"[infer] Class:      {cls} ({label})")
            if conf is not None:
                print(f"[infer] Confidence: {conf:.4f}")
            else:
                print(f"[infer] Confidence: — (FPGA backend: class index only)")
            print(f"[infer] Latency:    {lat} µs  ({lat/1000:.2f} ms)")
            if raw is not None:
                print(f"[infer] Raw output: {raw}")
        else:
            print(f"[infer] Error: {data.get('message')}")
    except Exception:
        print(r.text)



# ---------------------------------------------------------------
# VERIFY
# ---------------------------------------------------------------
def cmd_verify(args):
    import requests
    import numpy as np

    # T8: optionally select a catalog model before running verification
    model_id = getattr(args, "model_id", None)
    if model_id:
        print(f"[verify] Selecting model '{model_id}' on device …")
        try:
            r_sel = requests.post(
                f"http://{args.ip}/models/select",
                data={"model_id": model_id},
                timeout=10,
            )
            sel = r_sel.json()
            if sel.get("ok"):
                print(f"[verify] ✓ Selected {model_id} (backend={sel.get('backend')})")
            else:
                print(f"[verify] ✗ Select failed: {sel.get('message')}")
                sys.exit(1)
        except Exception as e:
            print(f"[verify] Select request failed: {e}")
            sys.exit(1)

    def parse_values():
        if args.input_file:
            text = Path(args.input_file).read_text()
        elif args.input:
            text = args.input
        else:
            print("[verify] Provide --input or --input-file")
            sys.exit(1)
        vals = [float(v.strip()) for v in text.replace("\n", ",").split(",")
                if v.strip()]
        if not vals:
            print("[verify] No input values supplied")
            sys.exit(1)
        return vals

    def run_device(vals):
        buf = struct.pack(f"{len(vals)}f", *vals)
        url = f"http://{args.ip}/infer"
        r = requests.post(url, data=buf,
                          headers={"Content-Type": "application/octet-stream"},
                          timeout=args.timeout)
        print(f"[verify] Device HTTP {r.status_code}")
        try:
            data = r.json()
        except Exception:
            print(r.text)
            sys.exit(1)
        if not data.get("ok"):
            print(f"[verify] Device error: {data.get('message')}")
            sys.exit(1)
        return data

    def run_local_tflite(vals):
        model_path = Path(args.model_path)
        if not model_path.exists():
            print(f"[verify] Local model not found: {model_path}")
            sys.exit(1)

        try:
            import tensorflow as tf
            interpreter = tf.lite.Interpreter(model_path=str(model_path))
        except Exception:
            try:
                from tflite_runtime.interpreter import Interpreter
                interpreter = Interpreter(model_path=str(model_path))
            except Exception as exc:
                print("[verify] Missing local TFLite runtime. Install tensorflow "
                      "or tflite-runtime to compare against a reference.")
                print(f"[verify] Import error: {exc}")
                sys.exit(1)

        interpreter.allocate_tensors()
        in_info = interpreter.get_input_details()[0]
        out_info = interpreter.get_output_details()[0]
        input_shape = in_info["shape"]
        expected = int(np.prod(input_shape))
        if len(vals) != expected:
            print(f"[verify] Input length mismatch: got {len(vals)} expected {expected}")
            sys.exit(1)

        x = np.asarray(vals, dtype=np.float32).reshape(input_shape)
        if in_info["dtype"] in (np.int8, np.uint8):
            scale, zero_point = in_info["quantization"]
            if scale == 0:
                scale = 1.0
            q = np.round(x / scale + zero_point)
            info = np.iinfo(in_info["dtype"])
            x = np.clip(q, info.min, info.max).astype(in_info["dtype"])
        else:
            x = x.astype(in_info["dtype"])

        interpreter.set_tensor(in_info["index"], x)
        t0 = time.perf_counter()
        interpreter.invoke()
        latency_ms = (time.perf_counter() - t0) * 1000.0
        y = interpreter.get_tensor(out_info["index"])

        if out_info["dtype"] in (np.int8, np.uint8):
            scale, zero_point = out_info["quantization"]
            y_float = (y.astype(np.float32) - zero_point) * scale
        else:
            y_float = y.astype(np.float32)

        flat = y_float.reshape(-1)
        cls = int(np.argmax(flat))
        return cls, flat, latency_ms

    vals = parse_values()
    dev = run_device(vals)
    ref_cls, ref_out, ref_latency_ms = run_local_tflite(vals)

    dev_cls = int(dev.get("class_id"))
    print(f"[verify] Device backend : {dev.get('backend', '?')}")
    print(f"[verify] Device class   : {dev_cls}")
    print(f"[verify] Local class    : {ref_cls}")
    print(f"[verify] Local latency  : {ref_latency_ms:.2f} ms")

    raw = dev.get("raw_outputs")
    if raw is not None:
        n = min(len(raw), len(ref_out))
        diffs = np.abs(np.asarray(raw[:n], dtype=np.float32) - ref_out[:n])
        print(f"[verify] Max abs diff   : {float(np.max(diffs)):.6g}")
        print(f"[verify] Mean abs diff  : {float(np.mean(diffs)):.6g}")
    else:
        print("[verify] Device returned class-only output; raw tensor diff skipped.")

    if dev_cls == ref_cls:
        print("[verify] ✓ PASS: class matches local TFLite reference")
    else:
        print("[verify] ✗ FAIL: class mismatch")
        sys.exit(2)


# ---------------------------------------------------------------
# STATUS
# ---------------------------------------------------------------
def cmd_status(args):
    import requests
    url = f"http://{args.ip}/status"
    try:
        r = requests.get(url, timeout=5)
        data = r.json()
        ready     = data.get("model_ready", False)
        backend   = data.get("active_backend", "?")
        fpga_link = data.get("fpga_link", False)
        active_id = data.get("active_model_id")
        count     = data.get("model_count")
        print(f"[status] Model ready  : {'✓ yes' if ready else '✗ no'}")
        print(f"[status] Backend      : {backend}")
        if backend in ("fpga", "fpga_offload"):
            print(f"[status] FPGA link    : {'✓ up' if fpga_link else '✗ down'}")
        if active_id:
            print(f"[status] Active model : {active_id}")
        if count is not None:
            print(f"[status] Catalog count: {count}")
        print(f"[status] Model info   : {data.get('model_info', '—')}")
        print(f"[status] Free heap    : {data.get('free_heap', '?')} B")
        print(f"[status] Uptime       : {data.get('uptime_s', '?')} s")
    except Exception as e:
        print(f"[status] Cannot reach {url}: {e}")


# ---------------------------------------------------------------
# CLI
# ---------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(prog="host/host.py",
                                     description="NeuralEdge ESP32 host tool")
    sub = parser.add_subparsers(dest="cmd", required=True)

    # train
    p = sub.add_parser("train", help="Train MLP/CNN on MNIST")
    p.add_argument("--model", choices=["mlp", "cnn"], default="mlp")

    # export
    p = sub.add_parser("export", help="Export trained model to .tflite")
    p.add_argument("--model",    choices=["mlp", "cnn"], default="mlp")
    p.add_argument("--quantize", action="store_true",
                   help="Full-int8 quantization for FPGA offload/TFLite int8")
    p.add_argument("--int8-samples", type=int, default=100,
                   dest="int8_samples",
                   help="Representative MNIST samples for full-int8 calibration")

    # upload
    p = sub.add_parser("upload", help="Upload .tflite to ESP32 (TFLite backend)")
    p.add_argument("--ip",         required=True,   help="ESP32 IP address")
    p.add_argument("--model-path", default="models/model_mlp.tflite",
                   dest="model_path", help="Path to .tflite file")
    p.add_argument("--model-id", default=None, dest="model_id",
                   help="Catalog id to store model under (default: legacy default-tflite)")
    p.add_argument("--labels", default=None,
                   help="Labels file or comma-separated label string to store alongside the model")

    # fpga-descriptor
    p = sub.add_parser("fpga-descriptor",
                       help="Build & upload an FPGA model descriptor JSON")
    p.add_argument("--ip", default=None, help="ESP32 IP address "
                   "(omit with --out to build JSON without a device)")
    p.add_argument("--name", default="fpga-model", help="Model name")
    p.add_argument("--input-size", type=int, required=True,
                   dest="input_size",
                   help="Number of uint8 input bytes the FPGA expects "
                        "(e.g. 784 for 28×28 MNIST)")
    p.add_argument("--input-scale", type=float, default=1.0,
                   dest="input_scale",
                   help="Quantization scale (q = round(x/scale + zero_point)). "
                        "Use 1/255≈0.003922 to map [0,1] floats → [0,255]. "
                        "Default 1.0 = input already in [0,255] range.")
    p.add_argument("--input-zero-point", type=int, default=0,
                   dest="input_zero_point",
                   help="Quantization zero-point offset (default 0)")
    p.add_argument("--num-classes", type=int, required=True,
                   dest="num_classes",
                   help="Number of output classes the FPGA can return")
    p.add_argument("--labels", default=None,
                   help="Class labels: comma-separated string OR path to a "
                        "text file (one label per line). Defaults to 0..N-1.")
    p.add_argument("--out", default=None,
                   help="Optional: also save the descriptor JSON to this file")

    # infer
    p = sub.add_parser("infer", help="Run inference on ESP32")
    p.add_argument("--ip",        required=True,  help="ESP32 IP address")
    p.add_argument("--input",     required=True,
                   help="Comma-separated float32 values (packed as "
                        "little-endian float32 bytes for POST /infer)")
    p.add_argument("--label-map", default=None,   dest="label_map",
                   help="Optional text file with one class label per line "
                        "(overrides the firmware-provided label)")

    # verify
    p = sub.add_parser("verify", help="Compare ESP32 inference against local TFLite")
    p.add_argument("--ip", required=True, help="ESP32 IP address")
    p.add_argument("--model-path", required=True, dest="model_path",
                   help="Local .tflite reference model")
    p.add_argument("--input", default=None,
                   help="Comma-separated float32 values")
    p.add_argument("--input-file", default=None, dest="input_file",
                   help="Text file containing comma/newline-separated float32 values")
    p.add_argument("--timeout", type=float, default=30.0,
                   help="HTTP timeout in seconds")
    p.add_argument("--model-id", default=None, dest="model_id",
                   help="Select this catalog model on the device before running verification")

    # models
    p = sub.add_parser("models", help="List models in the device catalog")
    p.add_argument("--ip", required=True, help="ESP32 IP address")

    # select
    p = sub.add_parser("select", help="Activate a catalog model on the device")
    p.add_argument("--ip",       required=True, help="ESP32 IP address")
    p.add_argument("--model-id", required=True, dest="model_id",
                   help="Catalog model id to activate")

    # status
    p = sub.add_parser("status", help="Check ESP32 model status")
    p.add_argument("--ip", required=True, help="ESP32 IP address")

    args = parser.parse_args()
    dispatch = {
        "train":           cmd_train,
        "export":          cmd_export,
        "upload":          cmd_upload,
        "fpga-descriptor": cmd_fpga_descriptor,
        "infer":           cmd_infer,
        "verify":          cmd_verify,
        "status":          cmd_status,
        "models":          cmd_models,
        "select":          cmd_select,
    }
    dispatch[args.cmd](args)


if __name__ == "__main__":
    main()
