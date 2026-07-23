#pragma once

#include "inference_engine.h"

#include <stddef.h>
#include <stdint.h>

struct RuntimeRunRequest {
    const uint8_t* input_data;
    size_t input_len;
};

bool runtime_manager_init();
bool runtime_manager_load_model(const char* path);
bool runtime_manager_load_descriptor();
bool runtime_manager_install_descriptor(const char* json, size_t len);
InferenceResult runtime_manager_run(const RuntimeRunRequest* req);
bool runtime_manager_ready();
const char* runtime_manager_backend_name();
const char* runtime_manager_model_info();
bool runtime_manager_fpga_link_ready();
void runtime_manager_remove_active_model();
