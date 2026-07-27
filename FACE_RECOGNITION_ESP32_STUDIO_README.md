# Face Recognition on ESP32 with NeuralEdge Studio

This README explains the complete workflow for building a face-recognition model, training it in NeuralEdge Studio, exporting it as an INT8 TensorFlow Lite model, uploading it to an ESP32 from NeuralEdge Studio, and testing inference.

The workflow is designed for an ESP32 or ESP32-S3 camera project. For best results, use ESP32-S3 with PSRAM. A regular ESP32 can run the firmware upload/server flow, but face recognition with camera input is memory constrained.

---

## 1. What You Will Build

You will create a face-recognition classifier that answers:

```text
Input image from camera -> embedding/classifier model -> known person name or unknown
```

This guide uses a compact transfer-learning classifier:

1. Collect face images for each person.
2. Train a small CNN classifier in Python/NeuralEdge Studio.
3. Export the model to `.tflite` and INT8 quantize it.
4. Import the model in NeuralEdge Studio.
5. Build and flash ESP32 firmware from Studio.
6. Upload the model from Studio.
7. Run live face-recognition inference from the ESP32 camera.

---

## 2. Hardware Required

| Item | Recommended |
|------|-------------|
| MCU board | ESP32-S3-CAM, ESP32-S3-EYE, or AI Thinker ESP32-CAM |
| Camera | OV2640 camera module |
| USB cable | Data-capable cable |
| Optional accelerator | NeuralEdge FPGA accelerator if your project uses FPGA offload |
| Host computer | Linux, macOS, or Windows |

> If using AI Thinker ESP32-CAM, you usually need an FTDI USB-to-serial adapter and must hold `GPIO0` low while flashing.

---

## 3. Dataset Folder Layout

Create this folder structure in your NeuralEdge project:

```text
face_project/
  dataset/
    train/
      atharv/
        img001.jpg
        img002.jpg
      person2/
        img001.jpg
        img002.jpg
      unknown/
        img001.jpg
    val/
      atharv/
        img101.jpg
      person2/
        img101.jpg
      unknown/
        img101.jpg
  scripts/
    train_face_model.py
    make_labels.py
  firmware/
    platformio.ini
    src/main.cpp
    include/app_config.h
  models/
```

Rules:

- Use one folder per person.
- Add an `unknown` class with faces/backgrounds that are not enrolled people.
- Capture at least 50-200 images per person.
- Use different lighting, distance, angles, and expressions.
- Keep validation images separate from training images.

---

## 4. Start NeuralEdge Studio

From this repository root:

```bash
cd studio
npm run install:all
npm run dev
```

Open Studio at:

```text
http://localhost:5173
```

In Studio:

1. Click **New Project**.
2. Choose **Blank** or **Image Classification** template.
3. Select your board, for example **ESP32-S3** or **ESP32 DevKit**.
4. Name it `face_project`.
5. Open the integrated terminal.

---

## 5. Install Training Dependencies

In the NeuralEdge Studio terminal, from your project root:

```bash
python -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install tensorflow numpy pillow scikit-learn opencv-python
```

For Windows PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install tensorflow numpy pillow scikit-learn opencv-python
```

---

## 6. Create `scripts/make_labels.py`

Create `scripts/make_labels.py` with this code:

```python
#!/usr/bin/env python3
from pathlib import Path
import json

DATASET_DIR = Path("dataset/train")
OUT_LABELS_TXT = Path("models/labels.txt")
OUT_LABELS_JSON = Path("models/labels.json")

classes = sorted([p.name for p in DATASET_DIR.iterdir() if p.is_dir()])
if not classes:
    raise SystemExit("No class folders found in dataset/train")

Path("models").mkdir(parents=True, exist_ok=True)
OUT_LABELS_TXT.write_text("\n".join(classes) + "\n", encoding="utf-8")
OUT_LABELS_JSON.write_text(json.dumps({"labels": classes}, indent=2), encoding="utf-8")

print("Labels:")
for i, name in enumerate(classes):
    print(f"  {i}: {name}")
print(f"Wrote {OUT_LABELS_TXT}")
print(f"Wrote {OUT_LABELS_JSON}")
```

Run it:

```bash
python scripts/make_labels.py
```

---

## 7. Create `scripts/train_face_model.py`

Create `scripts/train_face_model.py` with this complete training, validation, and INT8 export code:

```python
#!/usr/bin/env python3
import argparse
import json
from pathlib import Path

import numpy as np
import tensorflow as tf

IMG_SIZE = 96
BATCH_SIZE = 16
SEED = 42


def build_model(num_classes: int) -> tf.keras.Model:
    inputs = tf.keras.Input(shape=(IMG_SIZE, IMG_SIZE, 3), name="image")

    x = tf.keras.layers.Rescaling(1.0 / 255.0)(inputs)

    x = tf.keras.layers.Conv2D(16, 3, padding="same", activation="relu")(x)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.MaxPooling2D()(x)

    x = tf.keras.layers.Conv2D(32, 3, padding="same", activation="relu")(x)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.MaxPooling2D()(x)

    x = tf.keras.layers.Conv2D(64, 3, padding="same", activation="relu")(x)
    x = tf.keras.layers.BatchNormalization()(x)
    x = tf.keras.layers.MaxPooling2D()(x)

    x = tf.keras.layers.Conv2D(96, 3, padding="same", activation="relu")(x)
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(0.25)(x)

    outputs = tf.keras.layers.Dense(num_classes, activation="softmax", name="scores")(x)
    return tf.keras.Model(inputs, outputs, name="neuraledge_face_recognition")


def load_datasets(dataset_dir: Path):
    train_dir = dataset_dir / "train"
    val_dir = dataset_dir / "val"

    if not train_dir.exists():
        raise SystemExit(f"Missing {train_dir}")
    if not val_dir.exists():
        raise SystemExit(f"Missing {val_dir}")

    train_ds = tf.keras.utils.image_dataset_from_directory(
        train_dir,
        image_size=(IMG_SIZE, IMG_SIZE),
        batch_size=BATCH_SIZE,
        label_mode="categorical",
        shuffle=True,
        seed=SEED,
    )

    val_ds = tf.keras.utils.image_dataset_from_directory(
        val_dir,
        image_size=(IMG_SIZE, IMG_SIZE),
        batch_size=BATCH_SIZE,
        label_mode="categorical",
        shuffle=False,
    )

    labels = train_ds.class_names

    augment = tf.keras.Sequential(
        [
            tf.keras.layers.RandomFlip("horizontal"),
            tf.keras.layers.RandomRotation(0.05),
            tf.keras.layers.RandomZoom(0.10),
            tf.keras.layers.RandomContrast(0.15),
        ],
        name="augmentation",
    )

    train_ds = train_ds.map(lambda x, y: (augment(x, training=True), y), num_parallel_calls=tf.data.AUTOTUNE)
    train_ds = train_ds.prefetch(tf.data.AUTOTUNE)
    val_ds = val_ds.prefetch(tf.data.AUTOTUNE)

    return train_ds, val_ds, labels


def representative_dataset(dataset_dir: Path):
    sample_dir = dataset_dir / "train"
    image_paths = list(sample_dir.glob("*/*.jpg")) + list(sample_dir.glob("*/*.jpeg")) + list(sample_dir.glob("*/*.png"))
    image_paths = image_paths[:200]

    for path in image_paths:
        img = tf.keras.utils.load_img(path, target_size=(IMG_SIZE, IMG_SIZE))
        arr = tf.keras.utils.img_to_array(img).astype(np.float32)
        arr = np.expand_dims(arr, axis=0)
        yield [arr]


def export_float_tflite(model: tf.keras.Model, out_path: Path):
    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    tflite = converter.convert()
    out_path.write_bytes(tflite)
    print(f"Wrote float TFLite: {out_path} ({len(tflite)} bytes)")


def export_int8_tflite(model: tf.keras.Model, dataset_dir: Path, out_path: Path):
    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.optimizations = [tf.lite.Optimize.DEFAULT]
    converter.representative_dataset = lambda: representative_dataset(dataset_dir)
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    converter.inference_input_type = tf.uint8
    converter.inference_output_type = tf.uint8
    tflite = converter.convert()
    out_path.write_bytes(tflite)
    print(f"Wrote INT8 TFLite: {out_path} ({len(tflite)} bytes)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default="dataset", help="Dataset root containing train/ and val/")
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--out", default="models")
    args = parser.parse_args()

    dataset_dir = Path(args.dataset)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    train_ds, val_ds, labels = load_datasets(dataset_dir)
    print("Labels:", labels)

    (out_dir / "labels.txt").write_text("\n".join(labels) + "\n", encoding="utf-8")
    (out_dir / "labels.json").write_text(json.dumps({"labels": labels}, indent=2), encoding="utf-8")

    model = build_model(num_classes=len(labels))
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
        loss="categorical_crossentropy",
        metrics=["accuracy"],
    )

    callbacks = [
        tf.keras.callbacks.ModelCheckpoint(
            out_dir / "face_model.keras",
            monitor="val_accuracy",
            save_best_only=True,
        ),
        tf.keras.callbacks.EarlyStopping(
            monitor="val_accuracy",
            patience=8,
            restore_best_weights=True,
        ),
        tf.keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss",
            factor=0.5,
            patience=3,
        ),
    ]

    model.fit(train_ds, validation_data=val_ds, epochs=args.epochs, callbacks=callbacks)

    print("Evaluating best model...")
    loss, acc = model.evaluate(val_ds)
    print(f"Validation accuracy: {acc * 100:.2f}%")

    model.save(out_dir / "face_model_savedmodel")
    export_float_tflite(model, out_dir / "face_model_float32.tflite")
    export_int8_tflite(model, dataset_dir, out_dir / "face_model_int8.tflite")

    print("Done.")
    print(f"Import this model in NeuralEdge Studio: {out_dir / 'face_model_int8.tflite'}")


if __name__ == "__main__":
    main()
```

Train the model:

```bash
python scripts/train_face_model.py --dataset dataset --epochs 30 --out models
```

Expected output files:

```text
models/face_model.keras
models/face_model_savedmodel/
models/face_model_float32.tflite
models/face_model_int8.tflite
models/labels.txt
models/labels.json
```

---

## 8. Test the TFLite Model on Your Computer

Create `scripts/test_face_tflite.py`:

```python
#!/usr/bin/env python3
import argparse
from pathlib import Path

import numpy as np
import tensorflow as tf
from PIL import Image

IMG_SIZE = 96


def load_labels(path: Path):
    return [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="models/face_model_int8.tflite")
    parser.add_argument("--labels", default="models/labels.txt")
    parser.add_argument("--image", required=True)
    args = parser.parse_args()

    labels = load_labels(Path(args.labels))
    interpreter = tf.lite.Interpreter(model_path=args.model)
    interpreter.allocate_tensors()

    input_details = interpreter.get_input_details()[0]
    output_details = interpreter.get_output_details()[0]

    img = Image.open(args.image).convert("RGB").resize((IMG_SIZE, IMG_SIZE))
    x = np.asarray(img, dtype=np.float32)[None, ...]

    if input_details["dtype"] == np.uint8:
        scale, zero_point = input_details["quantization"]
        x = np.clip(np.round(x / scale + zero_point), 0, 255).astype(np.uint8)
    else:
        x = x.astype(np.float32)

    interpreter.set_tensor(input_details["index"], x)
    interpreter.invoke()
    y = interpreter.get_tensor(output_details["index"])[0]

    if output_details["dtype"] == np.uint8:
        scale, zero_point = output_details["quantization"]
        y = (y.astype(np.float32) - zero_point) * scale

    idx = int(np.argmax(y))
    print(f"Prediction: {labels[idx]} confidence={float(y[idx]):.3f}")
    print("All scores:")
    for label, score in zip(labels, y):
        print(f"  {label}: {float(score):.3f}")


if __name__ == "__main__":
    main()
```

Run:

```bash
python scripts/test_face_tflite.py --image dataset/val/atharv/img101.jpg
```

---

## 9. Import the Model in NeuralEdge Studio

In Studio:

1. Open the **AI Models** panel.
2. Click **Import**.
3. Select `models/face_model_int8.tflite`.
4. Confirm the input tensor is `1 x 96 x 96 x 3`.
5. Confirm the output tensor has one score per label.
6. Select **INT8** optimization.
7. Click **Compile** if Studio requests compilation.
8. Keep `models/labels.txt` in the project so firmware/host tools can decode predictions.

---

## 10. ESP32 Firmware Project Files

Use these files in your Studio-created ESP32 project.

### 10.1 `firmware/platformio.ini`

For ESP32-S3 camera boards:

```ini
[platformio]
src_dir = src
include_dir = include

[env:esp32s3]
platform = espressif32
board = esp32-s3-devkitc-1
framework = arduino
monitor_speed = 115200
upload_speed = 921600
board_build.filesystem = littlefs
board_build.partitions = huge_app.csv
build_flags =
    -DCORE_DEBUG_LEVEL=1
    -DBOARD_HAS_PSRAM
    -DCAMERA_MODEL_ESP32S3
lib_deps =
    bblanchon/ArduinoJson @ ^7.3.1
```

For AI Thinker ESP32-CAM:

```ini
[platformio]
src_dir = src
include_dir = include

[env:esp32cam]
platform = espressif32
board = esp32cam
framework = arduino
monitor_speed = 115200
upload_speed = 115200
board_build.filesystem = littlefs
board_build.partitions = huge_app.csv
build_flags =
    -DCORE_DEBUG_LEVEL=1
    -DCAMERA_MODEL_AI_THINKER
lib_deps =
    bblanchon/ArduinoJson @ ^7.3.1
```

If you use the existing NeuralEdge firmware from this repository, keep its HTTP server/runtime files and only add camera capture/inference logic to `src/main.cpp`.

### 10.2 `firmware/include/app_config.h`

```cpp
#pragma once

#define WIFI_SSID       "YourWiFiName"
#define WIFI_PASSWORD   "YourWiFiPassword"
#define WIFI_TIMEOUT_MS 30000

#define AP_SSID         "NeuralEdge-Face"
#define AP_PASSWORD     "neuralEdge123"

#define MODEL_PATH      "/face_model_int8.tflite"
#define LABELS_PATH     "/labels.txt"

#define FACE_IMG_W      96
#define FACE_IMG_H      96
#define CONF_THRESHOLD  0.70f
```

### 10.3 `firmware/src/main.cpp`

This firmware connects Wi-Fi, starts the camera, loads a model from LittleFS, captures frames, resizes them to `96 x 96`, runs inference, and prints the recognized person.

> The exact `run_tflite_model()` body depends on your NeuralEdge runtime. If you are using this repository runtime, connect this function to `runtime_manager_load_model()` and the `/infer` path already implemented by the firmware runtime. The code below keeps the camera and application flow complete and clearly marks the runtime adapter section.

```cpp
#include <Arduino.h>
#include <WiFi.h>
#include <LittleFS.h>
#include "esp_camera.h"
#include "app_config.h"

// If using this repository's NeuralEdge runtime, include these:
// #include "ne_runtime/runtime_manager.h"
// #include "http_server.h"

#if defined(CAMERA_MODEL_AI_THINKER)
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22
#elif defined(CAMERA_MODEL_ESP32S3)
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM     15
#define SIOD_GPIO_NUM      4
#define SIOC_GPIO_NUM      5
#define Y2_GPIO_NUM       11
#define Y3_GPIO_NUM        9
#define Y4_GPIO_NUM        8
#define Y5_GPIO_NUM       10
#define Y6_GPIO_NUM       12
#define Y7_GPIO_NUM       18
#define Y8_GPIO_NUM       17
#define Y9_GPIO_NUM       16
#define VSYNC_GPIO_NUM     6
#define HREF_GPIO_NUM      7
#define PCLK_GPIO_NUM     13
#else
#error "Define CAMERA_MODEL_AI_THINKER or CAMERA_MODEL_ESP32S3 in platformio.ini"
#endif

static String labels[32];
static int label_count = 0;
static uint8_t input_rgb[FACE_IMG_W * FACE_IMG_H * 3];

static bool wifi_connect() {
    Serial.printf("[WiFi] Connecting to %s", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED) {
        if (millis() - start > WIFI_TIMEOUT_MS) {
            Serial.println("\n[WiFi] Timeout. Starting AP mode.");
            WiFi.mode(WIFI_AP);
            WiFi.softAP(AP_SSID, AP_PASSWORD);
            Serial.printf("[WiFi] AP IP: %s\n", WiFi.softAPIP().toString().c_str());
            return false;
        }
        delay(500);
        Serial.print('.');
    }

    Serial.printf("\n[WiFi] Connected. IP: %s\n", WiFi.localIP().toString().c_str());
    return true;
}

static bool camera_init() {
    camera_config_t config;
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = Y2_GPIO_NUM;
    config.pin_d1 = Y3_GPIO_NUM;
    config.pin_d2 = Y4_GPIO_NUM;
    config.pin_d3 = Y5_GPIO_NUM;
    config.pin_d4 = Y6_GPIO_NUM;
    config.pin_d5 = Y7_GPIO_NUM;
    config.pin_d6 = Y8_GPIO_NUM;
    config.pin_d7 = Y9_GPIO_NUM;
    config.pin_xclk = XCLK_GPIO_NUM;
    config.pin_pclk = PCLK_GPIO_NUM;
    config.pin_vsync = VSYNC_GPIO_NUM;
    config.pin_href = HREF_GPIO_NUM;
    config.pin_sccb_sda = SIOD_GPIO_NUM;
    config.pin_sccb_scl = SIOC_GPIO_NUM;
    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_RGB565;
    config.frame_size = FRAMESIZE_QQVGA; // 160 x 120
    config.jpeg_quality = 12;
    config.fb_count = 1;
    config.fb_location = CAMERA_FB_IN_PSRAM;
    config.grab_mode = CAMERA_GRAB_LATEST;

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        Serial.printf("[CAM] Init failed: 0x%x\n", err);
        return false;
    }

    sensor_t *sensor = esp_camera_sensor_get();
    if (sensor) {
        sensor->set_brightness(sensor, 0);
        sensor->set_contrast(sensor, 1);
        sensor->set_saturation(sensor, 0);
        sensor->set_framesize(sensor, FRAMESIZE_QQVGA);
    }

    Serial.println("[CAM] Ready");
    return true;
}

static bool load_labels() {
    File f = LittleFS.open(LABELS_PATH, "r");
    if (!f) {
        Serial.printf("[LABELS] Missing %s\n", LABELS_PATH);
        return false;
    }

    label_count = 0;
    while (f.available() && label_count < 32) {
        String line = f.readStringUntil('\n');
        line.trim();
        if (line.length() > 0) {
            labels[label_count++] = line;
        }
    }

    Serial.printf("[LABELS] Loaded %d labels\n", label_count);
    return label_count > 0;
}

static void rgb565_to_resized_rgb888(camera_fb_t *fb, uint8_t *out) {
    const int src_w = fb->width;
    const int src_h = fb->height;
    const uint16_t *src = reinterpret_cast<const uint16_t *>(fb->buf);

    for (int y = 0; y < FACE_IMG_H; ++y) {
        int sy = y * src_h / FACE_IMG_H;
        for (int x = 0; x < FACE_IMG_W; ++x) {
            int sx = x * src_w / FACE_IMG_W;
            uint16_t p = src[sy * src_w + sx];

            uint8_t r = ((p >> 11) & 0x1F) << 3;
            uint8_t g = ((p >> 5) & 0x3F) << 2;
            uint8_t b = (p & 0x1F) << 3;

            int dst = (y * FACE_IMG_W + x) * 3;
            out[dst + 0] = r;
            out[dst + 1] = g;
            out[dst + 2] = b;
        }
    }
}

struct InferenceResult {
    int class_index;
    float confidence;
};

static bool load_model_runtime() {
    if (!LittleFS.exists(MODEL_PATH)) {
        Serial.printf("[MODEL] Missing %s. Upload it from NeuralEdge Studio.\n", MODEL_PATH);
        return false;
    }

    // NeuralEdge runtime adapter:
    // 1. For this repository firmware, call runtime_manager_init() in setup.
    // 2. Then call runtime_manager_load_model(MODEL_PATH).
    // 3. Replace run_tflite_model() below with your runtime inference call.
    //
    // Example when using repository runtime:
    // runtime_manager_init();
    // return runtime_manager_load_model(MODEL_PATH);

    Serial.printf("[MODEL] Found %s\n", MODEL_PATH);
    return true;
}

static InferenceResult run_tflite_model(const uint8_t *rgb, size_t len) {
    (void)rgb;
    (void)len;

    // Replace this stub with NeuralEdge runtime inference.
    // Expected input: uint8 RGB tensor shaped [1, 96, 96, 3].
    // Expected output: probabilities for labels.txt classes.
    // Return the argmax class and confidence.
    InferenceResult result;
    result.class_index = -1;
    result.confidence = 0.0f;
    return result;
}

void setup() {
    Serial.begin(115200);
    delay(300);
    Serial.println("\n=== NeuralEdge ESP32 Face Recognition ===");

    if (!LittleFS.begin(true)) {
        Serial.println("[FS] LittleFS mount failed");
        while (true) delay(1000);
    }
    Serial.println("[FS] LittleFS mounted");

    wifi_connect();

    // If using this repository's HTTP upload API, start it here:
    // http_server_start();

    load_labels();
    load_model_runtime();

    if (!camera_init()) {
        while (true) delay(1000);
    }

    Serial.println("[APP] Ready");
}

void loop() {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
        Serial.println("[CAM] Capture failed");
        delay(1000);
        return;
    }

    rgb565_to_resized_rgb888(fb, input_rgb);
    esp_camera_fb_return(fb);

    InferenceResult result = run_tflite_model(input_rgb, sizeof(input_rgb));

    if (result.class_index >= 0 && result.class_index < label_count && result.confidence >= CONF_THRESHOLD) {
        Serial.printf("[FACE] %s confidence=%.2f\n", labels[result.class_index].c_str(), result.confidence);
    } else {
        Serial.printf("[FACE] unknown confidence=%.2f\n", result.confidence);
    }

    delay(500);
}
```

---

## 11. Upload the Model and Labels from NeuralEdge Studio

### Option A: Studio UI upload

1. Connect the ESP32 by USB.
2. Open **Devices** panel.
3. Click **Scan**.
4. Select the ESP32 serial port.
5. Click **Connect**.
6. Open **AI Models** panel.
7. Select `models/face_model_int8.tflite`.
8. Click **Upload Model**.
9. Add `models/labels.txt` to the filesystem upload if your Studio project supports data files.
10. Click **Deploy**.

The deploy pipeline should run:

```text
Build firmware -> Upload filesystem/model -> Flash ESP32 -> Verify -> Serial monitor
```

### Option B: PlatformIO upload from Studio terminal

If you use LittleFS data upload, create:

```text
firmware/data/face_model_int8.tflite
firmware/data/labels.txt
```

Then run:

```bash
cp models/face_model_int8.tflite firmware/data/face_model_int8.tflite
cp models/labels.txt firmware/data/labels.txt
cd firmware
pio run --target uploadfs
pio run --target upload
pio device monitor
```

### Option C: Upload to existing NeuralEdge HTTP firmware

If you are using this repository's existing Wi-Fi firmware, set Wi-Fi credentials in `firmware/include/ne_platform/network_config.h`, flash it, read the ESP32 IP from serial, then upload the model by HTTP.

Example:

```bash
cd firmware
pio run --target upload
pio device monitor
```

In another Studio terminal:

```bash
python host/host.py upload --ip 192.168.1.42 --model-path models/face_model_int8.tflite
```

---

## 12. Serial Monitor Expected Output

After flashing and uploading, open the Serial Monitor:

```bash
pio device monitor --baud 115200
```

Expected output:

```text
=== NeuralEdge ESP32 Face Recognition ===
[FS] LittleFS mounted
[WiFi] Connected. IP: 192.168.1.42
[LABELS] Loaded 3 labels
[MODEL] Found /face_model_int8.tflite
[CAM] Ready
[APP] Ready
[FACE] atharv confidence=0.91
[FACE] atharv confidence=0.89
[FACE] unknown confidence=0.44
```

---

## 13. Inference API Test from Host

If the firmware exposes NeuralEdge `/infer`, you can send one resized RGB image from your computer.

Create `scripts/send_face_infer.py`:

```python
#!/usr/bin/env python3
import argparse
from pathlib import Path

import numpy as np
import requests
from PIL import Image

IMG_SIZE = 96


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ip", required=True)
    parser.add_argument("--image", required=True)
    parser.add_argument("--labels", default="models/labels.txt")
    args = parser.parse_args()

    labels = [x.strip() for x in Path(args.labels).read_text(encoding="utf-8").splitlines() if x.strip()]

    img = Image.open(args.image).convert("RGB").resize((IMG_SIZE, IMG_SIZE))
    arr = np.asarray(img, dtype=np.float32)

    url = f"http://{args.ip}/infer"
    response = requests.post(url, data=arr.astype("float32").tobytes(), timeout=10)
    response.raise_for_status()

    print(response.text)
    try:
        data = response.json()
        idx = int(data.get("class", data.get("class_index", -1)))
        confidence = float(data.get("confidence", 0.0))
        if 0 <= idx < len(labels):
            print(f"Prediction: {labels[idx]} confidence={confidence:.3f}")
    except Exception:
        pass


if __name__ == "__main__":
    main()
```

Run:

```bash
python scripts/send_face_infer.py --ip 192.168.1.42 --image dataset/val/atharv/img101.jpg
```

---

## 14. Face Detection vs Face Recognition

This README trains a classifier that assumes the camera image mostly contains one face. For a production system, use two stages:

1. **Face detection**: find and crop the face.
2. **Face recognition**: classify the cropped face.

On ESP32, the easiest practical approach is:

- Place the face centered in the camera view.
- Train with images that match the camera framing.
- Optionally crop the center square before resizing to `96 x 96`.

For better accuracy, preprocess training images with OpenCV face detection and save cropped faces into the dataset folders.

---

## 15. Optional OpenCV Face Crop Script

Create `scripts/crop_faces.py`:

```python
#!/usr/bin/env python3
import argparse
from pathlib import Path

import cv2


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    inp = Path(args.input)
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)

    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    detector = cv2.CascadeClassifier(cascade_path)

    for img_path in list(inp.glob("**/*.jpg")) + list(inp.glob("**/*.jpeg")) + list(inp.glob("**/*.png")):
        img = cv2.imread(str(img_path))
        if img is None:
            continue

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        faces = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40))
        if len(faces) == 0:
            continue

        x, y, w, h = max(faces, key=lambda r: r[2] * r[3])
        pad = int(0.20 * max(w, h))
        x0 = max(0, x - pad)
        y0 = max(0, y - pad)
        x1 = min(img.shape[1], x + w + pad)
        y1 = min(img.shape[0], y + h + pad)

        crop = img[y0:y1, x0:x1]
        rel = img_path.relative_to(inp)
        dst = out / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(dst), crop)
        print(dst)


if __name__ == "__main__":
    main()
```

Run:

```bash
python scripts/crop_faces.py --input raw_dataset --output dataset/train
```

Then manually split some cropped images into `dataset/val`.

---

## 16. Troubleshooting

### Model accuracy is poor

- Add more images per person.
- Add an `unknown` class.
- Capture images from the same camera used on the ESP32.
- Make sure train and validation folders do not contain duplicate images.
- Increase `--epochs` to 50.

### ESP32 runs out of memory

- Use ESP32-S3 with PSRAM.
- Reduce `IMG_SIZE` from `96` to `64` in the Python and firmware code.
- Use fewer convolution filters.
- Make sure the model is INT8.

### Camera does not start

- Check the selected camera model macro in `platformio.ini`.
- Check pin mapping for your exact board.
- Use a stable USB power source.
- For AI Thinker ESP32-CAM, disconnect `GPIO0` from GND after flashing and reset the board.

### Studio cannot find the ESP32

- Install CP210x or CH340 USB serial drivers.
- Close other serial monitors.
- Press reset on the board.
- Try lower `upload_speed = 115200`.

### Upload succeeds but model is missing

- Confirm `MODEL_PATH` matches the uploaded filename.
- If using LittleFS, run `pio run --target uploadfs` before flashing.
- If using HTTP upload, check the ESP32 IP address in Serial Monitor.

---

## 17. Quick Commands

```bash
# Start Studio
cd studio
npm run install:all
npm run dev

# Create labels
python scripts/make_labels.py

# Train and export INT8 model
python scripts/train_face_model.py --dataset dataset --epochs 30 --out models

# Test locally
python scripts/test_face_tflite.py --image dataset/val/atharv/img101.jpg

# Copy model and labels for LittleFS upload
mkdir -p firmware/data
cp models/face_model_int8.tflite firmware/data/face_model_int8.tflite
cp models/labels.txt firmware/data/labels.txt

# Flash from Studio terminal
cd firmware
pio run --target uploadfs
pio run --target upload
pio device monitor
```

---

## 18. Recommended Studio Workflow Summary

1. Create a new ESP32 camera project in NeuralEdge Studio.
2. Add face images into `dataset/train` and `dataset/val`.
3. Run `python scripts/make_labels.py`.
4. Run `python scripts/train_face_model.py --dataset dataset --epochs 30 --out models`.
5. Import `models/face_model_int8.tflite` in the **AI Models** panel.
6. Put `face_model_int8.tflite` and `labels.txt` into the firmware filesystem or upload them with Studio.
7. Build and flash the firmware with **Deploy**.
8. Open Serial Monitor and read `[FACE] <name> confidence=<score>`.
