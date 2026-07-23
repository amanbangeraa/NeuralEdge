#pragma once

#include <stdint.h>

struct DeviceMetrics {
    uint32_t total_inferences;
    uint32_t last_latency_us;
    uint32_t free_heap_bytes;
};

void device_metrics_get(DeviceMetrics* metrics);
