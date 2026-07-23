#pragma once

#include "inference_engine.h"
#include "tensor.h"

struct BackendInterface {
    const char* name;
    InferenceBackendId id;
    bool (*init)();
    bool (*load)(const char* artifact_path);
    InferenceResult (*run)(const uint8_t* input_data, size_t input_len);
    bool (*ready)();
    const char* (*info)();
    void (*reset)();
};
