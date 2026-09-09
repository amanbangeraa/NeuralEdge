#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

// Initialise the ESP32 SPI master (full-duplex) for the FPGA transport.
// Safe to call repeatedly; subsequent calls are no-ops after success.
void fpga_spi_init();

// Returns true once the SPI bus/device have been initialised.
bool fpga_spi_ready();

// Full-duplex transfer of `len` bytes.
//   tx_data == nullptr  -> clock out 0xFF padding on MOSI
//   rx_data == nullptr  -> discard MISO bytes
// len must be <= FPGA_SPI_MAX_TRANSFER_BYTES per call.
bool fpga_spi_transfer(const uint8_t* tx_data, uint8_t* rx_data, size_t len);

// Write-only helper: streams `data` on MOSI, discards MISO.
// Automatically chunks into FPGA_SPI_MAX_TRANSFER_BYTES transactions.
bool fpga_spi_write(const uint8_t* data, size_t len);

// Release the SPI device and bus.
void fpga_spi_deinit();
