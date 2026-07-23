#pragma once

#include "backend.h"
#include "runtime_manager.h"

struct SchedulerConfig {
    bool allow_fallback;
    bool prefer_fpga;
};

const BackendInterface* scheduler_select_backend(const SchedulerConfig* config);
