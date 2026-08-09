#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#include "config.h"

static constexpr uint8_t FPGA_NPU_MAGIC = 0xA5;
static constexpr uint8_t FPGA_NPU_VERSION = 0x01;
static constexpr size_t FPGA_NPU_CMD_BYTES = 64;

static constexpr uint8_t FPGA_OP_GEMM = 0x01;
static constexpr uint8_t FPGA_OP_DWCONV = 0x02;
static constexpr uint8_t FPGA_OP_MAXPOOL = 0x03;
static constexpr uint8_t FPGA_OP_AVGPOOL = 0x04;
static constexpr uint8_t FPGA_OP_LDW = 0x05;
static constexpr uint8_t FPGA_OP_PING = 0x07;
static constexpr uint8_t FPGA_OP_RESET = 0x08;
static constexpr uint8_t FPGA_OP_ARGMAX = 0x09;
static constexpr uint8_t FPGA_OP_RELU = 0x0A;
static constexpr uint8_t FPGA_OP_RELU6 = 0x0B;

static constexpr uint8_t FPGA_STATUS_ACK_OK = 0x06;
static constexpr uint8_t FPGA_STATUS_NACK_ERR = 0x15;
static constexpr uint8_t FPGA_STATUS_DONE = 0x0D;

static constexpr uint8_t FPGA_FLAG_USE_CACHED_WEIGHTS = 0x01;
static constexpr uint8_t FPGA_FLAG_STREAM_INPUT = 0x02;
static constexpr uint8_t FPGA_FLAG_STREAM_OUTPUT = 0x04;
static constexpr uint8_t FPGA_FLAG_LAST_TILE = 0x08;
static constexpr uint8_t FPGA_FLAG_HAS_BIAS = 0x10;

struct FpgaNpuCommand {
    uint8_t op = 0;
    uint8_t flags = 0;
    uint32_t M = 0;
    uint32_t N = 0;
    uint32_t K = 0;
    uint32_t in_h = 0;
    uint32_t in_w = 0;
    uint32_t kernel_h = 0;
    uint32_t kernel_w = 0;
    uint32_t stride_h = 0;
    uint32_t stride_w = 0;
    uint32_t weight_bytes = 0;
    uint32_t in_act_bytes = 0;
    uint32_t out_act_bytes = 0;
    int8_t input_zero_point = 0;
    int8_t output_zero_point = 0;
    int32_t requant_multiplier = 0;
    int8_t requant_shift = 0;
    int8_t act_min = -128;
    int8_t act_max = 127;
    uint8_t pad_h = 0;
    uint8_t pad_w = 0;
};

void fpga_offload_init();
bool fpga_offload_ready();
void fpga_offload_flush_rx();

void fpga_offload_build_packet(const FpgaNpuCommand& cmd,
                               uint8_t out_packet[FPGA_NPU_CMD_BYTES]);

bool fpga_offload_send_command(const FpgaNpuCommand& cmd, uint32_t timeout_ms);
bool fpga_offload_load_weights(const uint8_t* weights, size_t len, uint32_t timeout_ms);
bool fpga_offload_load_weights_two(const uint8_t* part1, size_t len1,
                                   const uint8_t* part2, size_t len2,
                                   uint32_t timeout_ms);
bool fpga_offload_stream_input(const uint8_t* input, size_t len, uint32_t timeout_ms);
bool fpga_offload_read_output(uint8_t* output, size_t len, uint32_t timeout_ms);

bool fpga_offload_run_layer(const FpgaNpuCommand& cmd,
                            const uint8_t* weights,
                            size_t weight_len,
                            const uint8_t* input,
                            size_t input_len,
                            uint8_t* output,
                            size_t output_len,
                            uint32_t timeout_ms);
