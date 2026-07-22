#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

// Initialise the ESP32 SPI master link used for FPGA weight/bias streams.
// Safe to call repeatedly; subsequent calls are no-ops after success.
void fpga_spi_init();

// Returns true once the SPI bus/device have been initialised.
bool fpga_spi_ready();

// Stream a contiguous weight/bias byte buffer to the FPGA SPI slave.
// The FPGA auto-increments its write address while CS is asserted across
// one or more transactions for the active command phase.
bool fpga_spi_write(const uint8_t* data, size_t len);

// Release the SPI device and bus. Mostly useful for tests/reconfiguration.
void fpga_spi_deinit();
