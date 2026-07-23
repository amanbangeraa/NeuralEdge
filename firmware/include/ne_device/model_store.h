#pragma once

#include <stddef.h>
#include <stdint.h>

bool model_store_save_tflite(const uint8_t* data, size_t len);
bool model_store_save_descriptor(const char* json, size_t len);
bool model_store_exists(const char* model_id);
bool model_store_remove(const char* model_id);
