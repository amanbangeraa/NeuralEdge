#pragma once

#include "backend.h"

#define BACKEND_REGISTRY_MAX 4

struct BackendRegistry {
    const BackendInterface* backends[BACKEND_REGISTRY_MAX];
    size_t count;
};

void backend_registry_init();
bool backend_registry_register(const BackendInterface* backend);
const BackendInterface* backend_registry_find(const char* name);
const BackendInterface* backend_registry_select_best();
