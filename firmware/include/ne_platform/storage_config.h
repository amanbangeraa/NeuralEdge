#pragma once

// Storage Paths and Limits
#define MODEL_PATH            "/model.tflite"
#define MODEL_MAX_BYTES       (512 * 1024)

#define DESCRIPTOR_PATH       "/model.json"
#define DESCRIPTOR_MAX_LABELS 16
#define DESCRIPTOR_LABEL_LEN  24
#define DESCRIPTOR_MAX_BYTES  2048
