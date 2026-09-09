#pragma once

#include "inference_engine.h"
#include "ne_device/model_store.h"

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

// -----------------------------------------------------------
// Multi-model catalog (Stage 1)
// -----------------------------------------------------------
// Fill out (up to out_cap entries) with every model persisted in the catalog.
// Returns the number written (capped at out_cap).
size_t runtime_manager_models_list(ModelCatalogEntry* out, size_t out_cap);

// Select catalog model <id>: resolve its stored .tflite path, load it through
// the active inference backend and, on success, persist <id> as the catalog's
// active model and mirror its labels for result mapping. Returns false when the
// id is unknown or the backend load fails.
bool runtime_manager_model_select(const char* id);

// Copy the active model id into out. Returns false when none is active.
bool runtime_manager_active_model_id(char* out, size_t out_len);

// Map a result class_id to the active model's label. Returns "?" when no
// labels are loaded for the active model or class_id is out of range.
const char* runtime_manager_model_label_for(int class_id);
