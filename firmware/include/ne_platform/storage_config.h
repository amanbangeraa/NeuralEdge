#pragma once

// Storage Paths and Limits
// Keep MODEL_PATH compatible with the existing HTTP uploader.
#define MODEL_PATH            "/model.tflite"
#define LABELS_PATH           "/labels.txt"
#define MODEL_MAX_BYTES       (2 * 1024 * 1024)

#define DESCRIPTOR_PATH       "/model.json"
#define DESCRIPTOR_MAX_LABELS 16
#define DESCRIPTOR_LABEL_LEN  24
#define DESCRIPTOR_MAX_BYTES  2048

// -----------------------------------------------------------
// Multi-model catalog (Stage 1)
// -----------------------------------------------------------
// Each model is stored under /models/<id>.tflite with an optional
// /models/<id>.labels.txt (one label per line). /models/catalog.json
// tracks every stored model plus which one is active.
//
// /model.tflite remains the LEGACY alias: uploads that do not carry a
// model_id keep writing there and appear in the catalog under the fixed
// id "default-tflite". /model.json (descriptor) is unchanged.
#define MODEL_DIR             "/models"
#define MODEL_CATALOG_PATH    "/models/catalog.json"
#define MODEL_CATALOG_MAX_MODELS 8
#define MODEL_ID_MAX_LEN      32
#define MODEL_NAME_MAX_LEN    32
#define MODEL_LABEL_MAX_LEN   24
#define MODEL_LABELS_MAX      16
#define MODEL_CATALOG_MAX_BYTES 2048

// Storage budget for the whole model store. The esp32dev partition layout
// (huge_app.csv) carves out a ~896 KB LittleFS area; the runtime enforces the
// real cap against LittleFS.totalBytes()/usedBytes() before every write. This
// constant is the firmware-side sanity ceiling used when a compile-time cap is
// needed and as the documented headroom target.
#define MODEL_STORE_MAX_TOTAL_BYTES (896 * 1024)
