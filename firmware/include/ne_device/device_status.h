#pragma once

#include <stdint.h>

struct DeviceStatusSnapshot {
    bool ok;
    bool model_ready;
    bool fpga_link;
    const char* model_info;
    const char* active_backend;
    uint32_t free_heap;
    uint32_t uptime_s;
};

void device_status_read(DeviceStatusSnapshot* out);
const char* device_platform_name();
const char* device_api_version();
