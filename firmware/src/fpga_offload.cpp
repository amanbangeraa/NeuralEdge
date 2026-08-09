#include "fpga_offload.h"

#include "fpga_accel.h"
#include "fpga_spi.h"

#include <Arduino.h>
#include "driver/uart.h"

namespace {
    bool s_ready = false;

    void put_u32_le(uint8_t* p, uint32_t v) {
        p[0] = (uint8_t)(v & 0xFFu);
        p[1] = (uint8_t)((v >> 8) & 0xFFu);
        p[2] = (uint8_t)((v >> 16) & 0xFFu);
        p[3] = (uint8_t)((v >> 24) & 0xFFu);
    }

    bool uart_write_all(const uint8_t* data, size_t len, uint32_t timeout_ms) {
        if (!s_ready) return false;
        if (!data && len != 0) return false;

        size_t offset = 0;
        while (offset < len) {
            int written = uart_write_bytes(FPGA_UART_NUM,
                                           (const char*)(data + offset),
                                           len - offset);
            if (written <= 0) {
                Serial.printf("[FPGA OFFLOAD] UART write failed at %u/%u\n",
                              (unsigned)offset, (unsigned)len);
                return false;
            }
            offset += (size_t)written;
        }

        esp_err_t err = uart_wait_tx_done(FPGA_UART_NUM, pdMS_TO_TICKS(timeout_ms));
        if (err != ESP_OK) {
            Serial.printf("[FPGA OFFLOAD] UART TX drain timeout after %u ms\n",
                          (unsigned)timeout_ms);
            return false;
        }
        return true;
    }

    bool uart_read_exact(uint8_t* data, size_t len, uint32_t timeout_ms) {
        if (!s_ready) return false;
        if (!data && len != 0) return false;

        const TickType_t start = xTaskGetTickCount();
        const TickType_t total = pdMS_TO_TICKS(timeout_ms);
        size_t offset = 0;

        while (offset < len) {
            TickType_t elapsed = xTaskGetTickCount() - start;
            if (elapsed >= total) {
                Serial.printf("[FPGA OFFLOAD] UART read timeout at %u/%u\n",
                              (unsigned)offset, (unsigned)len);
                return false;
            }

            int got = uart_read_bytes(FPGA_UART_NUM,
                                      data + offset,
                                      len - offset,
                                      total - elapsed);
            if (got > 0) {
                offset += (size_t)got;
            }
        }
        return true;
    }

    bool wait_status(uint8_t expected, uint32_t timeout_ms) {
        uint8_t status = 0;
        if (!uart_read_exact(&status, 1, timeout_ms)) return false;

        if (status == FPGA_STATUS_NACK_ERR) {
            Serial.println("[FPGA OFFLOAD] FPGA returned NACK_ERR");
            return false;
        }
        if (status != expected) {
            Serial.printf("[FPGA OFFLOAD] Unexpected status 0x%02X, expected 0x%02X\n",
                          status, expected);
            return false;
        }
        return true;
    }

    bool command_expects_weights(const FpgaNpuCommand& cmd) {
        return cmd.weight_bytes > 0 &&
               (cmd.flags & FPGA_FLAG_USE_CACHED_WEIGHTS) == 0;
    }
} // namespace

void fpga_offload_init() {
    if (s_ready) return;

    fpga_accel_init();
    fpga_spi_init();

    s_ready = fpga_accel_ready() && fpga_spi_ready();
    if (s_ready) {
        fpga_offload_flush_rx();
        Serial.println("[FPGA OFFLOAD] ready");
    } else {
        Serial.println("[FPGA OFFLOAD] init FAILED");
    }
}

bool fpga_offload_ready() {
    return s_ready;
}

void fpga_offload_flush_rx() {
    if (!fpga_accel_ready()) return;
    uart_flush_input(FPGA_UART_NUM);
}

void fpga_offload_build_packet(const FpgaNpuCommand& cmd,
                               uint8_t out_packet[FPGA_NPU_CMD_BYTES]) {
    if (!out_packet) return;

    for (size_t i = 0; i < FPGA_NPU_CMD_BYTES; ++i) {
        out_packet[i] = 0;
    }

    out_packet[0] = FPGA_NPU_MAGIC;
    out_packet[1] = FPGA_NPU_VERSION;
    out_packet[2] = cmd.op;
    out_packet[3] = cmd.flags;
    put_u32_le(&out_packet[4], cmd.M);
    put_u32_le(&out_packet[8], cmd.N);
    put_u32_le(&out_packet[12], cmd.K);
    put_u32_le(&out_packet[16], cmd.in_h);
    put_u32_le(&out_packet[20], cmd.in_w);
    put_u32_le(&out_packet[24], cmd.kernel_h);
    put_u32_le(&out_packet[28], cmd.kernel_w);
    put_u32_le(&out_packet[32], cmd.stride_h);
    put_u32_le(&out_packet[36], cmd.stride_w);
    put_u32_le(&out_packet[40], cmd.weight_bytes);
    put_u32_le(&out_packet[44], cmd.in_act_bytes);
    put_u32_le(&out_packet[48], cmd.out_act_bytes);
    out_packet[52] = (uint8_t)cmd.input_zero_point;
    out_packet[53] = (uint8_t)cmd.output_zero_point;
    put_u32_le(&out_packet[54], (uint32_t)cmd.requant_multiplier);
    out_packet[58] = (uint8_t)cmd.requant_shift;
    out_packet[59] = (uint8_t)cmd.act_min;
    out_packet[60] = (uint8_t)cmd.act_max;
    out_packet[61] = cmd.pad_h;
    out_packet[62] = cmd.pad_w;

    uint8_t checksum = 0;
    for (size_t i = 0; i < FPGA_NPU_CMD_BYTES - 1; ++i) {
        checksum ^= out_packet[i];
    }
    out_packet[63] = checksum;
}

bool fpga_offload_send_command(const FpgaNpuCommand& cmd, uint32_t timeout_ms) {
    if (!s_ready) return false;

    uint8_t packet[FPGA_NPU_CMD_BYTES];
    fpga_offload_build_packet(cmd, packet);

    fpga_offload_flush_rx();
    if (!uart_write_all(packet, sizeof(packet), timeout_ms)) return false;
    if (!wait_status(FPGA_STATUS_ACK_OK, timeout_ms)) return false;

    // Control-only ops (PING, RESET, ARGMAX, RELU, RELU6) have no weight/input/output
    // phases — the FPGA goes straight to S_DONE_SEND after ACK.
    // Drain that DONE byte here so it doesn't leak into the next operation.
    uint8_t op = cmd.op;
    bool control_only = (op == FPGA_OP_PING   || op == FPGA_OP_RESET  ||
                         op == FPGA_OP_ARGMAX  || op == FPGA_OP_RELU   ||
                         op == FPGA_OP_RELU6);
    if (control_only) {
        uint8_t done = 0;
        uart_read_bytes(FPGA_UART_NUM, &done, 1, pdMS_TO_TICKS(200));
        // don't fail if DONE doesn't arrive — flush and continue
        fpga_offload_flush_rx();
    }
    return true;
}

bool fpga_offload_load_weights(const uint8_t* weights, size_t len, uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!weights && len != 0) return false;
    if (len == 0) return true;

    if (!fpga_spi_write(weights, len)) return false;
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

// Send two non-contiguous SPI chunks as one logical weight stream.
// The FPGA's SPI address counter persists across CS cycles within the same
// weight phase, so part1 (weights) followed by part2 (biases) lands correctly.
bool fpga_offload_load_weights_two(const uint8_t* part1, size_t len1,
                                   const uint8_t* part2, size_t len2,
                                   uint32_t timeout_ms) {
    if (!s_ready) return false;
    // Single CS assertion for both buffers — FPGA sees one contiguous stream.
    // This prevents the SPI 'done' signal from firing after part1 alone.
    uart_flush_input(FPGA_UART_NUM);
    if (!fpga_spi_write2(part1, len1, part2, len2)) return false;
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

bool fpga_offload_stream_input(const uint8_t* input, size_t len, uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!input && len != 0) return false;
    if (len == 0) return true;

    if (!uart_write_all(input, len, timeout_ms)) return false;
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

bool fpga_offload_read_output(uint8_t* output, size_t len, uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!output && len != 0) return false;

    if (len > 0 && !uart_read_exact(output, len, timeout_ms)) return false;
    return wait_status(FPGA_STATUS_DONE, timeout_ms);
}

bool fpga_offload_run_layer(const FpgaNpuCommand& cmd,
                            const uint8_t* weights,
                            size_t weight_len,
                            const uint8_t* input,
                            size_t input_len,
                            uint8_t* output,
                            size_t output_len,
                            uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (cmd.weight_bytes != weight_len) {
        Serial.printf("[FPGA OFFLOAD] weight length mismatch: cmd=%u actual=%u\n",
                      (unsigned)cmd.weight_bytes, (unsigned)weight_len);
        return false;
    }
    if (cmd.in_act_bytes != input_len) {
        Serial.printf("[FPGA OFFLOAD] input length mismatch: cmd=%u actual=%u\n",
                      (unsigned)cmd.in_act_bytes, (unsigned)input_len);
        return false;
    }
    if (cmd.out_act_bytes != output_len) {
        Serial.printf("[FPGA OFFLOAD] output length mismatch: cmd=%u actual=%u\n",
                      (unsigned)cmd.out_act_bytes, (unsigned)output_len);
        return false;
    }

    if (!fpga_offload_send_command(cmd, timeout_ms)) return false;
    if (command_expects_weights(cmd) &&
        !fpga_offload_load_weights(weights, weight_len, timeout_ms)) {
        return false;
    }
    if (input_len > 0 && !fpga_offload_stream_input(input, input_len, timeout_ms)) {
        return false;
    }
    return fpga_offload_read_output(output, output_len, timeout_ms);
}
