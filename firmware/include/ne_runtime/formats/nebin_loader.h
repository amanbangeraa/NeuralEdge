#pragma once

#include "../model.h"

// Interface placeholder for compiler-ready NEBIN binary model format
bool nebin_loader_parse(const uint8_t* buffer, size_t len, RuntimeModel* out_model);
