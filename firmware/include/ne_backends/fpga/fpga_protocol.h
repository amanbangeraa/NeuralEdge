#pragma once

#include <stdint.h>

// Command ABI definitions for FPGA NPU Communication
#define FPGA_CMD_MAGIC 0x4E505530  // "NPU0"

struct FpgaCommandHeader {
    uint32_t magic;
    uint8_t opcode;
    uint16_t length;
    uint8_t checksum;
};
