// ============================================================
//  NeuralEdge ESP32 — model_store.cpp
//
//  Multi-model LittleFS storage layer (Stage 1).
//
//  Layout:
//    /models/catalog.json        { "active": "<id>",
//                                  "models": [ {id,name,file,labels[],size} ] }
//    /models/<id>.tflite         int8 TFLite artifact for model <id>
//    /models/<id>.labels.txt     one label per line
//    /model.tflite               LEGACY alias -> catalog id "default-tflite"
//    /labels.txt                 LEGACY label file for "default-tflite"
//    /model.json                 LEGACY descriptor, untouched by this module
//
//  Every mutating call re-checks the runtime budget against
//  LittleFS.usedBytes() and the MODEL_STORE_MAX_TOTAL_BYTES ceiling derived
//  from the esp32dev spiffs partition (~896 KB). The catalog itself is
//  bounded by MODEL_CATALOG_MAX_MODELS entries and a serialized size of
//  MODEL_CATALOG_MAX_BYTES.
// ============================================================

#include "ne_device/model_store.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <LittleFS.h>

#include <stdio.h>
#include <string.h>

// -----------------------------------------------------------
// Internal helpers
// -----------------------------------------------------------

// Model ids are alphanumeric + '_' + '-', 1..MODEL_ID_MAX_LEN-1 chars so a
// trailing NUL always fits the fixed-size struct fields. The restricted
// charset makes path traversal impossible.
static bool id_valid(const char* id) {
    if (!id || id[0] == '\0') return false;
    size_t n = 0;
    for (const char* p = id; *p; ++p) {
        const char c = *p;
        const bool alnum = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                           (c >= '0' && c <= '9');
        if (!alnum && c != '_' && c != '-') return false;
        if (++n >= MODEL_ID_MAX_LEN) return false;
    }
    return true;
}

static bool fs_write_all(const char* path, const uint8_t* data, size_t len) {
    File f = LittleFS.open(path, "w");
    if (!f) {
        Serial.printf("[STORE] open '%s' for write failed\r\n", path);
        return false;
    }
    const size_t wrote = f.write(data, len);
    f.close();
    if (wrote != len) {
        Serial.printf("[STORE] short write '%s' (%u of %u)\r\n", path,
                      (unsigned)wrote, (unsigned)len);
        LittleFS.remove(path);
        return false;
    }
    return true;
}

static bool ensure_model_dir() {
    if (LittleFS.exists(MODEL_DIR)) return true;
    if (!LittleFS.mkdir(MODEL_DIR)) {
        Serial.printf("[STORE] mkdir '%s' failed\r\n", MODEL_DIR);
        return false;
    }
    return true;
}

// In-RAM synthesis of the legacy alias entry. Only runs when /model.tflite
// exists on disk; never writes to the filesystem by itself.
static void synth_legacy_entry(ModelCatalog* cat) {
    if (!cat || cat->count >= MODEL_CATALOG_MAX_MODELS) return;
    if (!LittleFS.exists(MODEL_PATH)) return;
    if (model_store_catalog_find(cat, MODEL_STORE_LEGACY_ID)) return;

    ModelCatalogEntry* e = &cat->models[cat->count];
    memset(e, 0, sizeof(*e));
    strncpy(e->id, MODEL_STORE_LEGACY_ID, MODEL_ID_MAX_LEN - 1);
    strncpy(e->name, MODEL_STORE_LEGACY_ID, MODEL_NAME_MAX_LEN - 1);
    strncpy(e->file, MODEL_PATH, MODEL_STORE_PATH_BUF - 1);
    File f = LittleFS.open(MODEL_PATH, "r");
    if (f) {
        e->size = f.size();
        f.close();
    }
    cat->count++;
    Serial.printf("[STORE] synthesized legacy catalog entry for '%s'\r\n",
                  MODEL_PATH);
}

// -----------------------------------------------------------
// Path helpers
// -----------------------------------------------------------

bool model_store_model_path(const char* id, char* out, size_t out_len) {
    if (!id || !out || out_len == 0) return false;
    if (strcmp(id, MODEL_STORE_LEGACY_ID) == 0) {
        if (strlen(MODEL_PATH) >= out_len) return false;
        strncpy(out, MODEL_PATH, out_len);
        return true;
    }
    if (!id_valid(id)) return false;
    const int n = snprintf(out, out_len, "%s/%s.tflite", MODEL_DIR, id);
    return n >= 0 && (size_t)n < out_len;
}

bool model_store_labels_path(const char* id, char* out, size_t out_len) {
    if (!id || !out || out_len == 0) return false;
    if (strcmp(id, MODEL_STORE_LEGACY_ID) == 0) {
        if (strlen(LABELS_PATH) >= out_len) return false;
        strncpy(out, LABELS_PATH, out_len);
        return true;
    }
    if (!id_valid(id)) return false;
    const int n = snprintf(out, out_len, "%s/%s.labels.txt", MODEL_DIR, id);
    return n >= 0 && (size_t)n < out_len;
}

// -----------------------------------------------------------
// Per-model file operations (LittleFS)
// -----------------------------------------------------------

// Upsert catalog entry for model_id pointing at `path` (already written) with
// size `len`. Shared by the RAM save path and the streaming import path.
// On success the saved entry is copied into *out_entry when non-null.
static bool catalog_upsert_file(const char* model_id, const char* path,
                                size_t len, ModelCatalogEntry* out_entry) {
    // Heap-backed: ModelCatalog is ~4.4 KB; the upload chain runs on the
    // 8 KB async-handler task stack.
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) {
        Serial.printf("[STORE] catalog unreadable; starting fresh\r\n");
        model_store_catalog_clear(cat);
    }

    ModelCatalogEntry* entry = (ModelCatalogEntry*)model_store_catalog_find(cat, model_id);
    if (entry) {
        entry->size = (uint32_t)len;
        strncpy(entry->file, path, MODEL_STORE_PATH_BUF - 1);
    } else {
        if (cat->count >= MODEL_CATALOG_MAX_MODELS) {
            Serial.printf("[STORE] catalog full (%d); dropping '%s'\r\n",
                          MODEL_CATALOG_MAX_MODELS, model_id);
            LittleFS.remove(path);
            free(cat);
            return false;
        }
        entry = &cat->models[cat->count++];
        memset(entry, 0, sizeof(*entry));
        strncpy(entry->id, model_id, MODEL_ID_MAX_LEN - 1);
        strncpy(entry->name, model_id, MODEL_NAME_MAX_LEN - 1);
        strncpy(entry->file, path, MODEL_STORE_PATH_BUF - 1);
        entry->size = (uint32_t)len;
    }

    if (!model_store_catalog_save(cat)) {
        LittleFS.remove(path);
        free(cat);
        return false;
    }

    // Copy the entry out before releasing the heap-backed catalog.
    const ModelCatalogEntry saved_entry = *entry;
    free(cat);

    Serial.printf("[STORE] saved '%s' (%u bytes)\r\n", model_id, (unsigned)len);
    if (out_entry) *out_entry = saved_entry;
    return true;
}

bool model_store_save_tflite(const char* model_id, const uint8_t* data,
                             size_t len, ModelCatalogEntry* out_entry) {
    if (!id_valid(model_id) || !data || len == 0) {
        Serial.printf("[STORE] save_tflite rejected bad id/data/len\r\n");
        return false;
    }
    if (len > MODEL_MAX_BYTES) {
        Serial.printf("[STORE] model too large: %u > %u\r\n", (unsigned)len,
                      (unsigned)MODEL_MAX_BYTES);
        return false;
    }

    char path[MODEL_STORE_PATH_BUF];
    if (!model_store_model_path(model_id, path, sizeof(path))) return false;

    // Budget check accounts for an in-place replacement of the same file.
    uint32_t old_size = 0;
    if (LittleFS.exists(path)) {
        File f = LittleFS.open(path, "r");
        if (f) {
            old_size = f.size();
            f.close();
        }
    }
    const int64_t new_total =
        (int64_t)LittleFS.usedBytes() - (int64_t)old_size + (int64_t)len;
    if (new_total > (int64_t)MODEL_STORE_MAX_TOTAL_BYTES) {
        Serial.printf("[STORE] budget exceeded for '%s': %lld > %u\r\n",
                      model_id, (long long)new_total,
                      (unsigned)MODEL_STORE_MAX_TOTAL_BYTES);
        return false;
    }

    if (old_size > 0) {
        if (!LittleFS.remove(path)) {
            Serial.printf("[STORE] failed to remove previous '%s'\r\n", path);
            return false;
        }
    }

    const bool under_models_dir = strncmp(path, MODEL_DIR, strlen(MODEL_DIR)) == 0;
    if (under_models_dir && !ensure_model_dir()) return false;
    if (!fs_write_all(path, data, len)) return false;

    const bool ok = catalog_upsert_file(model_id, path, len, out_entry);
    if (!ok) LittleFS.remove(path);
    return ok;
}

bool model_store_import_file(const char* model_id, const char* tmp_path,
                             size_t len, ModelCatalogEntry* out_entry) {
    // Streaming upload path: the HTTP layer has written the artifact to
    // tmp_path (usually a LittleFS temp file). Adopt it into the catalog.
    if (!id_valid(model_id) || !tmp_path || len == 0) {
        Serial.printf("[STORE] import_file rejected bad id/path/len\r\n");
        return false;
    }
    if (len > MODEL_MAX_BYTES) {
        Serial.printf("[STORE] model too large: %u > %u\r\n", (unsigned)len,
                      (unsigned)MODEL_MAX_BYTES);
        return false;
    }
    if (!LittleFS.exists(tmp_path)) {
        Serial.printf("[STORE] import_file: tmp '%s' missing\r\n", tmp_path);
        return false;
    }

    char path[MODEL_STORE_PATH_BUF];
    if (!model_store_model_path(model_id, path, sizeof(path))) return false;

    // Budget check accounts for an in-place replacement of the same file.
    uint32_t old_size = 0;
    if (LittleFS.exists(path)) {
        File f = LittleFS.open(path, "r");
        if (f) {
            old_size = f.size();
            f.close();
        }
    }
    const int64_t new_total =
        (int64_t)LittleFS.usedBytes() - (int64_t)old_size + (int64_t)len;
    if (new_total > (int64_t)MODEL_STORE_MAX_TOTAL_BYTES) {
        Serial.printf("[STORE] budget exceeded for '%s': %lld > %u\r\n",
                      model_id, (long long)new_total,
                      (unsigned)MODEL_STORE_MAX_TOTAL_BYTES);
        return false;
    }

    if (old_size > 0 && !LittleFS.remove(path)) {
        Serial.printf("[STORE] failed to remove previous '%s'\r\n", path);
        return false;
    }

    const bool under_models_dir = strncmp(path, MODEL_DIR, strlen(MODEL_DIR)) == 0;
    if (under_models_dir && !ensure_model_dir()) return false;

    // Rename the fully-written temp file into place (atomic on LittleFS).
    if (strcmp(tmp_path, path) != 0) {
        if (!LittleFS.rename(tmp_path, path)) {
            Serial.printf("[STORE] rename '%s' -> '%s' failed\r\n", tmp_path,
                          path);
            return false;
        }
    }

    const bool ok = catalog_upsert_file(model_id, path, len, out_entry);
    if (!ok) LittleFS.remove(path);
    return ok;
}

bool model_store_remove(const char* model_id) {
    if (!id_valid(model_id)) return false;

    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) { free(cat); return false; }
    const ModelCatalogEntry* entry = model_store_catalog_find(cat, model_id);
    if (!entry) {
        Serial.printf("[STORE] remove: unknown id '%s'\r\n", model_id);
        free(cat);
        return false;
    }

    char mpath[MODEL_STORE_PATH_BUF];
    char lpath[MODEL_STORE_PATH_BUF];
    if (!model_store_model_path(model_id, mpath, sizeof(mpath))) return false;
    if (!model_store_labels_path(model_id, lpath, sizeof(lpath))) return false;

    if (LittleFS.exists(mpath)) LittleFS.remove(mpath);
    if (LittleFS.exists(lpath)) LittleFS.remove(lpath);

    // Drop the entry, keeping order.
    size_t idx = 0;
    for (; idx < cat->count; ++idx) {
        if (strcmp(cat->models[idx].id, model_id) == 0) break;
    }
    if (idx < cat->count) {
        for (size_t i = idx + 1; i < cat->count; ++i) {
            cat->models[i - 1] = cat->models[i];
        }
        cat->count--;
    }
    if (strcmp(cat->active, model_id) == 0) cat->active[0] = '\0';

    const bool ok = model_store_catalog_save(cat);
    free(cat);
    Serial.printf("[STORE] removed '%s' (%s)\r\n", model_id, ok ? "ok" : "save failed");
    return ok;
}

bool model_store_exists(const char* model_id) {
    if (!id_valid(model_id)) return false;
    if (strcmp(model_id, MODEL_STORE_LEGACY_ID) == 0) {
        return LittleFS.exists(MODEL_PATH);
    }
    char path[MODEL_STORE_PATH_BUF];
    if (!model_store_model_path(model_id, path, sizeof(path))) return false;
    return LittleFS.exists(path);
}

bool model_store_save_labels(const char* model_id, const char* labels_text,
                             size_t len) {
    if (!id_valid(model_id) || (!labels_text && len > 0)) return false;

    char lpath[MODEL_STORE_PATH_BUF];
    if (!model_store_labels_path(model_id, lpath, sizeof(lpath))) return false;

    // Parse up to MODEL_STORE_MAX_LABELS lines; a blank line terminates.
    char lines[MODEL_STORE_MAX_LABELS][MODEL_STORE_LABEL_LEN];
    uint16_t n = 0;
    const char* p = labels_text;
    const char* end = labels_text + len;
    while (p < end && n < MODEL_STORE_MAX_LABELS) {
        const char* nl = (const char*)memchr(p, '\n', (size_t)(end - p));
        const char* line_start = nl ? nl : end;
        size_t line_len = (size_t)(line_start - p);
        while (line_len > 0 &&
               (p[line_len - 1] == '\r' || p[line_len - 1] == '\n')) {
            line_len--;
        }
        if (line_len == 0) break;  // blank line: end of label list
        size_t cp = line_len;
        if (cp >= MODEL_STORE_LABEL_LEN) cp = MODEL_STORE_LABEL_LEN - 1;
        memcpy(lines[n], p, cp);
        lines[n][cp] = '\0';
        n++;
        p = nl ? nl + 1 : end;
    }

    if (labels_text) {
        if (!ensure_model_dir()) return false;
        if (!fs_write_all(lpath, (const uint8_t*)labels_text, len)) return false;
    } else if (LittleFS.exists(lpath)) {
        LittleFS.remove(lpath);
    }

    // Update (or create) the catalog entry.
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) {
        model_store_catalog_clear(cat);
    }
    ModelCatalogEntry* entry = (ModelCatalogEntry*)model_store_catalog_find(cat, model_id);
    if (!entry) {
        char mpath[MODEL_STORE_PATH_BUF];
        if (!model_store_model_path(model_id, mpath, sizeof(mpath))) return false;
        if (!LittleFS.exists(mpath)) {
            Serial.printf("[STORE] save_labels: model '%s' not stored\r\n",
                          model_id);
            free(cat);
            return false;
        }
        if (cat->count >= MODEL_CATALOG_MAX_MODELS) { free(cat); return false; }
        entry = &cat->models[cat->count++];
        memset(entry, 0, sizeof(*entry));
        strncpy(entry->id, model_id, MODEL_ID_MAX_LEN - 1);
        strncpy(entry->name, model_id, MODEL_NAME_MAX_LEN - 1);
        strncpy(entry->file, mpath, MODEL_STORE_PATH_BUF - 1);
        File f = LittleFS.open(mpath, "r");
        if (f) {
            entry->size = f.size();
            f.close();
        }
    }
    entry->num_labels = n;
    for (uint16_t i = 0; i < n; ++i) {
        strncpy(entry->labels[i], lines[i], MODEL_STORE_LABEL_LEN - 1);
        entry->labels[i][MODEL_STORE_LABEL_LEN - 1] = '\0';
    }
    const bool ok = model_store_catalog_save(cat);
    free(cat);
    return ok;
}

// -----------------------------------------------------------
// Catalog persistence
// -----------------------------------------------------------

bool model_store_catalog_load(ModelCatalog* cat) {
    if (!cat) return false;
    memset(cat, 0, sizeof(*cat));

    if (!LittleFS.exists(MODEL_CATALOG_PATH)) {
        synth_legacy_entry(cat);  // read-only in-RAM alias synthesis
        return true;
    }

    File f = LittleFS.open(MODEL_CATALOG_PATH, "r");
    if (!f) {
        Serial.printf("[STORE] open '%s' for read failed\r\n", MODEL_CATALOG_PATH);
        return false;
    }
    const size_t sz = f.size();
    if (sz == 0 || sz > MODEL_CATALOG_MAX_BYTES) {
        f.close();
        Serial.printf("[STORE] '%s' size %u out of range\r\n", MODEL_CATALOG_PATH,
                      (unsigned)sz);
        return false;
    }
    // Heap-backed read buffer: MODEL_CATALOG_MAX_BYTES + 1 = 2049 B does not
    // fit comfortably on the 8 KB Arduino loopTask stack alongside the
    // 4.4 KB ModelCatalog the callers keep on the stack. malloc + free keeps
    // this frame small and fixes the boot-time stack-canary overflow seen in
    // setup() -> runtime_manager_init() -> seed_registry_from_catalog().
    char* buf = (char*)malloc(MODEL_CATALOG_MAX_BYTES + 1);
    if (!buf) {
        f.close();
        Serial.printf("[STORE] OOM reading '%s'\r\n", MODEL_CATALOG_PATH);
        return false;
    }
    const size_t rd = f.read((uint8_t*)buf, sz);
    f.close();
    if (rd != sz) {
        Serial.printf("[STORE] short read on '%s'\r\n", MODEL_CATALOG_PATH);
        free(buf);
        return false;
    }
    buf[sz] = '\0';

    JsonDocument doc;
    const DeserializationError err = deserializeJson(doc, buf, sz);
    if (err) {
        Serial.printf("[STORE] catalog JSON error: %s\r\n", err.c_str());
        free(buf);
        return false;
    }
    free(buf);

    const char* active = doc["active"] | "";
    if (active && active[0]) {
        strncpy(cat->active, active, MODEL_ID_MAX_LEN - 1);
        if (!id_valid(cat->active)) cat->active[0] = '\0';
    }

    JsonArray arr = doc["models"].as<JsonArray>();
    if (!arr.isNull()) {
        for (JsonVariant v : arr) {
            if (cat->count >= MODEL_CATALOG_MAX_MODELS) break;
            JsonObject m = v.as<JsonObject>();
            if (m.isNull()) continue;

            const char* id = m["id"] | "";
            if (!id[0] || !id_valid(id)) continue;  // skip malformed entries
            if (model_store_catalog_find(cat, id)) continue;  // no dupes

            ModelCatalogEntry* e = &cat->models[cat->count];
            memset(e, 0, sizeof(*e));
            strncpy(e->id, id, MODEL_ID_MAX_LEN - 1);

            const char* name = m["name"] | id;
            strncpy(e->name, name, MODEL_NAME_MAX_LEN - 1);

            const char* file = m["file"] | "";
            if (file[0]) {
                strncpy(e->file, file, MODEL_STORE_PATH_BUF - 1);
            } else {
                char mp[MODEL_STORE_PATH_BUF];
                if (model_store_model_path(id, mp, sizeof(mp))) {
                    strncpy(e->file, mp, MODEL_STORE_PATH_BUF - 1);
                }
            }

            e->size = m["size"] | 0u;

            JsonArray la = m["labels"].as<JsonArray>();
            if (!la.isNull()) {
                uint16_t ln = 0;
                for (JsonVariant lv : la) {
                    if (ln >= MODEL_STORE_MAX_LABELS) break;
                    const char* s = lv.as<const char*>();
                    if (s && s[0]) {
                        strncpy(e->labels[ln], s, MODEL_STORE_LABEL_LEN - 1);
                        e->labels[ln][MODEL_STORE_LABEL_LEN - 1] = '\0';
                        ln++;
                    }
                }
                e->num_labels = ln;
            }
            cat->count++;
        }
    }

    synth_legacy_entry(cat);
    Serial.printf("[STORE] catalog loaded: %u model(s), active='%s'\r\n",
                  cat->count, cat->active[0] ? cat->active : "(none)");
    return true;
}

bool model_store_catalog_save(const ModelCatalog* cat) {
    if (!cat) return false;

    JsonDocument doc;
    doc["active"] = cat->active[0] ? cat->active : "";
    JsonArray arr = doc["models"].to<JsonArray>();
    for (uint16_t i = 0; i < cat->count; ++i) {
        const ModelCatalogEntry* e = &cat->models[i];
        JsonObject m = arr.add<JsonObject>();
        m["id"] = e->id;
        m["name"] = e->name;
        m["file"] = e->file;
        m["size"] = e->size;
        JsonArray la = m["labels"].to<JsonArray>();
        for (uint16_t j = 0; j < e->num_labels; ++j) {
            la.add(e->labels[j]);
        }
    }

    if (!ensure_model_dir()) return false;
    File f = LittleFS.open(MODEL_CATALOG_PATH, "w");
    if (!f) {
        Serial.printf("[STORE] open '%s' for write failed\r\n", MODEL_CATALOG_PATH);
        return false;
    }
    const size_t n = serializeJson(doc, f);
    f.close();
    if (n == 0) {
        LittleFS.remove(MODEL_CATALOG_PATH);
        Serial.printf("[STORE] empty catalog serialization\r\n");
        return false;
    }
    if (n > MODEL_CATALOG_MAX_BYTES) {
        // Should not happen given the entry budget, but guard the cap anyway.
        Serial.printf("[STORE] catalog %u bytes exceeds cap %u\r\n", (unsigned)n,
                      (unsigned)MODEL_CATALOG_MAX_BYTES);
        LittleFS.remove(MODEL_CATALOG_PATH);
        return false;
    }
    return true;
}

void model_store_catalog_clear(ModelCatalog* cat) {
    if (cat) memset(cat, 0, sizeof(*cat));
}

const ModelCatalogEntry* model_store_catalog_find(const ModelCatalog* cat,
                                                  const char* model_id) {
    if (!cat || !model_id) return nullptr;
    for (uint16_t i = 0; i < cat->count; ++i) {
        if (strcmp(cat->models[i].id, model_id) == 0) return &cat->models[i];
    }
    return nullptr;
}

// -----------------------------------------------------------
// Listing / active
// -----------------------------------------------------------

size_t model_store_list(const ModelCatalog* cat, ModelCatalogEntry* out,
                        size_t out_cap) {
    if (!cat) return 0;
    if (!out || out_cap == 0) return cat->count;
    const size_t n = cat->count < out_cap ? cat->count : out_cap;
    memcpy(out, cat->models, n * sizeof(ModelCatalogEntry));
    return n;
}

bool model_store_set_active(const char* model_id) {
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) { free(cat); return false; }

    if (!model_id || model_id[0] == '\0') {
        cat->active[0] = '\0';
        const bool ok = model_store_catalog_save(cat);
        free(cat);
        return ok;
    }
    if (!model_store_catalog_find(cat, model_id)) {
        Serial.printf("[STORE] set_active: '%s' not in catalog\r\n", model_id);
        free(cat);
        return false;
    }
    strncpy(cat->active, model_id, MODEL_ID_MAX_LEN - 1);
    const bool ok = model_store_catalog_save(cat);
    free(cat);
    if (ok) {
        Serial.printf("[STORE] active model now '%s'\r\n", model_id);
    }
    return ok;
}

bool model_store_active_id(char* out, size_t out_len) {
    if (!out || out_len == 0) return false;
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    if (!cat) return false;
    if (!model_store_catalog_load(cat)) { free(cat); return false; }
    const bool found = cat->active[0] != '\0';
    const bool fits = found && strlen(cat->active) < out_len;
    if (fits) strncpy(out, cat->active, out_len);
    free(cat);
    if (!fits) return false;
    return true;
}
