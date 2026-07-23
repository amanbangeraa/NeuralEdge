#pragma once

#include "../model.h"

bool tflite_loader_parse(const uint8_t* buffer, size_t len, RuntimeModel* out_model);
