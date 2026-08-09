// cmd_parser.v - 64-byte NeuralEdge NPU command parser
`default_nettype none
`timescale 1ns/1ps

module cmd_parser #(
    parameter PACKET_BYTES = 64
)(
    input  wire        clk,
    input  wire        rst,

    input  wire [7:0]  rx_data,
    input  wire        rx_valid,
    input  wire        enable,

    output reg         cmd_valid,
    output reg         cmd_error,
    output reg         clear,

    output reg  [7:0]  op,
    output reg  [7:0]  flags,
    output reg  [31:0] M,
    output reg  [31:0] N,
    output reg  [31:0] K,
    output reg  [31:0] in_h,
    output reg  [31:0] in_w,
    output reg  [31:0] kernel_h,
    output reg  [31:0] kernel_w,
    output reg  [31:0] stride_h,
    output reg  [31:0] stride_w,
    output reg  [31:0] weight_bytes,
    output reg  [31:0] in_act_bytes,
    output reg  [31:0] out_act_bytes,
    output reg  [7:0]  input_zero_point,
    output reg  [7:0]  output_zero_point,
    output reg  [31:0] requant_multiplier,
    output reg  [7:0]  requant_shift,
    output reg  [7:0]  act_min,
    output reg  [7:0]  act_max,
    output reg  [7:0]  pad_h,
    output reg  [7:0]  pad_w
);
    localparam [7:0] MAGIC   = 8'hA5;
    localparam [7:0] VERSION = 8'h01;
    localparam [5:0] LAST_BYTE = PACKET_BYTES[5:0] - 6'd1;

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

    reg [5:0] byte_idx;
    reg [7:0] xor_acc;
    reg       receiving;

    wire op_supported = (op == OP_GEMM)    ||
                        (op == OP_DWCONV)  ||
                        (op == OP_MAXPOOL) ||
                        (op == OP_AVGPOOL) ||
                        (op == OP_LDW)     ||
                        (op == OP_PING)    ||
                        (op == OP_RESET)   ||
                        (op == OP_ARGMAX)  ||
                        (op == OP_RELU)    ||
                        (op == OP_RELU6);

    wire checksum_ok = (rx_data == xor_acc);
    wire header_ok   = (op_supported && !cmd_error);

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            byte_idx <= 0;
            xor_acc <= 0;
            receiving <= 0;
            cmd_valid <= 0;
            cmd_error <= 0;
            clear <= 0;
            op <= 0;
            flags <= 0;
            M <= 0; N <= 0; K <= 0;
            in_h <= 0; in_w <= 0;
            kernel_h <= 0; kernel_w <= 0;
            stride_h <= 0; stride_w <= 0;
            weight_bytes <= 0; in_act_bytes <= 0; out_act_bytes <= 0;
            input_zero_point <= 0; output_zero_point <= 0;
            requant_multiplier <= 0; requant_shift <= 0;
            act_min <= 0; act_max <= 0; pad_h <= 0; pad_w <= 0;
        end else begin
            cmd_valid <= 0;
            clear <= 0;

            if ((enable || receiving) && rx_valid) begin
                if (!receiving) begin
                    receiving <= 1;
                    byte_idx <= 6'd1;
                    xor_acc <= rx_data;
                    cmd_error <= (rx_data != MAGIC);
                    clear <= (rx_data == MAGIC);
                    op <= 0;
                    flags <= 0;
                    M <= 0; N <= 0; K <= 0;
                    in_h <= 0; in_w <= 0;
                    kernel_h <= 0; kernel_w <= 0;
                    stride_h <= 0; stride_w <= 0;
                    weight_bytes <= 0; in_act_bytes <= 0; out_act_bytes <= 0;
                    input_zero_point <= 0; output_zero_point <= 0;
                    requant_multiplier <= 0; requant_shift <= 0;
                    act_min <= 0; act_max <= 0; pad_h <= 0; pad_w <= 0;
                end else begin
                    if (byte_idx != LAST_BYTE)
                        xor_acc <= xor_acc ^ rx_data;

                    case (byte_idx)
                        6'd1:  cmd_error <= cmd_error | (rx_data != VERSION);
                        6'd2:  op <= rx_data;
                        6'd3:  flags <= rx_data;

                        6'd4:  M[7:0]   <= rx_data;
                        6'd5:  M[15:8]  <= rx_data;
                        6'd6:  M[23:16] <= rx_data;
                        6'd7:  M[31:24] <= rx_data;

                        6'd8:  N[7:0]   <= rx_data;
                        6'd9:  N[15:8]  <= rx_data;
                        6'd10: N[23:16] <= rx_data;
                        6'd11: N[31:24] <= rx_data;

                        6'd12: K[7:0]   <= rx_data;
                        6'd13: K[15:8]  <= rx_data;
                        6'd14: K[23:16] <= rx_data;
                        6'd15: K[31:24] <= rx_data;

                        6'd16: in_h[7:0]   <= rx_data;
                        6'd17: in_h[15:8]  <= rx_data;
                        6'd18: in_h[23:16] <= rx_data;
                        6'd19: in_h[31:24] <= rx_data;

                        6'd20: in_w[7:0]   <= rx_data;
                        6'd21: in_w[15:8]  <= rx_data;
                        6'd22: in_w[23:16] <= rx_data;
                        6'd23: in_w[31:24] <= rx_data;

                        6'd24: kernel_h[7:0]   <= rx_data;
                        6'd25: kernel_h[15:8]  <= rx_data;
                        6'd26: kernel_h[23:16] <= rx_data;
                        6'd27: kernel_h[31:24] <= rx_data;

                        6'd28: kernel_w[7:0]   <= rx_data;
                        6'd29: kernel_w[15:8]  <= rx_data;
                        6'd30: kernel_w[23:16] <= rx_data;
                        6'd31: kernel_w[31:24] <= rx_data;

                        6'd32: stride_h[7:0]   <= rx_data;
                        6'd33: stride_h[15:8]  <= rx_data;
                        6'd34: stride_h[23:16] <= rx_data;
                        6'd35: stride_h[31:24] <= rx_data;

                        6'd36: stride_w[7:0]   <= rx_data;
                        6'd37: stride_w[15:8]  <= rx_data;
                        6'd38: stride_w[23:16] <= rx_data;
                        6'd39: stride_w[31:24] <= rx_data;

                        6'd40: weight_bytes[7:0]   <= rx_data;
                        6'd41: weight_bytes[15:8]  <= rx_data;
                        6'd42: weight_bytes[23:16] <= rx_data;
                        6'd43: weight_bytes[31:24] <= rx_data;

                        6'd44: in_act_bytes[7:0]   <= rx_data;
                        6'd45: in_act_bytes[15:8]  <= rx_data;
                        6'd46: in_act_bytes[23:16] <= rx_data;
                        6'd47: in_act_bytes[31:24] <= rx_data;

                        6'd48: out_act_bytes[7:0]   <= rx_data;
                        6'd49: out_act_bytes[15:8]  <= rx_data;
                        6'd50: out_act_bytes[23:16] <= rx_data;
                        6'd51: out_act_bytes[31:24] <= rx_data;

                        6'd52: input_zero_point <= rx_data;
                        6'd53: output_zero_point <= rx_data;
                        6'd54: requant_multiplier[7:0] <= rx_data;
                        6'd55: requant_multiplier[15:8] <= rx_data;
                        6'd56: requant_multiplier[23:16] <= rx_data;
                        6'd57: requant_multiplier[31:24] <= rx_data;
                        6'd58: requant_shift <= rx_data;
                        6'd59: act_min <= rx_data;
                        6'd60: act_max <= rx_data;
                        6'd61: pad_h <= rx_data;
                        6'd62: pad_w <= rx_data;
                        6'd63: begin
                            cmd_valid <= checksum_ok && header_ok;
                            cmd_error <= !(checksum_ok && header_ok);
                            receiving <= 0;
                        end
                        default: begin end
                    endcase

                    if (byte_idx == LAST_BYTE)
                        byte_idx <= 0;
                    else
                        byte_idx <= byte_idx + 1'b1;
                end
            end
        end
    end
endmodule

`default_nettype wire
