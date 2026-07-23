#include "ne_runtime/profiler.h"

#include <string.h>

static ProfileMetrics s_metrics{};

void profiler_record_run(uint32_t latency_us) {
    s_metrics.last_latency_us = latency_us;
    if (s_metrics.run_count == 0) {
        s_metrics.min_latency_us = latency_us;
        s_metrics.max_latency_us = latency_us;
    } else {
        if (latency_us < s_metrics.min_latency_us) s_metrics.min_latency_us = latency_us;
        if (latency_us > s_metrics.max_latency_us) s_metrics.max_latency_us = latency_us;
    }
    s_metrics.run_count++;
}

void profiler_get_metrics(ProfileMetrics* out) {
    if (out) *out = s_metrics;
}

void profiler_reset() {
    memset(&s_metrics, 0, sizeof(s_metrics));
}
