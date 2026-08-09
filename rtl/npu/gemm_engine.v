// gemm_engine.v — Reusable int8 GEMM engine (runtime-loaded weights)
//
// Computes:  out[m][n] = requant( Σ_k w[m][k] * in[n][k] + bias[m] )
//
//   - Weights: int8, row-major w[m][k], address = m*K + k
//   - Input:  int8, row-major in[n][k], address = n*K + k  (im2col matrix)
//   - Bias:    int32, one per output channel (pre-folded with -in_zp*Σw by TFLite)
//   - Output:  int8, row-major out[m][n], address = m*N + n
//
// The MAC is a 2-cycle pipeline (product registered, then accumulate),
// matching the proven pattern from mlp_accel.v.  Weight & input BRAM
// addresses are pre-fetched one cycle ahead to hide the 1-cycle read
// latency.  Output address uses a registered base (no multiply on the
// critical path, same fix as the original mlp_accel.v).
//
// Memory ownership:
//   - Weight BRAM: written externally (SPI slave via sequencer), read here
//   - Bias array:  written externally (SPI slave via sequencer), read here
//   - Input BRAM:  written externally (UART RX via sequencer), read here
//   - Output BRAM: written here, read externally (UART TX via sequencer)
//
`default_nettype none
`timescale 1ns/1ps

module gemm_engine #(
    parameter WT_AW  = 17,   // weight BRAM: 128K entries (128 KB int8)
    parameter IN_AW  = 16,   // input  BRAM: 64K entries  (64 KB int8)
    parameter OUT_AW = 14,    // output BRAM: 16K entries  (16 KB int8)
    parameter BS_AW  = 11     // bias array:  2K entries   (8 KB int32)
)(
    input  wire          clk, rst,

    // ---- Control ----
    input  wire          start,
    output reg           done,

    // ---- Layer params (sampled at start) ----
    input  wire [15:0]   M,           // output channels
    input  wire [15:0]   N,           // spatial positions
    input  wire [15:0]   K,           // inner dim
    input  wire          has_bias,

    // ---- Quant params ----
    input  wire signed [31:0] requant_mult,
    input  wire signed [7:0]  requant_shift,
    input  wire signed [7:0]  out_zp,
    input  wire signed [7:0]  act_min,
    input  wire signed [7:0]  act_max,

    // ---- Weight write port (external: SPI slave) ----
    input  wire                  wt_wen,
    input  wire [WT_AW-1:0]      wt_waddr,
    input  wire [7:0]            wt_wdata,

    // ---- Bias write port (external: SPI slave) ----
    input  wire                  bs_wen,
    input  wire [BS_AW-1:0]      bs_waddr,
    input  wire signed [31:0]    bs_wdata,

    // ---- Input write port (external: UART RX) ----
    input  wire                  in_wen,
    input  wire [IN_AW-1:0]      in_waddr,
    input  wire [7:0]            in_wdata,

    // ---- Output read port (external: UART TX) ----
    input  wire                  out_ren,
    input  wire [OUT_AW-1:0]     out_raddr,
    output wire [7:0]            out_rdata
);

    // ========================================================================
    // FSM states
    // ========================================================================
    localparam [3:0]
        S_IDLE  = 4'd0,
        S_PRE   = 4'd1,   // issue k=0 read addresses, read bias addr
        S_BIAS  = 4'd2,   // bias data arrives; clr MAC with bias; feed w[0],in[0]
        S_MAC   = 4'd3,   // stream k=1..K-1 (pre-fetch one ahead)
        S_DRAIN = 4'd4,   // let last product accumulate
        S_RQ    = 4'd5,   // feed acc to requant, wait for result
        S_STORE = 4'd6,   // write output, advance n/m
        S_DONE  = 4'd7;

    reg [3:0] state;

    // ========================================================================
    // Registered layer params
    // ========================================================================
    reg [15:0] M_r, N_r, K_r;
    reg        has_bias_r;

    // Loop counters
    reg [15:0] m_ctr, n_ctr, k_ctr;

    // Registered base addresses (avoid multiplies on critical path)
    reg [WT_AW-1:0]  wt_base;    // m * K
    reg [IN_AW-1:0]  in_base;     // n * K
    reg [OUT_AW-1:0] out_base;    // m * N  (incremented by N_r per m)

    // ========================================================================
    // Weight BRAM (int8, dual-port: ext write / internal read)
    // ========================================================================
    // Internal read address: pre-fetch k+1 during MAC.
    //   S_PRE:  addr = wt_base + 0       → fetches w[0], data ready in S_BIAS
    //   S_BIAS: addr = wt_base + 1       → fetches w[1], data ready in S_MAC(k=1)
    //   S_MAC:  addr = wt_base + k_ctr+1 → fetches w[k+1], data ready next cycle
    wire [WT_AW-1:0] wt_raddr = (state == S_PRE)  ? (wt_base + 17'd0) :
                                (state == S_BIAS) ? (wt_base + 17'd1) :
                                                    (wt_base + {1'b0, k_ctr} + 17'd1);

    reg [7:0] wt_mem [0:(1<<WT_AW)-1];
    reg [7:0] wt_rdata;
    always @(posedge clk) begin
        if (wt_wen) wt_mem[wt_waddr] <= wt_wdata;
        wt_rdata <= wt_mem[wt_raddr];
    end

    // ========================================================================
    // Bias array (int32, dual-port: ext write / internal read)
    // ========================================================================
    wire [BS_AW-1:0] bs_raddr = m_ctr[BS_AW-1:0];

    reg signed [31:0] bs_mem [0:(1<<BS_AW)-1];
    reg signed [31:0] bs_rdata;
    always @(posedge clk) begin
        if (bs_wen) bs_mem[bs_waddr] <= bs_wdata;
        bs_rdata <= bs_mem[bs_raddr];
    end

    // ========================================================================
    // Input BRAM (int8, dual-port: ext write / internal read)
    // ========================================================================
    wire [IN_AW-1:0] in_raddr = (state == S_PRE)  ? (in_base + 16'd0) :
                                (state == S_BIAS) ? (in_base + 16'd1) :
                                                    (in_base + k_ctr[15:0] + 16'd1);

    reg [7:0] in_mem [0:(1<<IN_AW)-1];
    reg [7:0] in_rdata;
    always @(posedge clk) begin
        if (in_wen) in_mem[in_waddr] <= in_wdata;
        in_rdata <= in_mem[in_raddr];
    end

    // ========================================================================
    // Output BRAM (int8, dual-port: internal write / ext read)
    // ========================================================================
    reg [7:0] out_mem [0:(1<<OUT_AW)-1];
    reg [7:0] out_rdata_r;
    always @(posedge clk) begin
        if (out_wen_int) out_mem[out_waddr_int] <= out_wdata_int;
        if (out_ren)     out_rdata_r <= out_mem[out_raddr];
    end
    assign out_rdata = out_rdata_r;

    // ========================================================================
    // MAC — 2-cycle pipeline: product registered, then accumulate
    // ========================================================================
    reg signed [31:0] acc_r;
    reg signed [15:0] product_r;     // int8 × int8 = int16
    reg               en_r1;
    reg               valid_r;

    wire signed [15:0] prod = mac_a * mac_b;

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            acc_r     <= 0;
            product_r <= 0;
            en_r1     <= 0;
            valid_r   <= 0;
        end else if (mac_clr) begin
            acc_r     <= mac_bias;             // load bias (pre-folded)
            product_r <= 0;
            en_r1     <= 0;
            valid_r   <= 0;
        end else begin
            product_r <= mac_en ? prod : 16'sd0;
            en_r1     <= mac_en;
            if (en_r1) begin
                acc_r   <= acc_r + $signed({{16{product_r[15]}}, product_r});
                valid_r <= 1;
            end else begin
                valid_r <= 0;
            end
        end
    end

    // ========================================================================
    // Requantization unit
    // ========================================================================
    wire signed [7:0] rq_out;
    wire              rq_valid;

    requant u_requant (
        .clk(clk), .rst(rst),
        .multiplier(requant_mult),
        .requant_shift(requant_shift),
        .out_zp(out_zp),
        .act_min(act_min),
        .act_max(act_max),
        .valid_in(rq_valid_in),
        .acc_in(acc_r),
        .out(rq_out),
        .valid_out(rq_valid)
    );

    // ========================================================================
    // Internal write port for output BRAM
    // ========================================================================
    reg                   out_wen_int;
    reg [OUT_AW-1:0]      out_waddr_int;
    reg [7:0]             out_wdata_int;

    // MAC control
    reg        mac_clr, mac_en;
    reg signed [7:0] mac_a, mac_b;
    reg signed [31:0] mac_bias;

    // Requant trigger
    reg        rq_valid_in;

    // ========================================================================
    // FSM
    // ========================================================================
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            state       <= S_IDLE;
            done        <= 0;
            m_ctr       <= 0; n_ctr <= 0; k_ctr <= 0;
            M_r <= 0; N_r <= 0; K_r <= 0; has_bias_r <= 0;
            wt_base     <= 0; in_base <= 0; out_base <= 0;
            out_wen_int <= 0; out_waddr_int <= 0; out_wdata_int <= 0;
            mac_clr     <= 0; mac_en <= 0; mac_a <= 0; mac_b <= 0; mac_bias <= 0;
            rq_valid_in <= 0;
        end else begin
            done        <= 0;
            mac_clr     <= 0;
            mac_en      <= 0;
            out_wen_int <= 0;
            rq_valid_in <= 0;

            case (state)
            // --------------------------------------------------------------
            S_IDLE: begin
                if (start) begin
                    M_r <= M; N_r <= N; K_r <= K; has_bias_r <= has_bias;
                    m_ctr <= 0; n_ctr <= 0;
                    wt_base  <= 0;           // m=0
                    in_base  <= 0;           // n=0
                    out_base <= 0;           // m=0
                    state    <= S_PRE;
                end
            end

            // --------------------------------------------------------------
            // Issue k=0 read for w and in (data arrives in S_BIAS).
            // Bias address (= m_ctr) is also being read this cycle.
            S_PRE: begin
                k_ctr <= 0;
                state <= S_BIAS;
            end

            // --------------------------------------------------------------
            // w[0] and in[0] are now in wt_rdata/in_rdata.
            // bias[m] is now in bs_rdata (read was issued in S_PRE).
            // Clear MAC with bias, feed w[0]*in[0], pre-fetch w[1]/in[1].
            S_BIAS: begin
                mac_clr  <= 1;
                mac_bias <= has_bias_r ? bs_rdata : 32'sd0;
                mac_a    <= $signed(wt_rdata);   // w[0]
                mac_b    <= $signed(in_rdata);   // in[0]
                mac_en   <= 1;
                if (K_r <= 16'd1) begin
                    // K=1: only one element; no more MAC cycles.
                    state <= S_DRAIN;
                end else begin
                    k_ctr <= 16'd1;              // pre-fetch index for next
                    state <= S_MAC;
                end
            end

            // --------------------------------------------------------------
            // MAC: k=1..K-1.  Each cycle feeds w[k]/in[k] (fetched last
            // cycle when address was wt_base+k), and sets address to
            // wt_base+k+1 to pre-fetch w[k+1].
            // k_ctr holds the index of the element being fed THIS cycle.
            S_MAC: begin
                mac_a  <= $signed(wt_rdata);   // w[k_ctr]
                mac_b  <= $signed(in_rdata);   // in[k_ctr]
                mac_en <= 1;
                if (k_ctr == K_r - 16'd1) begin
                    // Just fed w[K-1].  Pipeline still has one product
                    // pending (it accumulates next cycle).
                    state <= S_DRAIN;
                end else begin
                    k_ctr <= k_ctr + 16'd1;
                end
            end

            // --------------------------------------------------------------
            // Drain: the last product (w[K-1]*in[K-1]) accumulates this
            // cycle (en_r1 was high from the last mac_en).  acc_r is
            // final at the end of this cycle.  Feed it to requant.
            S_DRAIN: begin
                rq_valid_in <= 1;
                state       <= S_RQ;
            end

            // --------------------------------------------------------------
            // Requant: 2-cycle latency.  Wait for rq_valid.
            S_RQ: begin
                if (rq_valid) begin
                    out_wen_int  <= 1;
                    out_waddr_int <= out_base + n_ctr[OUT_AW-1:0];   // out[m][n]
                    out_wdata_int <= rq_out;
                    state         <= S_STORE;
                end
            end

            // --------------------------------------------------------------
            // Store done — advance to next output element.
            S_STORE: begin
                if (n_ctr == N_r - 16'd1) begin
                    // last n for this m → advance m
                    n_ctr   <= 0;
                    in_base <= 0;               // n=0
                    if (m_ctr == M_r - 16'd1) begin
                        state <= S_DONE;
                    end else begin
                        m_ctr    <= m_ctr + 16'd1;
                        wt_base  <= wt_base  + K_r;    // (m+1)*K
                        out_base <= out_base + N_r;    // (m+1)*N
                        state    <= S_PRE;
                    end
                end else begin
                    n_ctr   <= n_ctr + 16'd1;
                    in_base <= in_base + K_r;          // (n+1)*K
                    state   <= S_PRE;
                end
            end

            // --------------------------------------------------------------
            S_DONE: begin
                done  <= 1;
                state <= S_IDLE;
            end

            default: state <= S_IDLE;
            endcase
        end
    end

endmodule

`default_nettype wire
