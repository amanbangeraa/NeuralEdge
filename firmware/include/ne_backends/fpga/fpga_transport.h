#pragma once

#include <stddef.h>
#include <stdint.h>

bool fpga_transport_init();
bool fpga_transport_send(const uint8_t* data, size_t len);
bool fpga_transport_recv(uint8_t* buffer, size_t max_len, uint32_t timeout_ms);
