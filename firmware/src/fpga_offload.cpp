// fpga_offload.cpp — Full-SPI NeuralEdge NPU transport
//
// All communication with the Basys3 now goes over a single SPI bus.
// UART2 is no longer used.
//
// Protocol recap (matches spi_transport.v + sequencer.v):
//
//   send_command(64 bytes MOSI)  -> read 1-byte ACK on MISO
//   [weight phase]
//     spi_write(weight bytes MOSI) -> read 1-byte ACK on MISO
//   [input phase]
//     spi_write(input bytes MOSI)  -> read 1-byte ACK on MISO
//   [output phase — if STREAM_OUTPUT]
//     read N output bytes on MISO  + 1-byte DONE on MISO
//   [no weight/input/output]
//     read 1-byte DONE on MISO immediately after ACK
//
// SPI is full-duplex: every byte clocked out on MOSI simultaneously
// clocks a byte in on MISO.  For phases where we only care about one
// direction, the other is dummy (0xFF out / ignore in).
//
// The FPGA MISO shifts out the ACK/DONE byte *while* we clock in the
// last byte of the preceding phase, so we read the response in the
// transaction that immediately follows.

#include "fpga_offload.h"
#include "fpga_spi.h"
#include "config.h"

#include <Arduino.h>
#include <string.h>

namespace {
    bool s_ready = false;

    void mark_link_failed() {
        // Log warning without dropping s_ready flag
        Serial.println("[FPGA OFFLOAD] warning: SPI transaction failed");
    }

    // -----------------------------------------------------------------------
    // Low-level SPI helpers
    // -----------------------------------------------------------------------

    // Transfer `len` bytes: clock out `tx` on MOSI, capture into `rx`.
    // Either pointer may be nullptr (nullptr tx sends 0xFF; nullptr rx discards).
    bool spi_transfer(const uint8_t* tx, uint8_t* rx, size_t len) {
        if (len == 0) return true;

        // Build a temporary buffer when tx is nullptr (send 0xFF padding)
        // or when rx is nullptr (discard).  For large buffers we chunk.
        const size_t CHUNK = FPGA_SPI_MAX_TRANSFER_BYTES;
        static uint8_t pad_buf[FPGA_SPI_MAX_TRANSFER_BYTES];

        size_t off = 0;
        while (off < len) {
            size_t n = len - off;
            if (n > CHUNK) n = CHUNK;

            const uint8_t* tx_ptr = tx ? (tx + off) : nullptr;
            uint8_t*       rx_ptr = rx ? (rx + off) : nullptr;

            if (!fpga_spi_transfer(tx_ptr, rx_ptr, n)) {
                mark_link_failed();
                return false;
            }
            off += n;
        }
        return true;
    }

    // Read exactly `len` bytes from MISO (clock out 0xFF on MOSI).
    bool spi_read(uint8_t* rx, size_t len) {
        return spi_transfer(nullptr, rx, len);
    }

    // Write `len` bytes on MOSI, discard MISO.
    bool spi_write_only(const uint8_t* tx, size_t len) {
        return spi_transfer(tx, nullptr, len);
    }

    // Wait for a specific 1-byte status response from the FPGA.
    // The FPGA clocks the response byte out on MISO.  We send 0xFF.
    bool wait_status(uint8_t expected, uint32_t timeout_ms) {
        // The FPGA prepares the response byte as soon as it completes the
        // previous phase.  Poll in small reads — typically one read suffices.
        // Give the FPGA sequencer time to process and load tx_shift before
        // we begin clocking MISO reads.
        delayMicroseconds(200);

        const uint32_t deadline = millis() + timeout_ms;
        uint8_t status = 0;

        do {
            if (!spi_read(&status, 1)) return false;
            if (status == FPGA_STATUS_NACK_ERR) {
                Serial.printf("[FPGA OFFLOAD] FPGA returned NACK_ERR (expected 0x%02X)\n", expected);
                mark_link_failed();
                return false;
            }
            if (status == expected) return true;
            // 0xFF means the FPGA hasn't shifted a response byte yet
            // (MISO idles high).  Wait and retry.
            if (status == 0xFF) {
                delayMicroseconds(100);
            } else {
                Serial.printf("[FPGA OFFLOAD] Unexpected status 0x%02X, expected 0x%02X\n",
                              status, expected);
                mark_link_failed();
                return false;
            }
        } while (millis() < deadline);

        Serial.printf("[FPGA OFFLOAD] status timeout waiting for 0x%02X after %u ms\n",
                      expected, timeout_ms);
        mark_link_failed();
        return false;
    }

    void put_u32_le(uint8_t* p, uint32_t v) {
        p[0] = (uint8_t)(v);
        p[1] = (uint8_t)(v >> 8);
        p[2] = (uint8_t)(v >> 16);
        p[3] = (uint8_t)(v >> 24);
    }

    bool command_expects_weights(const FpgaNpuCommand& cmd) {
        return cmd.weight_bytes > 0 &&
               (cmd.flags & FPGA_FLAG_USE_CACHED_WEIGHTS) == 0;
    }
} // namespace

// ---------------------------------------------------------------------------
void fpga_offload_init() {
    if (s_ready) return;

    fpga_spi_init();

    s_ready = fpga_spi_ready();
    if (s_ready) {
        Serial.println("[FPGA OFFLOAD] ready (full-SPI mode)");
    } else {
        Serial.println("[FPGA OFFLOAD] init FAILED — SPI not ready");
    }
}

bool fpga_offload_ready() { return s_ready; }

bool fpga_offload_link_ready() {
    if (!s_ready) fpga_offload_init();
    return s_ready;
}

void fpga_offload_flush_rx() {
    // Nothing to flush in SPI mode — the bus is synchronous.
}

// ---------------------------------------------------------------------------
void fpga_offload_build_packet(const FpgaNpuCommand& cmd,
                               uint8_t out_packet[FPGA_NPU_CMD_BYTES]) {
    memset(out_packet, 0, FPGA_NPU_CMD_BYTES);

    out_packet[0] = FPGA_NPU_MAGIC;
    out_packet[1] = FPGA_NPU_VERSION;
    out_packet[2] = cmd.op;
    out_packet[3] = cmd.flags;
    put_u32_le(&out_packet[4],  cmd.M);
    put_u32_le(&out_packet[8],  cmd.N);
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

    uint8_t chk = 0;
    for (size_t i = 0; i < FPGA_NPU_CMD_BYTES - 1; i++) chk ^= out_packet[i];
    out_packet[63] = chk;
}

// ---------------------------------------------------------------------------
bool fpga_offload_send_command(const FpgaNpuCommand& cmd, uint32_t timeout_ms) {
    if (!s_ready) return false;

    uint8_t packet[FPGA_NPU_CMD_BYTES];
    fpga_offload_build_packet(cmd, packet);

    // Clock out the 64-byte command on MOSI
    if (!spi_write_only(packet, sizeof(packet))) return false;

    // Read ACK from MISO
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

// ---------------------------------------------------------------------------
bool fpga_offload_load_weights(const uint8_t* weights, size_t len,
                               uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!weights && len != 0) return false;
    if (len == 0) return true;

    // Clock out weight bytes on MOSI
    if (!spi_write_only(weights, len)) return false;

    // FPGA sends ACK after receiving all weight bytes
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

// ---------------------------------------------------------------------------
bool fpga_offload_stream_input(const uint8_t* input, size_t len,
                               uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!input && len != 0) return false;
    if (len == 0) return true;

    if (!spi_write_only(input, len)) return false;
    return wait_status(FPGA_STATUS_ACK_OK, timeout_ms);
}

// ---------------------------------------------------------------------------
bool fpga_offload_read_output(uint8_t* output, size_t len,
                              uint32_t timeout_ms) {
    if (!s_ready) return false;
    if (!output && len != 0) return false;

    // Read output bytes (clock out 0xFF padding on MOSI)
    if (len > 0 && !spi_read(output, len)) return false;

    // FPGA sends DONE after output stream
    return wait_status(FPGA_STATUS_DONE, timeout_ms);
}

// ---------------------------------------------------------------------------
bool fpga_offload_run_layer(const FpgaNpuCommand& cmd,
                            const uint8_t* weights, size_t weight_len,
                            const uint8_t* input,   size_t input_len,
                            uint8_t*       output,  size_t output_len,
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

    if (!fpga_offload_send_command(cmd, timeout_ms)) {
        Serial.println("[FPGA OFFLOAD] send_command failed");
        return false;
    }
    if (command_expects_weights(cmd) &&
        !fpga_offload_load_weights(weights, weight_len, timeout_ms)) {
        Serial.println("[FPGA OFFLOAD] load_weights failed");
        return false;
    }
    if (input_len  > 0 &&
        !fpga_offload_stream_input(input, input_len, timeout_ms)) {
        Serial.println("[FPGA OFFLOAD] stream_input failed");
        return false;
    }
    if (!fpga_offload_read_output(output, output_len, timeout_ms)) {
        Serial.println("[FPGA OFFLOAD] read_output failed");
        return false;
    }
    return true;
}
