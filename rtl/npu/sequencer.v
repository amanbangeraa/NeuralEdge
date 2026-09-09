// sequencer.v - NeuralEdge NPU protocol sequencer
// Full-SPI revision: rx/tx wires now come from spi_transport.
// Weight loading counts rx_valid pulses internally (no separate spi_slave).
`default_nettype none
`timescale 1ns/1ps

module sequencer #(
    parameter WT_AW  = 17,
    parameter IN_AW  = 16,
    parameter OUT_AW = 14,
    parameter BS_AW  = 11
)(
    input  wire        clk,
    input  wire        rst,

    // SPI transport RX byte stream (commands, activations, weights all arrive here).
    input  wire [7:0]  rx_data,
    input  wire        rx_valid,

    // SPI transport TX byte stream (ACK/DONE/output bytes go here).
    output reg  [7:0]  tx_data,
    output reg         tx_start,
    input  wire        tx_busy,

    // Command parser control/status.
    output wire        cmd_parse_en,
    input  wire        cmd_valid,
    input  wire        cmd_error,

    input  wire [7:0]  cmd_op,
    input  wire [7:0]  cmd_flags,
    input  wire [31:0] cmd_M,
    input  wire [31:0] cmd_N,
    input  wire [31:0] cmd_K,
    input  wire [31:0] cmd_in_h,
    input  wire [31:0] cmd_in_w,
    input  wire [31:0] cmd_kernel_h,
    input  wire [31:0] cmd_kernel_w,
    input  wire [31:0] cmd_stride_h,
    input  wire [31:0] cmd_stride_w,
    input  wire [31:0] cmd_weight_bytes,
    input  wire [31:0] cmd_in_act_bytes,
    input  wire [31:0] cmd_out_act_bytes,
    input  wire [7:0]  cmd_input_zero_point,
    input  wire [7:0]  cmd_output_zero_point,
    input  wire [31:0] cmd_requant_multiplier,
    input  wire [7:0]  cmd_requant_shift,
    input  wire [7:0]  cmd_act_min,
    input  wire [7:0]  cmd_act_max,
    input  wire [7:0]  cmd_pad_h,
    input  wire [7:0]  cmd_pad_w,

    // Weight stream control/status (internal byte counter, full-SPI).
    output reg         spi_load_start,   // pulse: resets internal weight counter
    output wire [31:0] spi_target_bytes, // how many bytes to expect
    output wire        spi_done,         // all weight bytes received
    output wire [WT_AW-1:0] spi_waddr,  // write address into weight BRAM
    output wire [7:0]  spi_wdata,       // write data
    output wire        spi_wren,        // write enable

    // NPU core controls.
    output reg         core_start,
    input  wire        core_done,
    output wire [7:0]  core_op,
    output wire [15:0] core_M,
    output wire [15:0] core_N,
    output wire [15:0] core_K,
    output wire        core_has_bias,
    output wire [15:0] core_in_h,
    output wire [15:0] core_in_w,
    output wire [7:0]  core_kernel_h,
    output wire [7:0]  core_kernel_w,
    output wire [7:0]  core_stride_h,
    output wire [7:0]  core_stride_w,
    output wire [7:0]  core_pad_h,
    output wire [7:0]  core_pad_w,
    output wire [7:0]  core_in_zp,
    output wire signed [31:0] core_requant_mult,
    output wire signed [7:0]  core_requant_shift,
    output wire signed [7:0]  core_out_zp,
    output wire signed [7:0]  core_act_min,
    output wire signed [7:0]  core_act_max,

    output wire        wt_wen,
    output wire [WT_AW-1:0] wt_waddr,
    output wire [7:0]  wt_wdata,
    output reg         bs_wen,
    output reg  [BS_AW-1:0] bs_waddr,
    output reg  signed [31:0] bs_wdata,
    output reg         in_wen,
    output reg  [IN_AW-1:0] in_waddr,
    output reg  [7:0]  in_wdata,
    output reg         out_ren,
    output reg  [OUT_AW-1:0] out_raddr,
    input  wire [7:0]  out_rdata,

    output reg         busy,
    output wire [3:0]  state_dbg
);
    localparam [7:0]
        OP_GEMM    = 8'h01,
        OP_DWCONV  = 8'h02,
        OP_MAXPOOL = 8'h03,
        OP_AVGPOOL = 8'h04,
        OP_LDW     = 8'h05,
        OP_PING    = 8'h07,
        OP_RESET   = 8'h08,
        OP_ARGMAX  = 8'h09,
        OP_RELU    = 8'h0A,
        OP_RELU6   = 8'h0B;

    localparam [7:0]
        ACK_OK   = 8'h06,
        NACK_ERR = 8'h15,
        DONE     = 8'h0D;

    localparam FLAG_USE_CACHED_WEIGHTS = 8'h01;
    localparam FLAG_STREAM_INPUT       = 8'h02;
    localparam FLAG_STREAM_OUTPUT      = 8'h04;
    localparam FLAG_HAS_BIAS           = 8'h10;

    localparam [3:0]
        S_IDLE       = 4'd0,
        S_ACK_CMD    = 4'd1,
        S_SPI_START  = 4'd2,
        S_SPI_WAIT   = 4'd3,
        S_ACK_SPI    = 4'd4,
        S_INPUT      = 4'd5,
        S_ACK_INPUT  = 4'd6,
        S_COMPUTE    = 4'd7,
        S_OUT_PRIME  = 4'd8,
        S_OUT_SEND   = 4'd9,
        S_DONE_SEND  = 4'd10,
        S_NACK       = 4'd11;

    reg [3:0] state;
    assign state_dbg = state;
    assign cmd_parse_en = (state == S_IDLE);

    reg [7:0]  op_r, flags_r;
    reg [31:0] M_r, N_r, K_r;
    reg [31:0] in_h_r, in_w_r, kernel_h_r, kernel_w_r, stride_h_r, stride_w_r;
    reg [31:0] weight_bytes_r, in_act_bytes_r, out_act_bytes_r;
    reg [7:0]  input_zp_r, output_zp_r;
    reg signed [31:0] requant_mult_r;
    reg signed [7:0]  requant_shift_r, act_min_r, act_max_r;
    reg [7:0]  pad_h_r, pad_w_r;

    reg [31:0] in_count;
    reg [31:0] out_count;
    reg [7:0]  out_data_r;
    reg [31:0] bias_word;
    reg [1:0]  bias_byte_sel;

    wire use_cached_weights = (flags_r & FLAG_USE_CACHED_WEIGHTS) != 0;
    wire stream_input       = (flags_r & FLAG_STREAM_INPUT) != 0;
    wire stream_output      = (flags_r & FLAG_STREAM_OUTPUT) != 0;
    wire has_bias           = (flags_r & FLAG_HAS_BIAS) != 0;

    wire op_compute = (op_r == OP_GEMM) || (op_r == OP_DWCONV) ||
                      (op_r == OP_MAXPOOL) || (op_r == OP_AVGPOOL);
    wire op_needs_weights = (op_r == OP_GEMM) || (op_r == OP_DWCONV) || (op_r == OP_LDW);
    wire op_control_only = (op_r == OP_PING) || (op_r == OP_RESET) ||
                           (op_r == OP_ARGMAX) || (op_r == OP_RELU) || (op_r == OP_RELU6);

    wire [31:0] matrix_weight_bytes = M_r * K_r;
    wire spi_bias_byte = has_bias && (spi_waddr >= matrix_weight_bytes[WT_AW-1:0]);
    wire [WT_AW-1:0] spi_bias_rel = spi_waddr - matrix_weight_bytes[WT_AW-1:0];

    assign spi_target_bytes = weight_bytes_r;

    // -----------------------------------------------------------------------
    // Internal weight/bias byte counter (replaces external spi_slave counter)
    // Counts rx_valid pulses while in S_SPI_WAIT.
    // -----------------------------------------------------------------------
    reg [31:0] wt_byte_count;
    reg [WT_AW-1:0] wt_waddr_r;

    // In S_SPI_WAIT every incoming rx_valid byte is a weight/bias byte.
    wire in_weight_phase = (state == S_SPI_WAIT);

    assign spi_done  = (wt_byte_count >= weight_bytes_r) && (weight_bytes_r != 0);
    assign spi_wren  = in_weight_phase && rx_valid;
    assign spi_waddr = wt_waddr_r;
    assign spi_wdata = rx_data;

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            wt_byte_count <= 0;
            wt_waddr_r    <= 0;
        end else if (spi_load_start) begin
            wt_byte_count <= 0;
            wt_waddr_r    <= 0;
        end else if (in_weight_phase && rx_valid) begin
            wt_byte_count <= wt_byte_count + 32'd1;
            wt_waddr_r    <= wt_waddr_r + 1'b1;
        end
    end

    assign wt_wen   = spi_wren && !spi_bias_byte;
    assign wt_waddr = spi_waddr;
    assign wt_wdata = spi_wdata;

    assign core_op = op_r;
    assign core_M = M_r[15:0];
    assign core_N = N_r[15:0];
    assign core_K = K_r[15:0];
    assign core_has_bias = has_bias;
    assign core_in_h = in_h_r[15:0];
    assign core_in_w = in_w_r[15:0];
    assign core_kernel_h = kernel_h_r[7:0];
    assign core_kernel_w = kernel_w_r[7:0];
    assign core_stride_h = stride_h_r[7:0];
    assign core_stride_w = stride_w_r[7:0];
    assign core_pad_h = pad_h_r;
    assign core_pad_w = pad_w_r;
    assign core_in_zp = input_zp_r;
    assign core_requant_mult = requant_mult_r;
    assign core_requant_shift = requant_shift_r;
    assign core_out_zp = output_zp_r;
    assign core_act_min = act_min_r;
    assign core_act_max = act_max_r;

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            state <= S_IDLE;
            tx_data <= 0;
            tx_start <= 0;
            spi_load_start <= 0;
            core_start <= 0;
            bs_wen <= 0;
            bs_waddr <= 0;
            bs_wdata <= 0;
            in_wen <= 0;
            in_waddr <= 0;
            in_wdata <= 0;
            out_ren <= 0;
            out_raddr <= 0;
            busy <= 0;
            op_r <= 0; flags_r <= 0;
            M_r <= 0; N_r <= 0; K_r <= 0;
            in_h_r <= 0; in_w_r <= 0; kernel_h_r <= 0; kernel_w_r <= 0;
            stride_h_r <= 0; stride_w_r <= 0;
            weight_bytes_r <= 0; in_act_bytes_r <= 0; out_act_bytes_r <= 0;
            input_zp_r <= 0; output_zp_r <= 0;
            requant_mult_r <= 0; requant_shift_r <= 0; act_min_r <= 0; act_max_r <= 0;
            pad_h_r <= 0; pad_w_r <= 0;
            in_count <= 0; out_count <= 0; out_data_r <= 0;
            bias_word <= 0; bias_byte_sel <= 0;
        end else begin
            tx_start <= 0;
            spi_load_start <= 0;
            core_start <= 0;
            bs_wen <= 0;
            in_wen <= 0;
            out_ren <= 0;

            if (spi_wren && spi_bias_byte) begin
                case (spi_bias_rel[1:0])
                    2'd0: bias_word[7:0]   <= spi_wdata;
                    2'd1: bias_word[15:8]  <= spi_wdata;
                    2'd2: bias_word[23:16] <= spi_wdata;
                    2'd3: begin
                        bs_wen <= 1;
                        bs_waddr <= spi_bias_rel[BS_AW+1:2];
                        bs_wdata <= $signed({spi_wdata, bias_word[23:0]});
                    end
                endcase
                bias_byte_sel <= spi_bias_rel[1:0];
            end

            case (state)
            S_IDLE: begin
                busy <= 0;
                if (cmd_valid) begin
                    busy <= 1;
                    op_r <= cmd_op;
                    flags_r <= cmd_flags;
                    M_r <= cmd_M;
                    N_r <= cmd_N;
                    K_r <= cmd_K;
                    in_h_r <= cmd_in_h;
                    in_w_r <= cmd_in_w;
                    kernel_h_r <= cmd_kernel_h;
                    kernel_w_r <= cmd_kernel_w;
                    stride_h_r <= cmd_stride_h;
                    stride_w_r <= cmd_stride_w;
                    weight_bytes_r <= cmd_weight_bytes;
                    in_act_bytes_r <= cmd_in_act_bytes;
                    out_act_bytes_r <= cmd_out_act_bytes;
                    input_zp_r <= cmd_input_zero_point;
                    output_zp_r <= cmd_output_zero_point;
                    requant_mult_r <= $signed(cmd_requant_multiplier);
                    requant_shift_r <= $signed(cmd_requant_shift);
                    act_min_r <= $signed(cmd_act_min);
                    act_max_r <= $signed(cmd_act_max);
                    pad_h_r <= cmd_pad_h;
                    pad_w_r <= cmd_pad_w;
                    in_count <= 0;
                    out_count <= 0;
                    out_raddr <= 0;
                    state <= S_ACK_CMD;
                end else if (cmd_error) begin
                    busy <= 1;
                    state <= S_NACK;
                end
            end

            S_ACK_CMD: begin
                if (!tx_busy) begin
                    tx_data <= ACK_OK;
                    tx_start <= 1;
                    if (op_r == OP_RESET) begin
                        state <= S_DONE_SEND;
                    end else if (op_control_only) begin
                        state <= S_DONE_SEND;
                    end else if (op_needs_weights && !use_cached_weights && (weight_bytes_r != 0)) begin
                        state <= S_SPI_START;
                    end else if (op_r == OP_LDW) begin
                        state <= S_DONE_SEND;
                    end else if (stream_input && (in_act_bytes_r != 0)) begin
                        state <= S_INPUT;
                    end else if (op_compute) begin
                        state <= S_COMPUTE;
                    end else begin
                        state <= S_DONE_SEND;
                    end
                end
            end

            S_SPI_START: begin
                spi_load_start <= 1;
                bias_word <= 0;
                bias_byte_sel <= 0;
                state <= S_SPI_WAIT;
            end

            S_SPI_WAIT: begin
                if (spi_done)
                    state <= S_ACK_SPI;
            end

            S_ACK_SPI: begin
                if (!tx_busy) begin
                    tx_data <= ACK_OK;
                    tx_start <= 1;
                    if (op_r == OP_LDW)
                        state <= S_DONE_SEND;
                    else if (stream_input && (in_act_bytes_r != 0))
                        state <= S_INPUT;
                    else if (op_compute)
                        state <= S_COMPUTE;
                    else
                        state <= S_DONE_SEND;
                end
            end

            S_INPUT: begin
                if (rx_valid) begin
                    in_wen <= 1;
                    in_waddr <= in_count[IN_AW-1:0];
                    in_wdata <= rx_data;
                    if (in_count + 32'd1 >= in_act_bytes_r) begin
                        in_count <= 0;
                        state <= S_ACK_INPUT;
                    end else begin
                        in_count <= in_count + 32'd1;
                    end
                end
            end

            S_ACK_INPUT: begin
                if (!tx_busy) begin
                    tx_data <= ACK_OK;
                    tx_start <= 1;
                    if (op_compute)
                        state <= S_COMPUTE;
                    else
                        state <= S_DONE_SEND;
                end
            end

            S_COMPUTE: begin
                core_start <= 1;
                state <= core_done ? S_OUT_PRIME : S_COMPUTE;
                if (core_done) begin
                    out_count <= 0;
                    out_raddr <= 0;
                end
            end

            S_OUT_PRIME: begin
                if (!stream_output || (out_act_bytes_r == 0)) begin
                    state <= S_DONE_SEND;
                end else begin
                    out_ren <= 1;
                    out_raddr <= out_count[OUT_AW-1:0];
                    state <= S_OUT_SEND;
                end
            end

            S_OUT_SEND: begin
                if (!tx_busy) begin
                    out_data_r <= out_rdata;
                    tx_data <= out_rdata;
                    tx_start <= 1;
                    if (out_count + 32'd1 >= out_act_bytes_r) begin
                        out_count <= 0;
                        state <= S_DONE_SEND;
                    end else begin
                        out_count <= out_count + 32'd1;
                        out_ren <= 1;
                        out_raddr <= out_count[OUT_AW-1:0] + 1'b1;
                    end
                end
            end

            S_DONE_SEND: begin
                if (!tx_busy) begin
                    tx_data <= DONE;
                    tx_start <= 1;
                    busy <= 0;
                    state <= S_IDLE;
                end
            end

            S_NACK: begin
                if (!tx_busy) begin
                    tx_data <= NACK_ERR;
                    tx_start <= 1;
                    busy <= 0;
                    state <= S_IDLE;
                end
            end

            default: state <= S_IDLE;
            endcase
        end
    end
endmodule

`default_nettype wire
