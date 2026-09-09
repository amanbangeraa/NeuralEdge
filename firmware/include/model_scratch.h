#pragma once
// ============================================================
//  model_scratch.h — persistent early-boot model/graph buffer
//
//  Reserves ONE contiguous heap buffer as early as possible in
//  setup(), before WiFi.begin()/HTTP init fragment the heap.
//  Both the NPU-offload graph parser (tflite_graph.cpp) and the
//  TFLite-Micro fallback (inference_engine.cpp) reuse this buffer,
//  so per-select malloc() — which fails once the post-boot heap is
//  fragmented (largest free block ~69 KB < smallest model 72.5 KB)
//  — is eliminated entirely. The two backends are never active at
//  the same time, so sharing is safe; each load overwrites the
//  previous file's bytes.
//
//  Size note: MUST be >= the largest catalog model. Largest today
//  is 117,976 B. MODEL_MAX_BYTES (2 MB) would fatal on the ~170 KB
//  internal heap — do not use it here. Override with
//  -DMODEL_SCRATCH_SIZE=<bytes> in platformio.ini if needed.
// ============================================================
#include <stddef.h>
#include <stdint.h>

// Absolute ceiling for the reservation (never actually reachable on this
// board — see below). Largest catalog model today is 117,976 B (mlp), but
// the MEASURED maximum contiguous internal-heap block on this no-PSRAM
// board is only ~110,580 B, even at the very start of setup() before
// LittleFS/WiFi. So mlp can NEVER be held in one contiguous internal
// buffer. Override with -DMODEL_SCRATCH_SIZE=<bytes>.
#ifndef MODEL_SCRATCH_SIZE
#define MODEL_SCRATCH_SIZE (128 * 1024)   // 128 KB ceiling (unreachable today)
#endif

// TARGET reservation size. thermal_v1 (72,528 B) is the largest model that
// fits the ~110,580 B hardware ceiling, so 73 KB covers it with slack and
// is exactly what we reserve. Reserving MORE starves the runtime: a
// 110,560 B reservation left only 46,864 B free before HTTP init and
// AsyncTCP failed to start its task, killing the web server (measured at
// boot). Selects of larger models fail cleanly at load time
// ("model X B exceeds scratch capacity Y B") instead of OOM-ing.
#ifndef MODEL_SCRATCH_MIN_BYTES
#define MODEL_SCRATCH_MIN_BYTES (73 * 1024)
#endif

// Reserves the persistent model/graph scratch buffer. Must be called
// once, as early as possible in setup() — before WiFi.begin()/HTTP init
// — while the heap is still unfragmented. Returns false if the
// reservation fails (fatal: nothing can load afterward).
bool model_scratch_init();

// Pointer is valid for the life of the program. Never free() it.
uint8_t* model_scratch_buf();
size_t   model_scratch_capacity();
