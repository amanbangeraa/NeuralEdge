#include "ne_runtime/model_registry.h"

#include <string.h>

static ModelRegistry s_registry;

void model_registry_init() {
    memset(&s_registry, 0, sizeof(s_registry));
}

bool model_registry_add(const RuntimeModel* model) {
    if (!model || s_registry.count >= MODEL_REGISTRY_MAX_MODELS) return false;
    
    for (size_t i = 0; i < s_registry.count; i++) {
        if (strcmp(s_registry.models[i].id, model->id) == 0) {
            s_registry.models[i] = *model;
            return true;
        }
    }
    s_registry.models[s_registry.count++] = *model;
    return true;
}

const RuntimeModel* model_registry_get(const char* id) {
    if (!id) return nullptr;
    for (size_t i = 0; i < s_registry.count; i++) {
        if (strcmp(s_registry.models[i].id, id) == 0) {
            return &s_registry.models[i];
        }
    }
    return nullptr;
}

void model_registry_clear() {
    memset(&s_registry, 0, sizeof(s_registry));
}

size_t model_registry_count() {
    return s_registry.count;
}

const RuntimeModel* model_registry_at(size_t i) {
    if (i >= s_registry.count) return nullptr;
    return &s_registry.models[i];
}
