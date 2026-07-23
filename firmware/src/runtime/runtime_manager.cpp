#include "ne_runtime/runtime_manager.h"

#include "config.h"
#include "model_descriptor.h"

#include <LittleFS.h>
#include <stdio.h>

bool runtime_manager_init() {
    inference_engine_init();
    return true;
}

bool runtime_manager_load_model(const char* path) {
    return inference_engine_load(path);
}

bool runtime_manager_load_descriptor() {
    return inference_engine_load_descriptor();
}

bool runtime_manager_install_descriptor(const char* json, size_t len) {
    return inference_engine_save_descriptor(json, len);
}

InferenceResult runtime_manager_run(const RuntimeRunRequest* req) {
    if (!req) {
        InferenceResult res{};
        snprintf(res.error_msg, sizeof(res.error_msg), "Invalid run request");
        return res;
    }
    return inference_engine_run(req->input_data, req->input_len);
}

bool runtime_manager_ready() {
    return inference_engine_ready();
}

const char* runtime_manager_backend_name() {
    return inference_engine_backend_name();
}

const char* runtime_manager_model_info() {
    return inference_engine_model_info();
}

bool runtime_manager_fpga_link_ready() {
    return inference_engine_fpga_link_ready();
}

void runtime_manager_remove_active_model() {
    inference_engine_reset();
    if (LittleFS.exists(MODEL_PATH)) LittleFS.remove(MODEL_PATH);
    descriptor_delete();
}
