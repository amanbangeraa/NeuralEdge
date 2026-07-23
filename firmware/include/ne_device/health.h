#pragma once

#include <stdint.h>

struct DeviceHealth {
    bool ok;
    uint32_t free_heap;
    uint32_t uptime_s;
    bool storage_ok;
    bool fpga_link_ok;
};

void device_health_read(DeviceHealth* health);
