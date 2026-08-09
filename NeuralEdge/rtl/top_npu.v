// top_npu.v - Basys3 top-level for runtime-configurable NeuralEdge NPU
`default_nettype none
`timescale 1ns/1ps

module top_npu #(
    parameter CLK_HZ = 100_000_000,
    parameter BAUD   = 2_000_000
)(
    input  wire       clk,
    input  wire       btnC,

    // USB UART kept as a debug mirror for FPGA->host status bytes.
    input  wire       RsRx,
    output wire       RsTx,

    // PMOD JA wiring to ESP32.
    input  wire       JA1,  // ESP32 UART TX -> FPGA UART RX
    output wire       JA2,  // FPGA UART TX -> ESP32 UART RX
    input  wire       JA3,  // ESP32 SPI SCK
    input  wire       JA4,  // ESP32 SPI MOSI
    output wire       JA7,  // ESP32 SPI MISO
    input  wire       JA8,  // ESP32 SPI CS_n

    output wire [15:0] led
);
    wire rst = btnC;

    wire [7:0] rx_data;
    wire       rx_valid;
    uart_rx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_rx (
        .clk(clk), .rst(rst),
        .rx_pin(JA1),
        .rx_data(rx_data),
        .rx_valid(rx_valid)
    );

    wire [7:0] tx_data;
    wire       tx_start;
    wire       tx_busy_esp32;
    uart_tx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_tx_esp32 (
        .clk(clk), .rst(rst),
        .tx_data(tx_data),
        .tx_start(tx_start),
        .tx_busy(tx_busy_esp32),
        .tx_pin(JA2)
    );

    wire tx_busy_usb;
    uart_tx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_tx_usb (
        .clk(clk), .rst(rst),
        .tx_data(tx_data),
        .tx_start(tx_start),
        .tx_busy(tx_busy_usb),
        .tx_pin(RsTx)
    );

    // Keep the USB RX input synchronized so the pin is not left logically unused.
    wire [7:0] usb_rx_data;
    wire       usb_rx_valid;
    uart_rx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_usb_rx (
        .clk(clk), .rst(rst),
        .rx_pin(RsRx),
        .rx_data(usb_rx_data),
        .rx_valid(usb_rx_valid)
    );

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
        .clk(clk), .rst(rst),
        .rx_data(rx_data),
        .rx_valid(rx_valid),
        .enable(cmd_parse_en),
        .cmd_valid(cmd_valid),
        .cmd_error(cmd_error),
        .clear(cmd_clear),
        .op(cmd_op),
        .flags(cmd_flags),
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

    wire        spi_load_start;
    wire [31:0] spi_target_bytes;
    wire [16:0] spi_waddr;
    wire [7:0]  spi_wdata;
    wire        spi_wren;
    wire [31:0] spi_byte_count;
    wire        spi_done;
    spi_slave #(.ADDR_W(17)) u_spi_slave (
        .clk(clk), .rst(rst),
        .sck(JA3),
        .mosi(JA4),
        .miso(JA7),
        .cs_n(JA8),
        .load_start(spi_load_start),
        .target_bytes(spi_target_bytes),
        .waddr(spi_waddr),
        .wdata(spi_wdata),
        .wren(spi_wren),
        .byte_count(spi_byte_count),
        .done(spi_done)
    );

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

    sequencer u_sequencer (
        .clk(clk), .rst(rst),
        .rx_data(rx_data),
        .rx_valid(rx_valid),
        .tx_data(tx_data),
        .tx_start(tx_start),
        .tx_busy(tx_busy_esp32),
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
        .spi_load_start(spi_load_start),
        .spi_target_bytes(spi_target_bytes),
        .spi_done(spi_done),
        .spi_waddr(spi_waddr),
        .spi_wdata(spi_wdata),
        .spi_wren(spi_wren),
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

    assign led[0] = seq_busy;
    assign led[4:1] = seq_state;
    assign led[5] = cmd_valid;
    assign led[6] = cmd_error;
    assign led[7] = spi_done;
    assign led[8] = core_done;
    assign led[15:9] = spi_byte_count[6:0];

endmodule

`default_nettype wire
