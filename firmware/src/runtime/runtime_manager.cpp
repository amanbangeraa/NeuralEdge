#include "ne_runtime/runtime_manager.h"

#include "config.h"
#include "model_descriptor.h"
#include "ne_runtime/model_registry.h"

#include <Arduino.h>
#include <LittleFS.h>

#include <stdio.h>
#include <string.h>

// -----------------------------------------------------------
// Active-model label mirror (Stage 1). Populated by
// runtime_manager_model_select() from the selected catalog entry and used by
// runtime_manager_model_label_for() to map a backend class_id to a display
// label without re-reading the filesystem on every inference.
// -----------------------------------------------------------
static char s_active_model_id[MODEL_ID_MAX_LEN] = "";
static char s_active_labels[MODEL_STORE_MAX_LABELS][MODEL_STORE_LABEL_LEN];
static uint16_t s_active_num_labels = 0;

// Rebuild the in-RAM registry so it mirrors the persisted catalog. Called at
// boot (runtime_manager_init) and after legacy deletes that mutate the store.
// Loaded flags are intentionally reset: re-selecting a model marks it loaded.
static void seed_registry_from_catalog() {
    // Heap-backed: ModelCatalog is ~4.4 KB, too large for the 8 KB Arduino
    // loopTask stack at boot (setup -> runtime_manager_init -> this).
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return;
    if (!model_store_catalog_load(cat)) { free(cat); return; }
    for (uint16_t i = 0; i < cat->count; ++i) {
        const ModelCatalogEntry* e = &cat->models[i];
        RuntimeModel m;
        memset(&m, 0, sizeof(m));
        strncpy(m.id, e->id, sizeof(m.id) - 1);
        m.format = MODEL_FORMAT_TFLITE;
        strncpy(m.name, e->name, sizeof(m.name) - 1);
        m.loaded = false;
        model_registry_add(&m);
    }
    Serial.printf("[RTM] registry seeded: %u model(s)\r\n", cat->count);
    free(cat);
}

bool runtime_manager_init() {
    inference_engine_init();
    model_registry_init();
    seed_registry_from_catalog();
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
        InferenceResult res;
        memset(&res, 0, sizeof(res));
        snprintf(res.error_msg, sizeof(res.error_msg), "Invalid run request");
        return res;
    }
    InferenceResult r = inference_engine_run(req->input_data, req->input_len);

    // T6: remap class_id to label using the active catalog's label table.
    // Only overwrite r.label when (a) the result is valid, (b) the catalog
    // has labels loaded, and (c) class_id is within range.  This preserves
    // any valid backend-supplied label (e.g. FPGA descriptor path) when the
    // catalog has no labels for the current model.
    if (r.ok && s_active_num_labels > 0) {
        const char* mapped = runtime_manager_model_label_for(r.class_id);
        // "?" is the sentinel returned when class_id is out of range; keep
        // the backend label in that case rather than replacing it with "?".
        if (mapped && mapped[0] != '\0' && !(mapped[0] == '?' && mapped[1] == '\0')) {
            // r.label is a fixed-size char array inside InferenceResult.
            strncpy(r.label, mapped, sizeof(r.label) - 1);
            r.label[sizeof(r.label) - 1] = '\0';
        }
    }
    return r;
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

    // NOTE: /labels.txt (LABELS_PATH) is intentionally left untouched here to
    // preserve the exact legacy delete semantics; main.cpp's face-label boot
    // path reads it independently of the catalog.
    const bool had_legacy = LittleFS.exists(MODEL_PATH);
    if (had_legacy) LittleFS.remove(MODEL_PATH);
    descriptor_delete();

    // Keep the catalog + registry consistent when the legacy alias file is
    // gone. The descriptor (/model.json) is not a catalog model, so it only
    // affects the legacy delete path, not the registry.
    if (had_legacy && strcmp(s_active_model_id, MODEL_STORE_LEGACY_ID) == 0) {
        s_active_num_labels = 0;
        s_active_model_id[0] = '\0';
    }
    if (had_legacy) {
        // Heap-backed catalog workspace (async-handler task stack is 8 KB).
        ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
        if (cat) {
            if (model_store_catalog_load(cat)) {
                bool changed = false;
                size_t n = cat->count;
                size_t i = 0;
                while (i < n) {
                    if (strcmp(cat->models[i].id, MODEL_STORE_LEGACY_ID) == 0) {
                        for (size_t j = i + 1; j < n; ++j) {
                            cat->models[j - 1] = cat->models[j];
                        }
                        n--;
                        changed = true;
                    } else {
                        i++;
                    }
                }
                cat->count = (uint16_t)n;
                if (strcmp(cat->active, MODEL_STORE_LEGACY_ID) == 0) {
                    cat->active[0] = '\0';
                    changed = true;
                }
                if (changed) model_store_catalog_save(cat);
            }
            free(cat);
        }
        model_registry_clear();
        seed_registry_from_catalog();
    }
}

// -----------------------------------------------------------
// Multi-model catalog (Stage 1)
// -----------------------------------------------------------

size_t runtime_manager_models_list(ModelCatalogEntry* out, size_t out_cap) {
    if (!out || out_cap == 0) return 0;
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return 0;
    size_t n = 0;
    if (model_store_catalog_load(cat)) n = model_store_list(cat, out, out_cap);
    free(cat);
    return n;
}

bool runtime_manager_model_select(const char* id) {
    if (!id || id[0] == '\0') return false;

    // Heap-backed catalog workspace: the struct is ~4.4 KB and this runs both
    // on the 8 KB loopTask stack at boot (catalog-first restore) and on the
    // async-handler task from POST /models/select.
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) { free(cat); return false; }
    const ModelCatalogEntry* e = model_store_catalog_find(cat, id);
    if (!e) {
        Serial.printf("[RTM] select: unknown model '%s'\r\n", id);
        free(cat);
        return false;
    }
    if (e->file[0] == '\0' || !inference_engine_load(e->file)) {
        Serial.printf("[RTM] select: backend load failed for '%s'\r\n", id);
        free(cat);
        return false;
    }
    if (!model_store_set_active(id)) {
        // Engine loaded but the active id could not be persisted. Surface the
        // failure; the engine stays loaded for the caller to retry or recover.
        Serial.printf("[RTM] select: could not persist active id '%s'\r\n", id);
        free(cat);
        return false;
    }

    // Mirror the selected entry's labels + id for result mapping.
    s_active_num_labels = e->num_labels;
    for (uint16_t j = 0; j < s_active_num_labels &&
                        j < MODEL_STORE_MAX_LABELS;
         ++j) {
        strncpy(s_active_labels[j], e->labels[j],
                MODEL_STORE_LABEL_LEN - 1);
        s_active_labels[j][MODEL_STORE_LABEL_LEN - 1] = '\0';
    }
    strncpy(s_active_model_id, id, MODEL_ID_MAX_LEN - 1);
    s_active_model_id[MODEL_ID_MAX_LEN - 1] = '\0';

    // Keep the registry in sync: mark this model loaded.
    RuntimeModel m;
    memset(&m, 0, sizeof(m));
    strncpy(m.id, id, sizeof(m.id) - 1);
    m.format = MODEL_FORMAT_TFLITE;
    strncpy(m.name, e->name, sizeof(m.name) - 1);
    m.loaded = true;
    model_registry_add(&m);
    free(cat);

    Serial.printf("[RTM] active model now '%s'\r\n", id);
    return true;
}

bool runtime_manager_active_model_id(char* out, size_t out_len) {
    if (!out || out_len == 0) return false;
    if (s_active_model_id[0] != '\0') {
        if (strlen(s_active_model_id) >= out_len) return false;
        strncpy(out, s_active_model_id, out_len);
        return true;
    }
    // Fall back to the persisted catalog (covers a boot where no model has
    // been re-selected yet but a catalog active id exists).
    return model_store_active_id(out, out_len);
}

const char* runtime_manager_model_label_for(int class_id) {
    if (class_id < 0 || (size_t)class_id >= (size_t)s_active_num_labels) {
        return "?";
    }
    return s_active_labels[class_id];
}
