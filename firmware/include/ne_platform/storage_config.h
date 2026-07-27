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
