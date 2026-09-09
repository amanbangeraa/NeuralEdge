// top_npu.v - Basys3 top-level: full-SPI NeuralEdge NPU
//
// All communication with the ESP32 now goes over a single SPI bus:
//   MOSI  (JA1): commands, input activations, weight bytes   ESP32 -> FPGA
//   MISO  (JA2): ACK / NACK / DONE / output bytes            FPGA -> ESP32
//   SCK   (JA3): SPI clock                                   ESP32 -> FPGA
//   CS_n  (JA4): chip-select (active low)                    ESP32 -> FPGA
//
// Weights and biases are streamed on the same MOSI bus in a dedicated
// weight-load phase (S_SPI_WAIT) controlled by the sequencer.
//
// UART is removed entirely.  The USB pins (RsRx/RsTx) are left
// unconnected (tied to 0 / left floating) so the XDC can stay the
// same file with those constraints simply having no effect.
//
`default_nettype none
`timescale 1ns/1ps

module top_npu #(
    parameter CLK_HZ = 100_000_000
)(
    input  wire       clk,
    input  wire       btnC,

    // USB UART pins: no longer used, kept in port list so existing XDC
    // constraint file compiles without modification.
    input  wire       RsRx,   // unused
    output wire       RsTx,   // driven 0

    // PMOD JA — full-SPI interface to ESP32
    input  wire       JA1,   // SPI MOSI  (ESP32 -> FPGA)
    output wire       JA2,   // SPI MISO  (FPGA -> ESP32)
    input  wire       JA3,   // SPI SCK   (ESP32 -> FPGA)
    input  wire       JA4,   // SPI CS_n  (ESP32 -> FPGA)
    // JA7 / JA8: formerly SPI MISO / CS — now spare, driven 0
    output wire       JA7,
    output wire       JA8,

    output wire [15:0] led
);
    wire rst = btnC;

    // Tie off unused outputs
    assign RsTx = 1'b0;
    assign JA7  = 1'b0;
    assign JA8  = 1'b0;

    // -----------------------------------------------------------------------
    // SPI transport: single interface for commands, activations and weights
    // -----------------------------------------------------------------------
    wire [7:0] spi_rx_data;
    wire       spi_rx_valid;
    wire [7:0] spi_tx_data;
    wire       spi_tx_start;
    wire       spi_tx_busy;

    spi_transport u_spi (
        .clk     (clk),
        .rst     (rst),
        .sck     (JA3),
        .mosi    (JA1),
        .miso    (JA2),
        .cs_n    (JA4),
        .rx_data (spi_rx_data),
        .rx_valid(spi_rx_valid),
        .tx_data (spi_tx_data),
        .tx_start(spi_tx_start),
        .tx_busy (spi_tx_busy)
    );

    // -----------------------------------------------------------------------
    // Command parser  (fed from SPI RX byte stream)
    // -----------------------------------------------------------------------
    wire        cmd_parse_en;
    wire        cmd_valid;
    wire        cmd_error;
    wire        cmd_clear;
    wire [7:0]  cmd_op;
    wire [7:0]  cmd_flags;
    wire [31:0] cmd_M, cmd_N, cmd_K;
    wire [31:0] cmd_in_h, cmd_in_w;
    wire [31:0] cmd_kernel_h, cmd_kernel_w;
    wire [31:0] cmd_stride_h, cmd_stride_w;
    wire [31:0] cmd_weight_bytes, cmd_in_act_bytes, cmd_out_act_bytes;
    wire [7:0]  cmd_input_zero_point, cmd_output_zero_point;
    wire [31:0] cmd_requant_multiplier;
    wire [7:0]  cmd_requant_shift, cmd_act_min, cmd_act_max, cmd_pad_h, cmd_pad_w;

    cmd_parser u_cmd_parser (
        .clk      (clk),
        .rst      (rst),
        .rx_data  (spi_rx_data),
        .rx_valid (spi_rx_valid),
        .enable   (cmd_parse_en),
        .cmd_valid(cmd_valid),
        .cmd_error(cmd_error),
        .clear    (cmd_clear),
        .op       (cmd_op),
        .flags    (cmd_flags),
        .M(cmd_M), .N(cmd_N), .K(cmd_K),
        .in_h(cmd_in_h), .in_w(cmd_in_w),
        .kernel_h(cmd_kernel_h), .kernel_w(cmd_kernel_w),
        .stride_h(cmd_stride_h), .stride_w(cmd_stride_w),
        .weight_bytes(cmd_weight_bytes),
        .in_act_bytes(cmd_in_act_bytes),
        .out_act_bytes(cmd_out_act_bytes),
        .input_zero_point(cmd_input_zero_point),
        .output_zero_point(cmd_output_zero_point),
        .requant_multiplier(cmd_requant_multiplier),
        .requant_shift(cmd_requant_shift),
        .act_min(cmd_act_min),
        .act_max(cmd_act_max),
        .pad_h(cmd_pad_h),
        .pad_w(cmd_pad_w)
    );

    // -----------------------------------------------------------------------
    // Sequencer: same interface as before, but RX/TX wires come from
    // spi_transport instead of uart_rx/uart_tx.
    // -----------------------------------------------------------------------
    wire        spi_load_start;
    wire [31:0] spi_target_bytes;
    wire [16:0] spi_waddr;
    wire [7:0]  spi_wdata;
    wire        spi_wren;
    wire [31:0] spi_byte_count;
    wire        spi_done;

    wire        core_start;
    wire        core_done;
    wire [7:0]  core_op;
    wire [15:0] core_M, core_N, core_K;
    wire        core_has_bias;
    wire [15:0] core_in_h, core_in_w;
    wire [7:0]  core_kernel_h, core_kernel_w, core_stride_h, core_stride_w;
    wire [7:0]  core_pad_h, core_pad_w, core_in_zp;
    wire signed [31:0] core_requant_mult;
    wire signed [7:0]  core_requant_shift, core_out_zp, core_act_min, core_act_max;
    wire        wt_wen;
    wire [16:0] wt_waddr;
    wire [7:0]  wt_wdata;
    wire        bs_wen;
    wire [10:0] bs_waddr;
    wire signed [31:0] bs_wdata;
    wire        in_wen;
    wire [15:0] in_waddr;
    wire [7:0]  in_wdata;
    wire        out_ren;
    wire [13:0] out_raddr;
    wire [7:0]  out_rdata;
    wire        seq_busy;
    wire [3:0]  seq_state;

    // -----------------------------------------------------------------------
    // Weight byte demux:
    //   During the weight-load phase (S_SPI_WAIT) the sequencer pulses
    //   spi_load_start and then watches spi_done.  All SPI RX bytes that
    //   arrive while cmd_parse_en=0 and we are in that phase are counted
    //   by the weight counter inside the sequencer.
    //   The spi_transport rx_valid / rx_data are shared between the
    //   cmd_parser (when cmd_parse_en=1) and the sequencer weight/input
    //   phases (when cmd_parse_en=0).  The sequencer already gates on
    //   rx_valid for the S_INPUT phase.  For weight loading we route
    //   spi_rx_valid/data directly to the weight write port below.
    // -----------------------------------------------------------------------

    // Weight BRAM write port: driven by the spi weight counter in sequencer
    // The sequencer's spi_wren / spi_waddr / spi_wdata wires carry the
    // decoded bytes from the shared RX stream just like before.
    // (The sequencer uses its own internal byte counter fed from rx_valid
    //  pulses during S_SPI_WAIT — see sequencer.v which already does this.)

    sequencer u_sequencer (
        .clk(clk), .rst(rst),
        // SPI transport replaces UART for all RX/TX
        .rx_data (spi_rx_data),
        .rx_valid(spi_rx_valid),
        .tx_data (spi_tx_data),
        .tx_start(spi_tx_start),
        .tx_busy (spi_tx_busy),
        // command parser
        .cmd_parse_en(cmd_parse_en),
        .cmd_valid(cmd_valid),
        .cmd_error(cmd_error),
        .cmd_op(cmd_op),
        .cmd_flags(cmd_flags),
        .cmd_M(cmd_M), .cmd_N(cmd_N), .cmd_K(cmd_K),
        .cmd_in_h(cmd_in_h), .cmd_in_w(cmd_in_w),
        .cmd_kernel_h(cmd_kernel_h), .cmd_kernel_w(cmd_kernel_w),
        .cmd_stride_h(cmd_stride_h), .cmd_stride_w(cmd_stride_w),
        .cmd_weight_bytes(cmd_weight_bytes),
        .cmd_in_act_bytes(cmd_in_act_bytes),
        .cmd_out_act_bytes(cmd_out_act_bytes),
        .cmd_input_zero_point(cmd_input_zero_point),
        .cmd_output_zero_point(cmd_output_zero_point),
        .cmd_requant_multiplier(cmd_requant_multiplier),
        .cmd_requant_shift(cmd_requant_shift),
        .cmd_act_min(cmd_act_min),
        .cmd_act_max(cmd_act_max),
        .cmd_pad_h(cmd_pad_h),
        .cmd_pad_w(cmd_pad_w),
        // weight SPI stream
        .spi_load_start(spi_load_start),
        .spi_target_bytes(spi_target_bytes),
        .spi_done(spi_done),
        .spi_waddr(spi_waddr),
        .spi_wdata(spi_wdata),
        .spi_wren(spi_wren),
        // NPU core
        .core_start(core_start),
        .core_done(core_done),
        .core_op(core_op),
        .core_M(core_M), .core_N(core_N), .core_K(core_K),
        .core_has_bias(core_has_bias),
        .core_in_h(core_in_h), .core_in_w(core_in_w),
        .core_kernel_h(core_kernel_h), .core_kernel_w(core_kernel_w),
        .core_stride_h(core_stride_h), .core_stride_w(core_stride_w),
        .core_pad_h(core_pad_h), .core_pad_w(core_pad_w),
        .core_in_zp(core_in_zp),
        .core_requant_mult(core_requant_mult),
        .core_requant_shift(core_requant_shift),
        .core_out_zp(core_out_zp),
        .core_act_min(core_act_min),
        .core_act_max(core_act_max),
        .wt_wen(wt_wen),
        .wt_waddr(wt_waddr),
        .wt_wdata(wt_wdata),
        .bs_wen(bs_wen),
        .bs_waddr(bs_waddr),
        .bs_wdata(bs_wdata),
        .in_wen(in_wen),
        .in_waddr(in_waddr),
        .in_wdata(in_wdata),
        .out_ren(out_ren),
        .out_raddr(out_raddr),
        .out_rdata(out_rdata),
        .busy(seq_busy),
        .state_dbg(seq_state)
    );

    // -----------------------------------------------------------------------
    // Weight counter: the sequencer's S_SPI_WAIT state drives spi_load_start
    // and reads spi_done.  The byte counter that was previously in spi_slave
    // is now inside the sequencer — it counts rx_valid pulses while in
    // S_SPI_WAIT and asserts spi_done when byte_count >= spi_target_bytes.
    // spi_wren/waddr/wdata are driven from the sequencer weight write logic.
    // -----------------------------------------------------------------------

    // -----------------------------------------------------------------------
    // NPU core
    // -----------------------------------------------------------------------
    npu_core u_npu_core (
        .clk(clk), .rst(rst),
        .start(core_start),
        .done(core_done),
        .op(core_op),
        .M(core_M), .N(core_N), .K(core_K),
        .has_bias(core_has_bias),
        .in_h(core_in_h), .in_w(core_in_w),
        .kernel_h(core_kernel_h), .kernel_w(core_kernel_w),
        .stride_h(core_stride_h), .stride_w(core_stride_w),
        .pad_h(core_pad_h), .pad_w(core_pad_w),
        .in_zp(core_in_zp),
        .requant_mult(core_requant_mult),
        .requant_shift(core_requant_shift),
        .out_zp(core_out_zp),
        .act_min(core_act_min),
        .act_max(core_act_max),
        .wt_wen(wt_wen),
        .wt_waddr(wt_waddr),
        .wt_wdata(wt_wdata),
        .bs_wen(bs_wen),
        .bs_waddr(bs_waddr),
        .bs_wdata(bs_wdata),
        .in_wen(in_wen),
        .in_waddr(in_waddr),
        .in_wdata(in_wdata),
        .out_ren(out_ren),
        .out_raddr(out_raddr),
        .out_rdata(out_rdata)
    );

    // -----------------------------------------------------------------------
    // LED status
    // -----------------------------------------------------------------------
    assign led[0]    = seq_busy;
    assign led[4:1]  = seq_state;
    assign led[5]    = cmd_valid;
    assign led[6]    = cmd_error;
    assign led[7]    = spi_done;
    assign led[8]    = core_done;
    assign led[15:9] = 7'b0;

endmodule

`default_nettype wire
