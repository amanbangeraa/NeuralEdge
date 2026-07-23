#pragma once

#include "../model.h"

bool descriptor_loader_parse(const char* json_str, size_t len, RuntimeModel* out_model);
