#pragma once

#include "config.h"

#include <stddef.h>
#include <stdint.h>

// ============================================================
//  NeuralEdge ESP32 — model_store.h
//
//  Multi-model LittleFS storage layer (Stage 1).
//
//  Layout:
//    /models/<id>.tflite         int8 TFLite artifact for model <id>
//    /models/<id>.labels.txt     one label per line (replaces LABELS_PATH
//                                for catalog models)
//    /models/catalog.json        { "active": "<id>",
//                                  "models": [ {id,name,file,labels[],size} ] }
//    /model.tflite               LEGACY alias for uploads without a model_id;
//                                catalog id is fixed to "default-tflite"
//    /model.json                 LEGACY descriptor, unchanged
//
//  IDs are validated (alphanumeric + '_' + '-'), capped at
//  MODEL_ID_MAX_LEN. The catalog persists a max of MODEL_CATALOG_MAX_MODELS
//  entries. Every write checks the runtime budget against
//  LittleFS.totalBytes()/usedBytes().
// ============================================================

// Fixed catalog id for the legacy /model.tflite upload path. Kept stable so
// older host/CLI flows (which upload without a model_id) keep working and
// appear in GET /models as a normal entry.
#define MODEL_STORE_LEGACY_ID "default-tflite"

// Bounds a model file name segment used to build LittleFS paths.
// MODEL_ID_MAX_LEN must stay < the filesystem NAME_MAX equivalent.
#define MODEL_STORE_PATH_BUF 96

#define MODEL_STORE_MAX_LABELS MODEL_LABELS_MAX
#define MODEL_STORE_LABEL_LEN  MODEL_LABEL_MAX_LEN

// One catalog entry. Mirrors the JSON schema:
//   { "id": ..., "name": ..., "file": "/models/<id>.tflite",
//     "labels": [...], "size": <bytes> }
struct ModelCatalogEntry {
    char id[MODEL_ID_MAX_LEN];
    char name[MODEL_NAME_MAX_LEN];
    char file[MODEL_STORE_PATH_BUF];       // LittleFS path to the tflite
    char labels[MODEL_STORE_MAX_LABELS][MODEL_STORE_LABEL_LEN];
    uint16_t num_labels;
    uint32_t size;                         // tflite file size in bytes
};

// In-RAM copy of /models/catalog.json.
struct ModelCatalog {
    char active[MODEL_ID_MAX_LEN];         // empty string if none active
    ModelCatalogEntry models[MODEL_CATALOG_MAX_MODELS];
    uint16_t count;
};

// -----------------------------------------------------------
// Path helpers
// -----------------------------------------------------------
// Build "/models/<id>.tflite" into out (MODEL_STORE_PATH_BUF bytes).
bool model_store_model_path(const char* id, char* out, size_t out_len);
// Build "/models/<id>.labels.txt" into out (MODEL_STORE_PATH_BUF bytes).
bool model_store_labels_path(const char* id, char* out, size_t out_len);

// -----------------------------------------------------------
// Per-model file operations (LittleFS)
// -----------------------------------------------------------
// Save a tflite artifact under /models/<id>.tflite and upsert the catalog
// entry. Rejects invalid ids, oversize files (> MODEL_MAX_BYTES) and writes
// that would exceed the LittleFS total budget. On success the new model is
// returned in *out_entry when non-null. Does NOT change the active model.
bool model_store_save_tflite(const char* model_id, const uint8_t* data,
                             size_t len, ModelCatalogEntry* out_entry);

// Heap-aware variant of model_store_save_tflite for the streaming upload path.
// The HTTP layer streams multipart chunks into a LittleFS temp file (so a
// multi-MB model never has to fit in RAM) and then calls this to adopt the
// already-written file into /models/<id>.tflite and upsert the catalog entry.
// Same validation as model_store_save_tflite (id, size, budget); on success
// the new model is returned in *out_entry when non-null. The caller must
// delete tmp_path on failure. Does NOT change the active model.
bool model_store_import_file(const char* model_id, const char* tmp_path,
                             size_t len, ModelCatalogEntry* out_entry);

// Remove /models/<id>.tflite (+ labels) and drop it from the catalog. If the
// removed model was active, the active slot is cleared. Returns false when the
// id is unknown or removal fails.
bool model_store_remove(const char* model_id);

// True when a catalog entry (and /models/<id>.tflite) exists for model_id.
// The legacy id "default-tflite" is true when LittleFS.exists(MODEL_PATH).
bool model_store_exists(const char* model_id);

// Save an optional labels file /models/<id>.labels.txt (one per line) and
// update the catalog entry labels. Returns false on invalid input.
bool model_store_save_labels(const char* model_id, const char* labels_text,
                             size_t len);

// -----------------------------------------------------------
// Catalog persistence
// -----------------------------------------------------------
// Load /models/catalog.json into cat. Missing file -> empty catalog, true.
// Corrupt/oversize file -> false (caller may treat as empty after format).
bool model_store_catalog_load(ModelCatalog* cat);

// Persist cat to /models/catalog.json.
bool model_store_catalog_save(const ModelCatalog* cat);

// Reset the in-memory catalog to empty (no LittleFS side effects).
void model_store_catalog_clear(ModelCatalog* cat);

// Look up a catalog entry by id. Returns nullptr when not found.
const ModelCatalogEntry* model_store_catalog_find(const ModelCatalog* cat,
                                                  const char* model_id);

// -----------------------------------------------------------
// Listing / active
// -----------------------------------------------------------
// Fill out with every catalog entry. Returns the number written.
size_t model_store_list(const ModelCatalog* cat,
                        ModelCatalogEntry* out, size_t out_cap);

// Persist id as the catalog's active model. Returns false when id is not in
// the catalog. Pass "" to clear the active slot.
bool model_store_set_active(const char* model_id);

// Convenience: current active id from the persisted catalog.
// Returns false when no active model is set.
bool model_store_active_id(char* out, size_t out_len);
