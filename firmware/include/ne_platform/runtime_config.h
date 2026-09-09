#pragma once

// TFLite Micro Tensor Arena & Runtime Settings
// Face CNNs need substantially more arena than MNIST/thermal examples.
// Prefer ESP32-S3/ESP32-CAM boards with PSRAM for this firmware.
// Allow the PlatformIO build flags (-DTENSOR_ARENA_SIZE=...) to win so
// no-PSRAM esp32dev boards can override the large face-CNN arena default.
#ifndef TENSOR_ARENA_SIZE
#define TENSOR_ARENA_SIZE (384 * 1024)   // 384 KB
#endif

// Backend toggles
// ESP32 DevKit builds can disable the local TFLite fallback to stay within
// internal DRAM; camera/PSRAM targets keep it enabled by default.
#if !defined(ESP32_DISABLE_TFLITE)
#define ESP32_ENABLE_TFLITE
#endif

// Face recognition runtime settings
#define FACE_IMG_W             96
#define FACE_IMG_H             96
#define FACE_CONF_THRESHOLD    0.70f
#define FACE_INFER_INTERVAL_MS 1500
#define FACE_MAX_LABELS        32
#define FACE_LABEL_LEN         24
