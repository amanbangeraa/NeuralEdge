#pragma once

#include <driver/uart.h>

// FPGA Accelerator Link Configuration
#define FPGA_UART_NUM      UART_NUM_2
#define FPGA_UART_TX_PIN   25      // ESP32 TX -> FPGA RX
#define FPGA_UART_RX_PIN   26      // ESP32 RX <- FPGA TX
#define FPGA_UART_BAUD     2000000
#define FPGA_NPU_UART_BAUD 2000000
#define FPGA_UART_BUF_SIZE 4096

#define FPGA_SPI_HOST      HSPI_HOST
#define FPGA_SPI_SCK_PIN   14      // ESP32 SCK  -> FPGA JA3
#define FPGA_SPI_MOSI_PIN  13      // ESP32 MOSI -> FPGA JA4
#define FPGA_SPI_MISO_PIN  12      // ESP32 MISO <- FPGA JA7
#define FPGA_SPI_CS_PIN    15      // ESP32 CS_n -> FPGA JA8
#define FPGA_SPI_CLOCK_HZ  8000000
#define FPGA_SPI_MAX_TRANSFER_BYTES 4096

#define FPGA_INPUT_MAX_BYTES     1024
#define FPGA_RESPONSE_TIMEOUT_MS 500
#define FPGA_HANDSHAKE_BYTE      0xA5
