// ============================================================
//  model_scratch.cpp — persistent early-boot model/graph buffer
// ============================================================
#include "model_scratch.h"
#include <Arduino.h>

namespace {
    uint8_t* s_buf = nullptr;
    size_t   s_cap = 0;
}

bool model_scratch_init() {
    if (s_buf) return true;

    // This MUST run before LittleFS/WiFi/HTTP allocate (see main.cpp).
    // Even right after LittleFS.begin() the largest contiguous free block
    // can drop below the reservation target, so run first and adapt to
    // the actual largest block available.
    //
    // IMPORTANT: reserve exactly MODEL_SCRATCH_MIN_BYTES (73 KB) — enough
    // for the largest model that FITS this no-PSRAM board (thermal_v1,
    // 72,528 B; mlp at 117,976 B can never be contiguous here — the
    // setup()-time ceiling is ~110,580 B). Do NOT greedily take the whole
    // largest block: a 110,560 B reservation starved the runtime and
    // AsyncTCP could not start its task at 46,864 B free heap, which
    // killed the HTTP server (boot capture, measured).
    const size_t largest = ESP.getMaxAllocHeap();
    const size_t target  = MODEL_SCRATCH_MIN_BYTES;  // what we actually want

    if (largest < target) {
        Serial.printf("[SCRATCH] FATAL: largest free block %u B < required %u B "
                      "(free heap %u)\n",
                      (unsigned)largest, (unsigned)target,
                      (unsigned)ESP.getFreeHeap());
        s_cap = 0;
        return false;
    }

    s_cap = target;  // reserve just what the largest loadable model needs
    s_buf = (uint8_t*)malloc(s_cap);
    if (!s_buf) {
        Serial.printf("[SCRATCH] FATAL: malloc(%u) failed, free heap: %u\n",
                      (unsigned)s_cap, (unsigned)ESP.getFreeHeap());
        s_cap = 0;
        return false;
    }
    Serial.printf("[SCRATCH] Reserved %u B persistent model buffer "
                  "(target %u B, largest block %u B), free heap after: %u\n",
                  (unsigned)s_cap, (unsigned)target, (unsigned)largest,
                  (unsigned)ESP.getFreeHeap());
    return true;
}

uint8_t* model_scratch_buf()      { return s_buf; }
size_t   model_scratch_capacity() { return s_cap; }
