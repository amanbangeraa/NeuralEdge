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
bool fpga_spi_write(const uint8_t* data, size_t len);

// Stream two non-contiguous buffers (weights then biases) in ONE CS assertion.
// Keeps CS low across both transfers so the FPGA sees them as one stream.
bool fpga_spi_write2(const uint8_t* part1, size_t len1,
                     const uint8_t* part2, size_t len2);

// Release the SPI device and bus. Mostly useful for tests/reconfiguration.
void fpga_spi_deinit();
