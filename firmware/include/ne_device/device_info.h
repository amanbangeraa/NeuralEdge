#pragma once

#include "device_status.h"

struct DeviceInfo {
    const char* platform_name;
    const char* api_version;
    const char* runtime_role;
    const char* accelerator;
};

void device_info_get(DeviceInfo* info);
