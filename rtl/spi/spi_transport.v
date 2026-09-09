// spi_transport.v — Full-duplex SPI transport for NeuralEdge NPU
//
// Replaces the separate UART RX/TX + old spi_slave (weight-only).
// ONE SPI interface now carries everything:
//
//   MOSI (ESP32 -> FPGA):  command packets, input activations, weight bytes
//   MISO (FPGA -> ESP32):  ACK / NACK / DONE / output activation bytes
//
// Protocol framing is handled by the sequencer state machine using the
// same byte-level interface as before.  This module just converts the
// SPI wire signals into a byte stream identical to what the old UART
// driver produced, so cmd_parser and the sequencer need no changes.
//
// Mode 0 (CPOL=0, CPHA=0), MSB-first, CS active-low.
// SCK <= 8 MHz, FPGA @ 100 MHz → always >= 12 FPGA cycles per bit.
// Double-flop synchronisers on all async inputs.
//
// TX (MISO) side:
//   The sequencer places a byte in tx_data and pulses tx_start.
//   This module grabs it, shifts it out MSB-first on the next 8 SCK
//   rising edges, and asserts tx_busy while shifting.
//   The byte is pre-loaded on CS falling edge so the first bit is
//   already stable on MISO before the first SCK rising edge.
//
`default_nettype none
`timescale 1ns/1ps

module spi_transport (
    input  wire        clk,
    input  wire        rst,

    // Physical pins
    input  wire        sck,
    input  wire        mosi,
    output wire        miso,
    input  wire        cs_n,

    // ---- RX byte stream (identical interface to old uart_rx) ----
    output reg  [7:0]  rx_data,
    output reg         rx_valid,   // 1-cycle pulse when byte complete

    // ---- TX byte stream (identical interface to old uart_tx) ----
    input  wire [7:0]  tx_data,
    input  wire        tx_start,   // 1-cycle pulse: latch tx_data, begin TX
    output reg         tx_busy     // high while shifting out
);

    // -----------------------------------------------------------------------
    // Double-flop synchronisers
    // -----------------------------------------------------------------------
    reg sck_m,  sck_s;
    reg mosi_m, mosi_s;
    reg cs_m,   cs_s;

    always @(posedge clk) begin
        sck_m  <= sck;  sck_s  <= sck_m;
        mosi_m <= mosi; mosi_s <= mosi_m;
        cs_m   <= cs_n; cs_s   <= cs_m;
    end

    wire cs_active = ~cs_s;

    // -----------------------------------------------------------------------
    // Edge detection
    // -----------------------------------------------------------------------
    reg sck_d, cs_d;
    always @(posedge clk) begin
        sck_d <= sck_s;
        cs_d  <= cs_s;
    end

    wire sck_rise = cs_active &  sck_s & ~sck_d;
    wire sck_fall = cs_active & ~sck_s &  sck_d;
    wire cs_fall  = ~cs_s & cs_d;   // CS just went active (falling edge)

    // -----------------------------------------------------------------------
    // RX — shift in MOSI, MSB first, sample on SCK rising edge
    // -----------------------------------------------------------------------
    reg [2:0] rx_bit_ctr;
    reg [7:0] rx_shift;

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            rx_bit_ctr <= 0;
            rx_shift   <= 0;
            rx_data    <= 0;
            rx_valid   <= 0;
        end else begin
            rx_valid <= 0;
            if (!cs_active) begin
                rx_bit_ctr <= 0;
                rx_shift   <= 0;
            end else if (sck_rise) begin
                rx_shift <= {rx_shift[6:0], mosi_s};
                if (rx_bit_ctr == 3'd7) begin
                    rx_data    <= {rx_shift[6:0], mosi_s};
                    rx_valid   <= 1;
                    rx_bit_ctr <= 0;
                end else begin
                    rx_bit_ctr <= rx_bit_ctr + 3'd1;
                end
            end
        end
    end

    // -----------------------------------------------------------------------
    // TX — shift out MISO, MSB first, update on SCK falling edge
    //      Pre-load on tx_start OR on CS falling edge (so bit7 is ready
    //      before the first rising edge).
    // -----------------------------------------------------------------------
    reg [7:0] tx_shift;
    reg [2:0] tx_bit_ctr;
    reg       tx_pending;   // a byte has been latched, waiting for CS/SCK

    // miso is the MSB of the current shift register
    assign miso = tx_shift[7];

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            tx_shift   <= 8'hFF;   // idle high
            tx_bit_ctr <= 0;
            tx_busy    <= 0;
            tx_pending <= 0;
        end else begin
            // Latch a new byte from the sequencer
            if (tx_start) begin
                tx_shift   <= tx_data;
                tx_pending <= 1;
                tx_busy    <= 1;
            end

            // On CS falling edge, load the pending byte into shift reg
            // (guarantees MISO is valid before first SCK rising edge)
            if (cs_fall && tx_pending) begin
                // already latched; nothing extra needed — miso = tx_shift[7]
                tx_pending <= 0;
                tx_bit_ctr <= 0;
            end

            if (!cs_active) begin
                // CS deasserted: reset counter, leave shift reg as-is
                tx_bit_ctr <= 0;
                if (!tx_pending) tx_busy <= 0;
            end else if (sck_fall) begin
                // Shift out next bit after the falling edge
                if (tx_busy) begin
                    if (tx_bit_ctr == 3'd7) begin
                        // Last bit done
                        tx_bit_ctr <= 0;
                        tx_busy    <= tx_pending;   // stay busy if another byte waiting
                        if (tx_pending) begin
                            // Would be set by tx_start path above; clear pending
                            tx_pending <= 0;
                        end else begin
                            tx_shift <= 8'hFF;   // idle
                        end
                    end else begin
                        tx_shift   <= {tx_shift[6:0], 1'b1};
                        tx_bit_ctr <= tx_bit_ctr + 3'd1;
                    end
                end
            end
        end
    end

endmodule

`default_nettype wire
