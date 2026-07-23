#include "ne_runtime/backend_registry.h"

#include <string.h>

static BackendRegistry s_backend_registry;

void backend_registry_init() {
    memset(&s_backend_registry, 0, sizeof(s_backend_registry));
}

bool backend_registry_register(const BackendInterface* backend) {
    if (!backend || s_backend_registry.count >= BACKEND_REGISTRY_MAX) return false;
    for (size_t i = 0; i < s_backend_registry.count; i++) {
        if (s_backend_registry.backends[i]->id == backend->id) {
            s_backend_registry.backends[i] = backend;
            return true;
        }
    }
    s_backend_registry.backends[s_backend_registry.count++] = backend;
    return true;
}

const BackendInterface* backend_registry_find(const char* name) {
    if (!name) return nullptr;
    for (size_t i = 0; i < s_backend_registry.count; i++) {
        if (strcmp(s_backend_registry.backends[i]->name, name) == 0) {
            return s_backend_registry.backends[i];
        }
    }
    return nullptr;
}

const BackendInterface* backend_registry_select_best() {
    // Selection precedence: FPGA Offload > TFLite Micro > FPGA Legacy
    const BackendInterface* fpga_offload = backend_registry_find("fpga_offload");
    if (fpga_offload && fpga_offload->ready()) return fpga_offload;

    const BackendInterface* tflite = backend_registry_find("tflite");
    if (tflite && tflite->ready()) return tflite;

    const BackendInterface* fpga_legacy = backend_registry_find("fpga");
    if (fpga_legacy && fpga_legacy->ready()) return fpga_legacy;

    return nullptr;
}
