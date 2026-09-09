#!/usr/bin/env python3
"""
tools/export_iris.py — iris-species full-int8 TFLite export + golden table (Stage 1, T4).

Pipeline for the third NPU application model (plan plans/multi_model_npu_stage1.md):

  Architecture: Dense(16, relu) -> Dense(8, relu) -> Dense(3)   on 4 standardized
  sklearn iris features.  Input 4 floats, output 3 classes, full-int8 I/O.

Canonical invocation on a host with TensorFlow available:
    python tools/export_iris.py

It performs, end to end:
  1. Load sklearn iris (150 samples) and split 120-train / 30-test (fixed seed,
     stratified).  Standardize on the TRAIN split only (scale/shift must be
     exactly what the device host will send; those four constants are stored in
     build/iris_preproc.json and printed below).
  2. Train the Keras 4->16->8->3 model on the standardized training rows, and
     evaluate on the held-out test rows.
  3. Full-int8 conversion (calibration on the TRAINING split, int8 I/O),
     written to models/model_iris_int8.tflite.
  4. Emit build/iris_preproc.json  (mean/std of each input feature + labels +
     model size + int8 input/output scale/zero-point).
  5. Emit build/golden_iris.tsv: 150 rows of "<4 standardized floats>\\t<class>"
     where <class> is the top-1 of a host tf.lite.Interpreter run on the SAME
     int8 file that will be uploaded (true golden against the exact artifact).

Offline mode (this machine, no tensorflow): pass --offline to re-derive the
float weights with a self-contained numpy MLP and write the preproc + golden
meta + a float-format golden (float-derived).  The int8 conversion and the
int8-backed golden table still require running the full command on a machine
with TensorFlow (see the T3/T4 note in the plan).  --offline never touches the
canonical int8 artifact path.
"""
import argparse
import json
import os
import sys

import numpy as np

try:
    from sklearn.datasets import load_iris
    from sklearn.model_selection import train_test_split
    HAVE_SKLEARN = True
except Exception:  # pragma: no cover
    HAVE_SKLEARN = False

MODEL_PATH = "models/model_iris_int8.tflite"
PREPROC_PATH = "build/iris_preproc.json"
GOLDEN_PATH = "build/golden_iris.tsv"
GOLDEN_FLOAT_PATH = "build/golden_iris_float.tsv"
N_FEATURES = 4
N_CLASSES = 3
CLASS_NAMES = ["setosa", "versicolor", "virginica"]
SEED = 7  # fixed: reproducible 120/30 stratified split


# --------------------------------------------------------------------------
# Data helpers (numpy/sklearn only; deterministic)
# --------------------------------------------------------------------------
def load_data():
    if not HAVE_SKLEARN:
        print("[iris] sklearn not installed; need sklearn for the iris dataset.")
        sys.exit(1)
    ds = load_iris()
    X = ds.data.astype(np.float32)          # 150 x 4
    y = ds.target.astype(np.int64)          # 0..2
    Xtr, Xte, ytr, yte = train_test_split(
        X, y, test_size=30, random_state=SEED, stratify=y)
    # Standardize on the TRAINING split only.
    mu = Xtr.mean(axis=0).astype(np.float32)
    sd = Xtr.std(axis=0).astype(np.float32)
    sd[sd < 1e-6] = 1.0
    Xtr_s = (Xtr - mu) / sd
    Xte_s = (Xte - mu) / sd
    return Xtr_s, ytr, Xte_s, yte, mu, sd


def onehot(y, n=N_CLASSES):
    out = np.zeros((y.shape[0], n), dtype=np.float32)
    out[np.arange(y.shape[0]), y] = 1.0
    return out


# --------------------------------------------------------------------------
# Keras (TensorFlow) pipeline — full path
# --------------------------------------------------------------------------
def run_keras(Xtr, ytr, Xte, yte, mu, sd):
    import tensorflow as tf  # noqa

    def build_model():
        inp = tf.keras.Input(shape=(N_FEATURES,))
        x = tf.keras.layers.Dense(16, activation="relu")(inp)
        x = tf.keras.layers.Dense(8, activation="relu")(x)
        out = tf.keras.layers.Dense(N_CLASSES)(x)
        return tf.keras.Model(inp, out)

    model = build_model()
    model.compile(
        optimizer=tf.keras.optimizers.Adam(1e-2),
        loss=tf.keras.losses.SparseCategoricalCrossentropy(from_logits=True),
        metrics=["accuracy"])
    model.fit(Xtr, ytr, epochs=300, batch_size=16, verbose=0,
              validation_data=(Xte, yte))
    _, acc = model.evaluate(Xte, yte, verbose=0)
    print(f"[iris] Keras test accuracy (float): {acc*100:.1f}%")

    def representative_dataset():
        for i in range(len(Xtr)):
            yield [Xtr[i:i + 1]]

    saved_dir = "build/saved_model_iris_tmp"
    model.export(saved_dir)
    converter = tf.lite.TFLiteConverter.from_saved_model(saved_dir)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = representative_dataset
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.int8
    converter.inference_output_type = tf.int8
    tflite_model = converter.convert()

    os.makedirs("models", exist_ok=True)
    with open(MODEL_PATH, "wb") as f:
        f.write(tflite_model)
    print(f"[iris] ✓ int8 TFLite -> {MODEL_PATH} ({len(tflite_model)//1024} KB)")

    # int8 I/O quantization params (for the preproc JSON).
    interp = tf.lite.Interpreter(model_path=MODEL_PATH)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]
    in_scale, in_zp = in_det["quantization"]
    out_scale, out_zp = out_det["quantization"]
    print(f"[iris] int8 input  shape {in_det['shape']} scale {in_scale:.6g} zp {in_zp}")
    print(f"[iris] int8 output shape {out_det['shape']} scale {out_scale:.6g} zp {out_zp}")

    # ---- Golden table: host interpreter top-1 on the SAME int8 file -------
    def quantize_row(vals):
        q = np.round(vals / in_scale + in_zp)
        return np.clip(q, -128, 127).astype(np.int8)

    def predict(x_row):
        x = quantize_row(x_row).reshape(1, N_FEATURES)
        interp.set_tensor(in_det["index"], x)
        interp.invoke()
        y = interp.get_tensor(out_det["index"])
        yf = (y.astype(np.float32) - out_zp) * out_scale
        return int(np.argmax(yf))

    rows, acc_golden = [], 0
    Xall = np.vstack([Xtr, Xte])
    yall = np.concatenate([ytr, yte])
    for i in range(Xall.shape[0]):
        pred = predict(Xall[i])
        rows.append((Xall[i], pred))
        acc_golden += (pred == yall[i])
    write_golden(GOLDEN_PATH, rows)
    print(f"[iris] golden_iris.tsv: {len(rows)} rows, "
          f"int8-on-train+test acc {100.0*acc_golden/len(rows):.1f}%")

    meta = {
        "feature_means": mu.tolist(),
        "feature_stds": sd.tolist(),
        "labels": CLASS_NAMES,
        "arch": "4->16->8->3",
        "model_bytes": len(tflite_model),
        "int8_input_scale": float(in_scale),
        "int8_input_zero_point": int(in_zp),
        "int8_output_scale": float(out_scale),
        "int8_output_zero_point": int(out_zp),
        "golden_file": os.path.basename(GOLDEN_PATH),
        "golden_source": "host tf.lite.Interpreter on the uploaded int8 file",
    }
    write_preproc(meta)
    return model


# --------------------------------------------------------------------------
# Offline numpy pipeline (no TensorFlow) — weights + float golden
# --------------------------------------------------------------------------
def run_numpy_mlp(Xtr, ytr, Xte, yte, mu, sd):
    rng = np.random.default_rng(SEED)
    n_in, h1, h2, n_out = N_FEATURES, 16, 8, N_CLASSES
    w1 = (rng.standard_normal((h1, n_in)) * np.sqrt(2.0 / n_in)).astype(np.float32)
    b1 = np.zeros(h1, dtype=np.float32)
    w2 = (rng.standard_normal((h2, h1)) * np.sqrt(2.0 / h1)).astype(np.float32)
    b2 = np.zeros(h2, dtype=np.float32)
    w3 = (rng.standard_normal((n_out, h2)) * np.sqrt(2.0 / h2)).astype(np.float32)
    b3 = np.zeros(n_out, dtype=np.float32)
    lr = 0.05

    def forward(X):
        a1 = np.maximum(0.0, X @ w1.T + b1)
        a2 = np.maximum(0.0, a1 @ w2.T + b2)
        logits = a2 @ w3.T + b3
        return a1, a2, logits

    Ytr = onehot(ytr)
    for epoch in range(1500):
        a1, a2, logits = forward(Xtr)
        probs = np.exp(logits - logits.max(axis=1, keepdims=True))
        probs /= probs.sum(axis=1, keepdims=True)
        d3 = (probs - Ytr) / len(Xtr)
        d2 = (d3 @ w3) * (a2 > 0).astype(np.float32)
        d1 = (d2 @ w2) * (a1 > 0).astype(np.float32)
        w3 -= lr * (d3.T @ a2)
        b3 -= lr * d3.sum(axis=0)
        w2 -= lr * (d2.T @ a1)
        b2 -= lr * d2.sum(axis=0)
        w1 -= lr * (d1.T @ Xtr)
        b1 -= lr * d1.sum(axis=0)

    _, _, tr_logits = forward(Xtr)
    _, _, te_logits = forward(Xte)
    tr_acc = (tr_logits.argmax(1) == ytr).mean()
    te_acc = (te_logits.argmax(1) == yte).mean()
    print(f"[iris] numpy MLP float train acc {tr_acc*100:.1f}%  "
          f"test acc {te_acc*100:.1f}%")

    # Full-dataset (train+test) float golden rows.
    Xall = np.vstack([Xtr, Xte])
    yall = np.concatenate([ytr, yte])
    _, _, all_logits = forward(Xall)
    preds = all_logits.argmax(1)
    rows = [(Xall[i], int(preds[i])) for i in range(Xall.shape[0])]
    write_golden(GOLDEN_FLOAT_PATH, rows)
    acc_golden = (preds == yall).mean()
    print(f"[iris] {os.path.basename(GOLDEN_FLOAT_PATH)}: {len(rows)} rows, "
          f"float acc {100.0*acc_golden:.1f}%")

    meta = {
        "feature_means": mu.tolist(),
        "feature_stds": sd.tolist(),
        "labels": CLASS_NAMES,
        "arch": "4->16->8->3",
        "model_bytes": None,
        "note": ("offline float-provenance golden; int8 artifact + int8 golden "
                 "require TensorFlow (see plan T4)"),
        "weights_saved": "build/iris_weights.npz",
        "weights_shape_w1": list(w1.shape),
        "weights_shape_w2": list(w2.shape),
        "weights_shape_w3": list(w3.shape),
    }
    os.makedirs("build", exist_ok=True)
    np.savez_compressed("build/iris_weights.npz",
                        w1=w1, b1=b1, w2=w2, b2=b2, w3=w3, b3=b3)
    write_preproc(meta)
    print("[iris] offline float weights -> build/iris_weights.npz")
    return None


# --------------------------------------------------------------------------
# Writers
# --------------------------------------------------------------------------
def write_golden(path, rows):
    os.makedirs("build", exist_ok=True)
    with open(path, "w") as f:
        for row, cls in rows:
            vals = " ".join(f"{v:.8g}" for v in row)
            f.write(f"{vals}\t{cls}\n")
    print(f"[iris] golden -> {path}")


def write_preproc(meta):
    os.makedirs("build", exist_ok=True)
    with open(PREPROC_PATH, "w") as f:
        json.dump(meta, f, indent=2)
    print(f"[iris] preproc -> {PREPROC_PATH}")
    means = ", ".join(f"{v:.4f}" for v in meta["feature_means"])
    stds = ", ".join(f"{v:.4f}" for v in meta["feature_stds"])
    print(f"[iris] standardization  mean=[{means}]  std=[{stds}]")


def run_sklearn_check(Xtr, ytr, Xte, yte):
    """Pure-sklearn cross-check used in offline mode (no TensorFlow needed).

    Reports a float accuracy reference so the offline float golden can be
    sanity-checked against an independent estimator. The real golden must be
    produced against the int8 artifact (requires TF) as the plan specifies.
    """
    from sklearn.neural_network import MLPClassifier
    clf = MLPClassifier(hidden_layer_sizes=(16, 8), max_iter=1000,
                        random_state=SEED)
    clf.fit(Xtr, ytr)
    acc = clf.score(Xte, yte)
    print(f"[iris] sklearn MLP float test acc (cross-check): {100.0*acc:.1f}%")


def write_labels_file():
    """Write the models/iris-species.labels.txt sidecar (one label per line).

    Mirrors the T2 model_store on-device convention (one label per line, blank
    line terminates) so the host upload path can push the same file.
    """
    os.makedirs("models", exist_ok=True)
    with open("models/iris-species.labels.txt", "w") as f:
        f.write("\n".join(CLASS_NAMES) + "\n")
    print(f"[iris] labels -> models/iris-species.labels.txt "
          f"({len(CLASS_NAMES)} classes)")


def main():
    ap = argparse.ArgumentParser(description="Export iris-species int8 TFLite + golden.")
    ap.add_argument("--offline", action="store_true",
                    help="Run without TensorFlow: train a numpy float MLP and write "
                         "float-provenance golden + preproc. Does not produce the "
                         "int8 artifact.")
    args = ap.parse_args()

    Xtr, ytr, Xte, yte, mu, sd = load_data()
    if args.offline:
        run_numpy_mlp(Xtr, ytr, Xte, yte, mu, sd)
        run_sklearn_check(Xtr, ytr, Xte, yte)
        write_labels_file()
        return

    try:
        import tensorflow as tf  # noqa
    except Exception as exc:
        print("[iris] TensorFlow not available; use --offline on this machine "
              "or run the full path on a host with TensorFlow.")
        print(f"[iris] Import error: {exc}")
        sys.exit(2)

    write_labels_file()
    run_keras(Xtr, ytr, Xte, yte, mu, sd)


if __name__ == "__main__":
    main()
