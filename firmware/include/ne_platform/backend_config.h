#pragma once

// ============================================================
//  NeuralEdge FPGA Accelerator — full-SPI configuration
//
//  All communication (commands, activations, weights, ACK/DONE)
//  goes over one SPI bus.  UART2 is no longer used.
//
//  PMOD JA wiring:
//    JA1 = MOSI  (ESP32 GPIO13 -> FPGA)
//    JA2 = MISO  (FPGA -> ESP32 GPIO12)
//    JA3 = SCK   (ESP32 GPIO14 -> FPGA)
//    JA4 = CS_n  (ESP32 GPIO15 -> FPGA, active low)
// ============================================================

#define FPGA_SPI_HOST      HSPI_HOST
#define FPGA_SPI_SCK_PIN   14      // ESP32 SCK   -> FPGA JA3
#define FPGA_SPI_MOSI_PIN  13      // ESP32 MOSI  -> FPGA JA1
#define FPGA_SPI_MISO_PIN  12      // ESP32 MISO  <- FPGA JA2
#define FPGA_SPI_CS_PIN    15      // ESP32 CS_n  -> FPGA JA4

// 4 MHz: spi_transport.v specifies SCK <= 8 MHz.
// At 4 MHz, FPGA @ 100 MHz gets 25 cycles per SCK edge — safe margin
// for double-flop synchroniser + sequencer processing.
#define FPGA_SPI_CLOCK_HZ           4000000
#define FPGA_SPI_MAX_TRANSFER_BYTES 4096

#define FPGA_INPUT_MAX_BYTES        4096   // max input activation bytes per layer
#define FPGA_RESPONSE_TIMEOUT_MS    2000
#define FPGA_HANDSHAKE_BYTE         0xA5
