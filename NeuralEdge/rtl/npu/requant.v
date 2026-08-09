// requant.v — int32 accumulator -> int8 requantization + clamp
//
// Implements the TFLite int8 requantization step:
//   prod64  = acc32 * multiplier               // multiplier is Q2.30 (int32)
//   scaled  = prod64 >> 31                      // keep integer part
//   shifted = scaled >> requant_shift           // arithmetic right (neg = left)
//   zp_add  = shifted + out_zp
//   out     = clamp(zp_add, act_min, act_max)
//
// `multiplier` and `requant_shift` are pre-computed by TFLite's
// QuantizeMultiplier and passed verbatim in the command packet.
//
// Pipeline: 2 cycles (multiply -> shift+add+clamp+register).
//   Cycle T:   prod_r  <= acc_in * multiplier ;  v1 <= valid_in
//   Cycle T+1: out     <= clamp(...)          ;  valid_out <= v1
//
`default_nettype none
`timescale 1ns/1ps

module requant (
    input  wire         clk,
    input  wire         rst,

    // Params (held stable during a layer)
    input  wire signed [31:0] multiplier,     // Q2.30
    input  wire signed [7:0]  requant_shift,  // right shift (negative = left)
    input  wire signed [7:0]  out_zp,        // output zero point
    input  wire signed [7:0]  act_min,        // clamp min (0 => -128)
    input  wire signed [7:0]  act_max,        // clamp max (0 => 127)

    // Data
    input  wire         valid_in,
    input  wire signed [31:0] acc_in,         // int32 accumulator (post-bias)

    output reg  signed [7:0] out,
    output reg              valid_out
);
    // "0 means default" convention from the protocol
    wire signed [7:0] lo = (act_min == 8'sd0) ? -8'sd128 : act_min;
    wire signed [7:0] hi = (act_max == 8'sd0) ?  8'sd127 : act_max;

    // ---- Stage 1: 32x32 -> 64 multiply (registered) ----
    reg signed [63:0] prod_r;
    reg               v1;
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            prod_r <= 0;
            v1     <= 0;
        end else begin
            prod_r <= acc_in * multiplier;
            v1     <= valid_in;
        end
    end

    // ---- Combinational: scaled -> shifted -> zp_add -> clamp ----
    wire signed [63:0] scaled64 = prod_r >>> 31;
    wire signed [31:0] scaled   = scaled64[31:0];
    wire signed [31:0] shifted  = requant_shift[7]
                                 ? (scaled <<< (-requant_shift))
                                 : (scaled >>> requant_shift);
    wire signed [31:0] zp_add   = shifted + $signed({{24{out_zp[7]}}, out_zp});
    wire signed [7:0]  clamped  = (zp_add < $signed({{24{lo[7]}}, lo})) ? lo :
                                  (zp_add > $signed({{24{hi[7]}}, hi})) ? hi :
                                  zp_add[7:0];

    // ---- Stage 2: register output ----
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            out       <= 0;
            valid_out <= 0;
        end else begin
            out       <= clamped;
            valid_out <= v1;
        end
    end

endmodule

`default_nettype wire
