#pragma once

#include <stddef.h>

void device_log_info(const char* msg);
void device_log_error(const char* msg);
size_t device_log_read_recent(char* buffer, size_t max_len);
