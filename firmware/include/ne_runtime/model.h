#pragma once

#include "tensor.h"

enum ModelFormat {
    MODEL_FORMAT_UNKNOWN    = 0,
    MODEL_FORMAT_TFLITE     = 1,
    MODEL_FORMAT_DESCRIPTOR = 2,
    MODEL_FORMAT_NEBIN      = 3,
};

struct RuntimeModel {
    char id[32];
    ModelFormat format;
    char name[32];
    size_t input_size;
    size_t num_outputs;
    bool loaded;
};
