#pragma once

#include <stdint.h>

struct ProfileMetrics {
    uint32_t last_latency_us;
    uint32_t min_latency_us;
    uint32_t max_latency_us;
    uint32_t run_count;
};

void profiler_record_run(uint32_t latency_us);
void profiler_get_metrics(ProfileMetrics* out);
void profiler_reset();
