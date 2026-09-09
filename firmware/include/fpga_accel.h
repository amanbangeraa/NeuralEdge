#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

// Legacy UART stub — all functions are no-ops.
// The active transport is fpga_offload.cpp / fpga_spi.cpp (full-SPI).
void fpga_accel_init();
bool fpga_accel_ready();
bool fpga_accel_send_input(const uint8_t* bytes, size_t len);
bool fpga_accel_read_class(uint8_t* out_class, uint32_t timeout_ms);
void fpga_accel_flush_rx();
bool fpga_accel_ping();
