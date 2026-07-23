#include "ne_api/sdk_api.h"

#include "config.h"
#include "ne_device/device_status.h"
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
    StaticJsonDocument<512> doc;
    doc["ok"] = true;
    JsonArray models = doc.createNestedArray("models");

    if (LittleFS.exists(MODEL_PATH)) {
        JsonObject model = models.createNestedObject();
        model["id"] = "default-tflite";
        model["format"] = "tflite";
        model["path"] = MODEL_PATH;
        model["loaded"] = runtime_manager_ready() &&
                          strcmp(runtime_manager_backend_name(), "fpga") != 0;
    }

    if (LittleFS.exists(DESCRIPTOR_PATH)) {
        JsonObject model = models.createNestedObject();
        model["id"] = "default-fpga-descriptor";
        model["format"] = "descriptor";
        model["path"] = DESCRIPTOR_PATH;
        model["loaded"] = runtime_manager_ready() &&
                          strcmp(runtime_manager_backend_name(), "fpga") == 0;
    }

    doc["active_backend"] = runtime_manager_backend_name();
    doc["model_info"] = runtime_manager_model_info();

    char buf[512];
    serializeJson(doc, buf);
    send_json(req, 200, buf);
}

static void handle_load_model(AsyncWebServerRequest* req) {
    bool ok = false;
    const char* model_id = "default-tflite";

    if (req->hasParam("model_id", true)) {
        model_id = req->getParam("model_id", true)->value().c_str();
    } else if (req->hasParam("model_id")) {
        model_id = req->getParam("model_id")->value().c_str();
    }

    if (strcmp(model_id, "default-fpga-descriptor") == 0 ||
        strcmp(model_id, "descriptor") == 0) {
        ok = runtime_manager_load_descriptor();
    } else {
        ok = runtime_manager_load_model(MODEL_PATH);
    }

    StaticJsonDocument<256> doc;
    doc["ok"] = ok;
    doc["model_id"] = model_id;
    doc["backend"] = runtime_manager_backend_name();
    doc["model_info"] = runtime_manager_model_info();
    if (!ok) doc["message"] = "Model load failed";

    char buf[256];
    serializeJson(doc, buf);
    send_json(req, ok ? 200 : 422, buf);
}

static void handle_remove_model(AsyncWebServerRequest* req) {
    (void)req;
    runtime_manager_remove_active_model();
    send_json(req, 200, R"({"ok":true,"message":"Model removed"})");
}

static void handle_profile(AsyncWebServerRequest* req) {
    StaticJsonDocument<256> doc;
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
        send_json(req, 503, R"({"ok":false,"message":"No model loaded"})");
        return;
    }

    RuntimeRunRequest run_req{s_sdk_run_buf, s_sdk_run_len};
    InferenceResult r = runtime_manager_run(&run_req);

    StaticJsonDocument<768> doc;
    doc["ok"] = r.ok;
    doc["backend"] = runtime_manager_backend_name();
    doc["latency_us"] = (int)r.latency_us;

    if (r.ok) {
        JsonArray outputs = doc.createNestedArray("outputs");
        JsonObject out = outputs.createNestedObject();
        out["name"] = "output0";
        out["dtype"] = "float32";
        if (r.num_outputs > 0) {
            JsonArray shape = out.createNestedArray("shape");
            shape.add((int)r.num_outputs);
            JsonArray data = out.createNestedArray("data");
            for (size_t i = 0; i < r.num_outputs && i < 64; i++) data.add(r.raw_outputs[i]);
        } else {
            JsonArray shape = out.createNestedArray("shape");
            shape.add(1);
            JsonArray data = out.createNestedArray("data");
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

} // namespace

void sdk_api_register_routes(AsyncWebServer& server) {
    server.on("/api/v1/session/connect", HTTP_POST, handle_connect);
    server.on("/api/v1/session/disconnect", HTTP_POST, handle_disconnect);
    server.on("/api/v1/device/info", HTTP_GET, handle_device_info);
    server.on("/api/v1/device/health", HTTP_GET, handle_health);
    server.on("/api/v1/models", HTTP_GET, handle_models);
    server.on("/api/v1/runtime/load", HTTP_POST, handle_load_model);
    server.on("/api/v1/runtime/profile", HTTP_GET, handle_profile);
    server.on("/api/v1/models", HTTP_DELETE, handle_remove_model);
    server.on("/api/v1/runtime/run", HTTP_POST, handle_run, nullptr, handle_run_body);
}
