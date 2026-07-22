// spi_slave.v — SPI slave for weight streaming (ESP32 master -> FPGA)
//
// Mode 0 (CPOL=0, CPHA=0), MSB-first, CS active-low.
// The ESP32 clocks int8 weight bytes on MOSI; this module assembles each
// byte and writes it to an external weight BRAM via a simple write port
// (waddr auto-increments from 0).  The byte counter is reset by the
// sequencer (load_start) at the start of each weight-load phase, and the
// sequencer reads `byte_count` to know when `weight_bytes` has arrived.
//
// MISO is driven to 0 in v1 (weights are one-way).  The pin is still
// present so the XDC and future bidirectional use stay clean.
//
// Synchronisation: SCK and MOSI are double-flopped into the FPGA clock
// domain.  Because the ESP32 SPI clock is <= 40 MHz and the FPGA runs at
// 100 MHz, sampling the (synchronised) SCK rising edge in the 100 MHz
// domain is safe — there are always >= 2 FPGA cycles per SCK half-period.
//
`default_nettype none
`timescale 1ns/1ps

module spi_slave #(
    parameter ADDR_W = 17        // 128 K entries max (128 KB int8)
)(
    input  wire                  clk,
    input  wire                  rst,

    // Physical SPI pins (from PMOD JA)
    input  wire                  sck,    // SPI clock (from ESP32)
    input  wire                  mosi,   // master-out slave-in
    output wire                  miso,   // slave-out master-in (0 in v1)
    input  wire                  cs_n,   // chip-select (active low)

    // Control from sequencer
    input  wire                  load_start,  // pulse: reset addr + byte_count
    input  wire [31:0]           target_bytes,// expected total bytes this load

    // Write port to weight BRAM
    output reg  [ADDR_W-1:0]     waddr,
    output reg  [7:0]            wdata,
    output reg                   wren,

    // Status to sequencer
    output reg  [31:0]           byte_count,
    output wire                  done
);
    // --------------------------------------------------------------------
    // Double-flop synchronisers for SCK, MOSI, CS_n
    // --------------------------------------------------------------------
    reg sck_meta, sck_sync;
    reg mosi_meta, mosi_sync;
    reg cs_meta, cs_sync;

    always @(posedge clk) begin
        sck_meta  <= sck;   sck_sync  <= sck_meta;
        mosi_meta <= mosi;  mosi_sync <= mosi_meta;
        cs_meta   <= cs_n;  cs_sync   <= cs_meta;
    end

    wire cs_active = ~cs_sync;   // active low

    // --------------------------------------------------------------------
    // Edge detect on synchronised SCK (sample MOSI on rising edge, Mode 0)
    // --------------------------------------------------------------------
    reg sck_d;
    always @(posedge clk) sck_d <= sck_sync;
    wire sck_rise = cs_active &  sck_sync & ~sck_d;   // rising edge while CS low
    wire sck_fall = cs_active & ~sck_sync &  sck_d;   // falling edge (unused v1)

    // --------------------------------------------------------------------
    // Bit / byte assembly
    // --------------------------------------------------------------------
    reg [2:0] bit_ctr;       // 0..7
    reg [7:0] shift_reg;     // MSB-first

    // waddr / byte_count are reset by load_start (from sequencer phase 1)
    // and also on rst.  They persist across CS deassertions so the ESP32
    // can split a weight stream into multiple SPI transactions.
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            waddr      <= 0;
            byte_count <= 0;
        end else if (load_start) begin
            waddr      <= 0;
            byte_count <= 0;
        end
    end

    // On each SCK rising edge: shift in MOSI.  After 8 bits, emit a write.
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            bit_ctr   <= 0;
            shift_reg <= 0;
            wdata     <= 0;
            wren      <= 0;
        end else if (cs_active & sck_rise) begin
            shift_reg <= {shift_reg[6:0], mosi_sync};
            wren      <= 0;
            if (bit_ctr == 3'd7) begin
                // full byte assembled -> write to BRAM
                bit_ctr <= 0;
                wdata   <= {shift_reg[6:0], mosi_sync};
                wren    <= 1;
                // advance address + byte counter (registered next cycle)
                waddr      <= waddr + 1'b1;
                byte_count <= byte_count + 1'b1;
            end else begin
                bit_ctr <= bit_ctr + 1'b1;
            end
        end else begin
            wren <= 0;
        end
    end

    // done: all expected bytes received
    assign done = (byte_count >= target_bytes) & (target_bytes != 0);

    // MISO held at 0 in v1 (weights are one-way)
    assign miso = 1'b0;

endmodule

`default_nettype wire
