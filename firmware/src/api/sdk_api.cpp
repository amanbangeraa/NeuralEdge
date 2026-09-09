#include "ne_api/sdk_api.h"

#include "config.h"
#include "ne_device/device_status.h"
#include "ne_device/model_store.h"
#include "ne_runtime/runtime_manager.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include <string.h>

namespace {

#define SDK_RUN_BODY_MAX_BYTES 4096

static uint8_t s_sdk_run_buf[SDK_RUN_BODY_MAX_BYTES];
static size_t  s_sdk_run_len = 0;

// Body buffer for POST /api/v1/models/select JSON body
#define SDK_SELECT_BODY_MAX 128
char   s_select_body_buf[SDK_SELECT_BODY_MAX + 1];
size_t s_select_body_len = 0;

static void send_json(AsyncWebServerRequest* req, int code, const char* body) {
    req->send(code, "application/json", body);
}

static void write_status_json(JsonDocument& doc) {
    DeviceStatusSnapshot status{};
    device_status_read(&status);

    doc["ok"] = status.ok;
    doc["platform"] = device_platform_name();
    doc["api_version"] = device_api_version();
    doc["model_ready"] = status.model_ready;
    doc["model_info"] = status.model_info;
    doc["active_backend"] = status.active_backend;
    doc["fpga_link"] = status.fpga_link;
    doc["free_heap"] = (int)status.free_heap;
    doc["uptime_s"] = (int)status.uptime_s;
}

static void handle_connect(AsyncWebServerRequest* req) {
    StaticJsonDocument<384> doc;
    write_status_json(doc);
    doc["session"] = "stateless";

    char buf[384];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_disconnect(AsyncWebServerRequest* req) {
    send_json(req, 200, R"({"ok":true,"session":"closed"})");
}

static void handle_device_info(AsyncWebServerRequest* req) {
    StaticJsonDocument<512> doc;
    write_status_json(doc);
    doc["device"]["name"] = device_platform_name();
    doc["device"]["runtime_role"] = "runtime_manager";
    doc["device"]["accelerator"] = "basys3_fpga_npu";

    char buf[512];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_health(AsyncWebServerRequest* req) {
    StaticJsonDocument<384> doc;
    write_status_json(doc);
    doc["health"] = "ok";

    char buf[384];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_models(AsyncWebServerRequest* req) {
    // T5-SDK-API: serialize the full catalog via runtime_manager_models_list
    // instead of synthesizing legacy filesystem entries.
    // Heap-backed: 8 entries * 550 B = 4.4 KB would otherwise sit on the
    // 8 KB async-handler task stack.
    ModelCatalogEntry* entries = (ModelCatalogEntry*)malloc(
        MODEL_CATALOG_MAX_MODELS * sizeof(ModelCatalogEntry));
    if (!entries) {
        send_json(req, 500, R"({"ok":false,"message":"OOM listing models"})");
        return;
    }
    size_t count = runtime_manager_models_list(entries, MODEL_CATALOG_MAX_MODELS);

    // Active model id for "loaded" flag
    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    const size_t BUF_SZ = 1536;
    JsonDocument doc;
    doc["ok"]              = true;
    doc["count"]           = (int)count;
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    doc["active_backend"]  = runtime_manager_backend_name();
    doc["model_info"]      = runtime_manager_model_info();

    JsonArray models = doc["models"].to<JsonArray>();
    for (size_t i = 0; i < count; ++i) {
        const ModelCatalogEntry& e = entries[i];
        JsonObject m = models.add<JsonObject>();
        m["id"]     = e.id;
        m["name"]   = e.name;
        m["file"]   = e.file;
        m["size"]   = (int)e.size;
        m["loaded"] = (active_id[0] && strcmp(active_id, e.id) == 0 &&
                       runtime_manager_ready());
        JsonArray lbls = m["labels"].to<JsonArray>();
        for (uint16_t j = 0; j < e.num_labels; ++j) {
            lbls.add(e.labels[j]);
        }
    }

    // Also expose descriptor when available (not a catalog model)
    if (LittleFS.exists(DESCRIPTOR_PATH)) {
        JsonObject m = models.add<JsonObject>();
        m["id"]     = "default-fpga-descriptor";
        m["name"]   = "default-fpga-descriptor";
        m["file"]   = DESCRIPTOR_PATH;
        m["size"]   = 0;
        m["loaded"] = runtime_manager_ready() &&
                      strcmp(runtime_manager_backend_name(), "fpga") == 0;
        m["labels"].to<JsonArray>();
    }

    char buf[BUF_SZ];
    serializeJson(doc, buf, BUF_SZ);
    free(entries);
    send_json(req, 200, buf);
}

static void handle_select_model(AsyncWebServerRequest* req) {
    // T5-SDK-API: POST /api/v1/models/select  body: {model_id}
    // Body is accumulated by handle_select_body below.
    // model_id may also arrive as a query/form param for convenience.
    const char* model_id = nullptr;
    String mid_str;

    if (req->hasParam("model_id", true)) {
        mid_str = req->getParam("model_id", true)->value();
        model_id = mid_str.c_str();
    } else if (req->hasParam("model_id")) {
        mid_str = req->getParam("model_id")->value();
        model_id = mid_str.c_str();
    }

    // Also try JSON body (accumulated in s_select_body_buf)
    if ((!model_id || model_id[0] == '\0') && s_select_body_len > 0) {
        JsonDocument jbody;
        if (!deserializeJson(jbody, s_select_body_buf, s_select_body_len)) {
            const char* jid = jbody["model_id"] | "";
            if (jid && jid[0]) {
                mid_str = jid;
                model_id = mid_str.c_str();
            }
        }
    }

    if (!model_id || model_id[0] == '\0') {
        send_json(req, 400,
                  R"({"ok":false,"message":"model_id required"})");
        return;
    }

    bool ok = runtime_manager_model_select(model_id);
    JsonDocument doc;
    doc["ok"]        = ok;
    doc["model_id"]  = model_id;
    doc["backend"]   = runtime_manager_backend_name();
    doc["model_info"] = runtime_manager_model_info();
    if (!ok) doc["message"] = "Model not found or load failed";

    char buf[256];
    serializeJson(doc, buf);
    send_json(req, ok ? 200 : 422, buf);
}

static void handle_load_model(AsyncWebServerRequest* req) {
    // T5-SDK-API: resolve catalog id first, fall back to legacy paths.
    const char* model_id = nullptr;
    String mid_str;

    if (req->hasParam("model_id", true)) {
        mid_str = req->getParam("model_id", true)->value();
        model_id = mid_str.c_str();
    } else if (req->hasParam("model_id")) {
        mid_str = req->getParam("model_id")->value();
        model_id = mid_str.c_str();
    }

    bool ok = false;
    if (model_id && model_id[0]) {
        // Descriptor/FPGA legacy alias
        if (strcmp(model_id, "default-fpga-descriptor") == 0 ||
            strcmp(model_id, "descriptor") == 0) {
            ok = runtime_manager_load_descriptor();
        } else {
            // Catalog-aware selection: persists active id and mirrors labels
            ok = runtime_manager_model_select(model_id);
            if (!ok) {
                // Fallback: try loading as a bare path (legacy TFLite)
                ok = runtime_manager_load_model(MODEL_PATH);
            }
        }
    } else {
        // No id supplied: load whatever is active / legacy
        ok = runtime_manager_load_model(MODEL_PATH);
        model_id = MODEL_STORE_LEGACY_ID;
    }

    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    JsonDocument doc;
    doc["ok"]              = ok;
    doc["model_id"]        = model_id;
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    doc["backend"]         = runtime_manager_backend_name();
    doc["model_info"]      = runtime_manager_model_info();
    if (!ok) doc["message"] = "Model load failed";

    char buf[256];
    serializeJson(doc, buf);
    send_json(req, ok ? 200 : 422, buf);
}

static void handle_remove_model(AsyncWebServerRequest* req) {
    // T5-SDK-API: honor model_id param; fall back to removing active model.
    const char* model_id = nullptr;
    String mid_str;
    if (req->hasParam("model_id", true)) {
        mid_str = req->getParam("model_id", true)->value();
        model_id = mid_str.c_str();
    } else if (req->hasParam("model_id")) {
        mid_str = req->getParam("model_id")->value();
        model_id = mid_str.c_str();
    }

    bool ok = false;
    if (model_id && model_id[0]) {
        ok = model_store_remove(model_id);
        if (!ok) {
            send_json(req, 404,
                      R"({"ok":false,"message":"Model not found"})");
            return;
        }
        // If the removed model was active, also reset the runtime engine.
        char active_id[MODEL_ID_MAX_LEN] = "";
        runtime_manager_active_model_id(active_id, sizeof(active_id));
        if (strcmp(active_id, model_id) == 0) {
            runtime_manager_remove_active_model();
        }
    } else {
        runtime_manager_remove_active_model();
        ok = true;
    }

    JsonDocument doc;
    doc["ok"]      = ok;
    doc["message"] = "Model removed";
    if (model_id && model_id[0]) doc["model_id"] = model_id;
    char buf[128];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_profile(AsyncWebServerRequest* req) {
    JsonDocument doc;
    doc["ok"] = true;
    doc["backend"] = runtime_manager_backend_name();
    doc["model_ready"] = runtime_manager_ready();
    doc["model_info"] = runtime_manager_model_info();
    doc["last_latency_us"] = nullptr;

    char buf[256];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_run_body(AsyncWebServerRequest* req,
                            uint8_t* data,
                            size_t len,
                            size_t index,
                            size_t total) {
    (void)req; (void)total;
    if (index == 0) s_sdk_run_len = 0;
    if (s_sdk_run_len + len > SDK_RUN_BODY_MAX_BYTES) return;
    memcpy(s_sdk_run_buf + s_sdk_run_len, data, len);
    s_sdk_run_len += len;
}

static void handle_run(AsyncWebServerRequest* req) {
    if (s_sdk_run_len == 0 || s_sdk_run_len > SDK_RUN_BODY_MAX_BYTES) {
        send_json(req, 400, R"({"ok":false,"message":"Input size out of range"})");
        return;
    }
    if (!runtime_manager_ready()) {
        const char* backend = runtime_manager_backend_name();
        const bool fpga_unavailable =
            strcmp(backend, "fpga") == 0 ||
            strcmp(backend, "fpga_offload") == 0;
        send_json(req, 503,
                  fpga_unavailable
                      ? R"({"ok":false,"message":"FPGA unavailable"})"
                      : R"({"ok":false,"message":"No model loaded"})");
        return;
    }

    RuntimeRunRequest run_req{s_sdk_run_buf, s_sdk_run_len};
    InferenceResult r = runtime_manager_run(&run_req);

    JsonDocument doc;
    doc["ok"] = r.ok;
    doc["backend"] = runtime_manager_backend_name();
    doc["latency_us"] = (int)r.latency_us;

    if (r.ok) {
        JsonArray outputs = doc["outputs"].to<JsonArray>();
        JsonObject out = outputs.add<JsonObject>();
        out["name"] = "output0";
        out["dtype"] = "float32";
        if (r.num_outputs > 0) {
            JsonArray shape = out["shape"].to<JsonArray>();
            shape.add((int)r.num_outputs);
            JsonArray data = out["data"].to<JsonArray>();
            for (size_t i = 0; i < r.num_outputs && i < 64; i++) data.add(r.raw_outputs[i]);
        } else {
            JsonArray shape = out["shape"].to<JsonArray>();
            shape.add(1);
            JsonArray data = out["data"].to<JsonArray>();
            data.add(r.class_id);
            out["dtype"] = "int32";
        }
        doc["compat"]["class_id"] = r.class_id;
        doc["compat"]["label"] = r.label;
        if (r.num_outputs > 0) doc["compat"]["confidence"] = r.confidence;
    } else {
        doc["message"] = r.error_msg;
    }

    char buf[768];
    serializeJson(doc, buf);
    send_json(req, r.ok ? 200 : 400, buf);
}

static void handle_select_body(AsyncWebServerRequest* req,
                                uint8_t* data,
                                size_t len,
                                size_t index,
                                size_t /*total*/) {
    (void)req;
    if (index == 0) s_select_body_len = 0;
    if (s_select_body_len + len > SDK_SELECT_BODY_MAX) return;
    memcpy(s_select_body_buf + s_select_body_len, data, len);
    s_select_body_len += len;
    s_select_body_buf[s_select_body_len] = '\0';
}

} // namespace

void sdk_api_register_routes(AsyncWebServer& server) {
    server.on("/api/v1/session/connect", HTTP_POST, handle_connect);
    server.on("/api/v1/session/disconnect", HTTP_POST, handle_disconnect);
    server.on("/api/v1/device/info", HTTP_GET, handle_device_info);
    server.on("/api/v1/device/health", HTTP_GET, handle_health);
    server.on("/api/v1/models", HTTP_GET, handle_models);
    server.on("/api/v1/models/select", HTTP_POST,
              handle_select_model, nullptr, handle_select_body);
    server.on("/api/v1/runtime/load", HTTP_POST, handle_load_model);
    server.on("/api/v1/runtime/profile", HTTP_GET, handle_profile);
    server.on("/api/v1/models", HTTP_DELETE, handle_remove_model);
    server.on("/api/v1/runtime/run", HTTP_POST, handle_run, nullptr, handle_run_body);
}
