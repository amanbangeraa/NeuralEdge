#include "ne_device/device_status.h"

#include "inference_engine.h"

#include <Arduino.h>
#include <ESP.h>

void device_status_read(DeviceStatusSnapshot* out) {
    if (!out) return;

    out->ok = true;
    out->model_ready = inference_engine_ready();
    out->fpga_link = inference_engine_fpga_link_ready();
    out->model_info = inference_engine_model_info();
    out->active_backend = inference_engine_backend_name();
    out->free_heap = ESP.getFreeHeap();
    out->uptime_s = millis() / 1000;
}

const char* device_platform_name() {
    return "NeuralEdge ESP32 Runtime Manager";
}

const char* device_api_version() {
    return "v1";
}
