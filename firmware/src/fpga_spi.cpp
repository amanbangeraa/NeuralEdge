// fpga_spi.cpp — ESP32 SPI master for full-duplex NeuralEdge NPU transport
//
// Full-duplex mode: MOSI carries commands/activations/weights to the FPGA,
// MISO carries ACK/DONE/output bytes back.  Previously this was HALFDUPLEX
// (weights only, MISO ignored).  The SPI_DEVICE_HALFDUPLEX flag is removed.

#include "fpga_spi.h"
#include "config.h"

#include <Arduino.h>
#include "driver/spi_master.h"
#include "esp_err.h"
#include <string.h>

namespace {
    spi_device_handle_t s_spi  = nullptr;
    bool                s_ready = false;

    // Static TX padding buffer for receive-only transfers
    static uint8_t s_tx_pad[FPGA_SPI_MAX_TRANSFER_BYTES];
    static bool    s_pad_init = false;

    bool add_bus() {
        spi_bus_config_t bus = {};
        bus.mosi_io_num     = FPGA_SPI_MOSI_PIN;
        bus.miso_io_num     = FPGA_SPI_MISO_PIN;
        bus.sclk_io_num     = FPGA_SPI_SCK_PIN;
        bus.quadwp_io_num   = -1;
        bus.quadhd_io_num   = -1;
        bus.max_transfer_sz = FPGA_SPI_MAX_TRANSFER_BYTES;

        esp_err_t err = spi_bus_initialize(FPGA_SPI_HOST, &bus, SPI_DMA_CH_AUTO);
        if (err != ESP_OK && err != ESP_ERR_INVALID_STATE) {
            Serial.printf("[FPGA SPI] spi_bus_initialize failed: %s\n",
                          esp_err_to_name(err));
            return false;
        }
        return true;
    }

    bool add_device() {
        spi_device_interface_config_t dev = {};
        dev.clock_speed_hz = FPGA_SPI_CLOCK_HZ;
        dev.mode           = 0;              // CPOL=0, CPHA=0
        dev.spics_io_num   = FPGA_SPI_CS_PIN;
        dev.queue_size     = 1;
        // Full-duplex: no HALFDUPLEX flag

        esp_err_t err = spi_bus_add_device(FPGA_SPI_HOST, &dev, &s_spi);
        if (err != ESP_OK) {
            Serial.printf("[FPGA SPI] spi_bus_add_device failed: %s\n",
                          esp_err_to_name(err));
            return false;
        }
        return true;
    }
} // namespace

void fpga_spi_init() {
    if (s_ready) return;

    Serial.printf("[FPGA SPI] Init HSPI CLK=%d MOSI=%d MISO=%d CS=%d @ %u Hz (full-duplex)\n",
                  FPGA_SPI_SCK_PIN, FPGA_SPI_MOSI_PIN,
                  FPGA_SPI_MISO_PIN, FPGA_SPI_CS_PIN,
                  FPGA_SPI_CLOCK_HZ);

    if (!add_bus() || !add_device()) {
        s_ready = false;
        return;
    }

    // Pre-fill padding buffer with 0xFF (MISO idles high on the FPGA side)
    if (!s_pad_init) {
        memset(s_tx_pad, 0xFF, sizeof(s_tx_pad));
        s_pad_init = true;
    }

    s_ready = true;
    Serial.println("[FPGA SPI] ready");
}

bool fpga_spi_ready() { return s_ready; }

// ---------------------------------------------------------------------------
// Full-duplex transfer: tx_data -> MOSI, MISO -> rx_data.
// Either pointer may be nullptr:
//   tx_data == nullptr  ->  send 0xFF padding bytes
//   rx_data == nullptr  ->  discard incoming MISO bytes
// ---------------------------------------------------------------------------
bool fpga_spi_transfer(const uint8_t* tx_data, uint8_t* rx_data, size_t len) {
    if (!s_ready || !s_spi) return false;
    if (len == 0) return true;
    if (len > FPGA_SPI_MAX_TRANSFER_BYTES) {
        Serial.printf("[FPGA SPI] transfer too large: %u > %u\n",
                      (unsigned)len, (unsigned)FPGA_SPI_MAX_TRANSFER_BYTES);
        return false;
    }

    spi_transaction_t tx = {};
    tx.length    = len * 8;                         // bits
    tx.tx_buffer = tx_data ? tx_data : s_tx_pad;   // 0xFF padding if no TX
    tx.rx_buffer = rx_data;                         // nullptr = discard

    esp_err_t err = spi_device_transmit(s_spi, &tx);
    if (err != ESP_OK) {
        Serial.printf("[FPGA SPI] transfer failed: %s\n", esp_err_to_name(err));
        return false;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Legacy write-only helper (kept for any callers that only push data).
// ---------------------------------------------------------------------------
bool fpga_spi_write(const uint8_t* data, size_t len) {
    if (!s_ready || !s_spi) return false;
    if (!data && len != 0) return false;

    size_t offset = 0;
    while (offset < len) {
        size_t chunk = len - offset;
        if (chunk > FPGA_SPI_MAX_TRANSFER_BYTES)
            chunk = FPGA_SPI_MAX_TRANSFER_BYTES;

        if (!fpga_spi_transfer(data + offset, nullptr, chunk))
            return false;
        offset += chunk;
    }
    return true;
}

void fpga_spi_deinit() {
    if (s_spi) {
        spi_bus_remove_device(s_spi);
        s_spi = nullptr;
    }
    if (s_ready) {
        spi_bus_free(FPGA_SPI_HOST);
    }
    s_ready = false;
}
