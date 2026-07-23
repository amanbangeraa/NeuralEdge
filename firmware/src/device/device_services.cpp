#include "ne_device/device_info.h"
#include "ne_device/health.h"
#include "ne_device/metrics.h"
#include "ne_device/storage.h"
#include "ne_runtime/profiler.h"
#include "inference_engine.h"

#include <Arduino.h>
#include <ESP.h>
#include <LittleFS.h>

void device_info_get(DeviceInfo* info) {
    if (!info) return;
    info->platform_name = "NeuralEdge ESP32 Runtime Manager";
    info->api_version = "v1";
    info->runtime_role = "runtime_manager";
    info->accelerator = "basys3_fpga_npu";
}

void device_health_read(DeviceHealth* health) {
    if (!health) return;
    health->ok = true;
    health->free_heap = ESP.getFreeHeap();
    health->uptime_s = millis() / 1000;
    health->storage_ok = LittleFS.begin();
    health->fpga_link_ok = inference_engine_fpga_link_ready();
}

void device_metrics_get(DeviceMetrics* metrics) {
    if (!metrics) return;
    ProfileMetrics pm{};
    profiler_get_metrics(&pm);
    metrics->total_inferences = pm.run_count;
    metrics->last_latency_us = pm.last_latency_us;
    metrics->free_heap_bytes = ESP.getFreeHeap();
}

bool device_storage_init() {
    return LittleFS.begin(true);
}

size_t device_storage_free_bytes() {
    return LittleFS.totalBytes() - LittleFS.usedBytes();
}

size_t device_storage_total_bytes() {
    return LittleFS.totalBytes();
}
