#pragma once

#include "model.h"

#include <stddef.h>

#define MODEL_REGISTRY_MAX_MODELS 8

struct ModelRegistry {
    RuntimeModel models[MODEL_REGISTRY_MAX_MODELS];
    size_t count;
};

void model_registry_init();
bool model_registry_add(const RuntimeModel* model);
const RuntimeModel* model_registry_get(const char* id);
void model_registry_clear();

// Count of entries currently held in the in-RAM registry.
size_t model_registry_count();

// Indexed accessor (bounds-checked). Returns nullptr when i >= count.
const RuntimeModel* model_registry_at(size_t i);
