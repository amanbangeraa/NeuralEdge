#pragma once

#include <stddef.h>
#include <stdint.h>

bool device_storage_init();
size_t device_storage_free_bytes();
size_t device_storage_total_bytes();
