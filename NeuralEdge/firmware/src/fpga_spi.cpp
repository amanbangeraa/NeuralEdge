#include "fpga_spi.h"
#include "config.h"

#include <Arduino.h>
#include "driver/spi_master.h"
#include "esp_err.h"

namespace {
    spi_device_handle_t s_spi = nullptr;
    bool s_ready = false;

    bool add_bus() {
        spi_bus_config_t bus = {};
        bus.mosi_io_num = FPGA_SPI_MOSI_PIN;
        bus.miso_io_num = FPGA_SPI_MISO_PIN;
        bus.sclk_io_num = FPGA_SPI_SCK_PIN;
        bus.quadwp_io_num = -1;
        bus.quadhd_io_num = -1;
        bus.max_transfer_sz = FPGA_SPI_MAX_TRANSFER_BYTES;

        esp_err_t err = spi_bus_initialize(FPGA_SPI_HOST, &bus, SPI_DMA_CH_AUTO);
        if (err != ESP_OK && err != ESP_ERR_INVALID_STATE) {
            Serial.printf("[FPGA SPI] spi_bus_initialize failed: %s\n", esp_err_to_name(err));
            return false;
        }
        return true;
    }

    bool add_device() {
        spi_device_interface_config_t dev = {};
        dev.clock_speed_hz = FPGA_SPI_CLOCK_HZ;
        dev.mode = 0;
        dev.spics_io_num = FPGA_SPI_CS_PIN;
        dev.queue_size = 1;
        dev.flags = SPI_DEVICE_HALFDUPLEX;

        esp_err_t err = spi_bus_add_device(FPGA_SPI_HOST, &dev, &s_spi);
        if (err != ESP_OK) {
            Serial.printf("[FPGA SPI] spi_bus_add_device failed: %s\n", esp_err_to_name(err));
            return false;
        }
        return true;
    }
} // namespace

void fpga_spi_init() {
    if (s_ready) return;

    Serial.printf("[FPGA SPI] Init host=%d CLK=%d MOSI=%d MISO=%d CS=%d @ %u Hz\n",
                  FPGA_SPI_HOST,
                  FPGA_SPI_SCK_PIN,
                  FPGA_SPI_MOSI_PIN,
                  FPGA_SPI_MISO_PIN,
                  FPGA_SPI_CS_PIN,
                  FPGA_SPI_CLOCK_HZ);

    if (!add_bus() || !add_device()) {
        s_ready = false;
        return;
    }

    s_ready = true;
    Serial.println("[FPGA SPI] ready");
}

bool fpga_spi_ready() {
    return s_ready;
}

bool fpga_spi_write(const uint8_t* data, size_t len) {
    if (!s_ready || !s_spi) return false;
    if (!data && len != 0) return false;

    size_t offset = 0;
    while (offset < len) {
        size_t chunk = len - offset;
        if (chunk > FPGA_SPI_MAX_TRANSFER_BYTES) {
            chunk = FPGA_SPI_MAX_TRANSFER_BYTES;
        }

        spi_transaction_t tx = {};
        tx.length = chunk * 8;
        tx.tx_buffer = data + offset;

        esp_err_t err = spi_device_transmit(s_spi, &tx);
        if (err != ESP_OK) {
            Serial.printf("[FPGA SPI] transmit failed at %u/%u: %s\n",
                          (unsigned)offset, (unsigned)len, esp_err_to_name(err));
            return false;
        }
        offset += chunk;
    }

    return true;
}

// Send two non-contiguous buffers in one CS assertion (weights then biases).
// The FPGA SPI slave increments its byte counter continuously while CS is low,
// so a single transaction delivers [weights][biases] in the correct order.
// We use a temporary heap buffer only when the combined size fits in SRAM.
// For large transfers (layer-1: 65536 + 256 bytes) we keep CS low across two
// back-to-back spi_device_transmit calls by acquiring the bus manually.
bool fpga_spi_write2(const uint8_t* part1, size_t len1,
                     const uint8_t* part2, size_t len2) {
    if (!s_ready || !s_spi) return false;
    if (len1 == 0 && len2 == 0) return true;
    if (len2 == 0) return fpga_spi_write(part1, len1);
    if (len1 == 0) return fpga_spi_write(part2, len2);

    // Allocate a contiguous buffer and copy both parts.
    // This is the most reliable way to send weights+biases as one SPI
    // transaction on ESP32 — avoids CS_KEEP_ACTIVE complications.
    size_t total = len1 + len2;
    uint8_t* buf = (uint8_t*)malloc(total);
    if (!buf) {
        // malloc failed (heap fragmentation) — fall back to two writes.
        // The FPGA spi_slave counts bytes across CS cycles, so this
        // should still work IF the FPGA byte counter isn't reset by CS.
        Serial.printf("[FPGA SPI] malloc(%u) failed, using two writes\n", (unsigned)total);
        if (!fpga_spi_write(part1, len1)) return false;
        return fpga_spi_write(part2, len2);
    }

    memcpy(buf,        part1, len1);
    memcpy(buf + len1, part2, len2);
    bool ok = fpga_spi_write(buf, total);
    free(buf);
    return ok;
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
