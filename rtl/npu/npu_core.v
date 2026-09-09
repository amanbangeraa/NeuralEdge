// npu_core.v — Unified NPU compute core
//
// Handles four int8 operations with shared BRAMs:
//   OP_GEMM    (0x01): out[m][n] = requant( Σ_k w[m][k]*in[n][k] + bias[m] )
//   OP_DWCONV  (0x02): out[c][oy][ox] = requant( Σ_{kh,kw} w[c][kh][kw]
//                            * in[c][oy*SH+kh-PH][ox*SW+kw-PW] + bias[c] )
//   OP_MAXPOOL (0x03): out[c][oy][ox] = max_{kh,kw} in[c][...][...]  (zp-adjusted)
//   OP_AVGPOOL (0x04): out[c][oy][ox] = requant( Σ_{kh,kw} (in[...] - in_zp) )
//                            (1/count folded into multiplier by ESP32)
//
// Shared BRAMs (critical for 225 KB Artix-7 budget):
//   - Weight BRAM (int8):  GEMM, DWCONV
//   - Bias array (int32):  GEMM, DWCONV
//   - Input BRAM  (int8):  all ops
//   - Output BRAM (int8):  all ops
//
// Proven patterns from mlp_accel.v / gemm_engine.v:
//   - 2-cycle MAC pipeline (product registered, then accumulate)
//   - Pre-fetch BRAM reads one cycle ahead (1-cycle read latency)
//   - Registered base addresses (no multiply on critical path for GEMM)
//   - Requant unit instantiation (int32 -> int8)
//
// For DWCONV/POOL the input address involves a small multiply (row*IW where
// both are <= ~100, effectively 7x7) which is fast and not on the GEMM
// critical path.  Channel base (c * IH*IW) is maintained incrementally.
//
// AVGPOOL note: the FPGA sums (in - in_zp) over valid window positions and
// requantizes.  The ESP32 must fold 1/count into the multiplier.  This works
// when count is constant (VALID padding or global avg pool).  For SAME
// padding with variable count, the ESP32 does avg pool in software.
//
`default_nettype none
`timescale 1ns/1ps

module npu_core #(
    parameter WT_AW  = 17,   // weight BRAM: 128K entries (128 KB int8)
    parameter IN_AW  = 16,   // input  BRAM: 64K entries  (64 KB int8)
    parameter OUT_AW = 14,   // output BRAM: 16K entries  (16 KB int8)
    parameter BS_AW  = 11    // bias array:  2K entries   (8 KB int32)
)(
    input  wire          clk, rst,

    // ---- Control ----
    input  wire          start,
    output reg            done,

    // ---- Op code ----
    input  wire [7:0]    op,

    // ---- GEMM dimensions ----
    input  wire [15:0]   M,           // output channels (all ops)
    input  wire [15:0]   N,           // spatial positions (GEMM only)
    input  wire [15:0]   K,           // inner dim (GEMM only)
    input  wire          has_bias,    // GEMM, DWCONV

    // ---- Conv/Pool dimensions ----
    input  wire [15:0]   in_h, in_w,
    input  wire [7:0]    kernel_h, kernel_w,
    input  wire [7:0]    stride_h, stride_w,
    input  wire [7:0]    pad_h, pad_w,
    input  wire [7:0]    in_zp,       // input zero point (AVGPOOL subtraction)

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
    // Op codes
    // ========================================================================
    localparam [7:0]
        OP_GEMM    = 8'h01,
        OP_DWCONV  = 8'h02,
        OP_MAXPOOL = 8'h03,
        OP_AVGPOOL = 8'h04;

    wire is_gemm   = (op_r == OP_GEMM);
    wire is_dwconv = (op_r == OP_DWCONV);
    wire is_pool   = (op_r == OP_MAXPOOL) || (op_r == OP_AVGPOOL);
    wire is_avgpool= (op_r == OP_AVGPOOL);
    wire is_maxpool= (op_r == OP_MAXPOOL);
    wire is_mac_op = is_gemm || is_dwconv;   // uses weight BRAM + MAC pipeline

    // ========================================================================
    // FSM states
    // ========================================================================
    localparam [3:0]
        S_IDLE  = 4'd0,
        S_CALC  = 4'd1,   // compute OH, OW, K_r, N_r, in_pix_per_chan (DWCONV/POOL)
        S_PRE   = 4'd2,   // issue k=0 read addresses
        S_BIAS  = 4'd3,   // load bias / init accumulator, feed first element
        S_MAC   = 4'd4,   // stream k=1..K-1
        S_DRAIN = 4'd5,   // drain 2-cycle MAC (GEMM/DWCONV) or settle (POOL)
        S_RQ    = 4'd6,   // feed to requant (or direct output for MAXPOOL)
        S_STORE = 4'd7,   // write output, advance counters
        S_DONE  = 4'd8;

    reg [3:0] state;

    // ========================================================================
    // Registered layer params
    // ========================================================================
    reg [7:0]  op_r;
    reg [15:0] M_r, N_r, K_r;
    reg        has_bias_r;

    // Conv/Pool params
    reg [15:0] in_h_r, in_w_r;
    reg [7:0]  KH_r, KW_r, SH_r, SW_r, PH_r, PW_r;
    reg [15:0] OH_r, OW_r;
    reg [15:0] in_pix_per_chan_r;
    reg [7:0]  in_zp_r;

    // Quant params (passed through to requant)
    // (wired directly from input ports to requant instance)

    // ========================================================================
    // Loop counters
    // ========================================================================
    reg [15:0] m_ctr;       // 0..M-1  (output channels)
    reg [15:0] n_ctr;       // 0..N-1  (spatial positions)
    reg [15:0] k_ctr;       // 0..K-1  (inner dim / kernel window)
    reg [15:0] oy_ctr, ox_ctr;  // decomposed from n_ctr (DWCONV/POOL)
    reg [7:0]  kh_ctr, kw_ctr;  // decomposed from k_ctr (DWCONV/POOL)

    // ========================================================================
    // Registered base addresses (avoid multiplies on critical path)
    // ========================================================================
    reg [WT_AW-1:0]  wt_base;          // m * K_r        (GEMM, DWCONV)
    reg [IN_AW-1:0]  in_base;          // n * K_r        (GEMM only)
    reg [OUT_AW-1:0] out_base;         // m * N_r        (all ops)
    reg [IN_AW-1:0]  in_chan_base;     // m * in_pix_per_chan (DWCONV, POOL)
    reg [15:0]       oy_sh;            // oy * stride_h  (DWCONV, POOL)
    reg [15:0]       ox_sw;            // ox * stride_w  (DWCONV, POOL)

    // ========================================================================
    // Derived params (combinational, for S_CALC)
    // ========================================================================
    // OH = (IH + 2*PH - KH) / SH + 1   (shift for SH=1,2; general needs divider)
    wire [15:0] oh_num = in_h_r + {7'b0, PH_r, 1'b0} - {8'b0, KH_r};
    wire [15:0] oh_calc = (SH_r == 8'd1) ? (oh_num + 16'd1)
                                        : ({1'b0, oh_num[15:1]} + 16'd1);
    wire [15:0] ow_num = in_w_r + {7'b0, PW_r, 1'b0} - {8'b0, KW_r};
    wire [15:0] ow_calc = (SW_r == 8'd1) ? (ow_num + 16'd1)
                                        : ({1'b0, ow_num[15:1]} + 16'd1);

    // ========================================================================
    // Pre-fetch k index (linear, same for GEMM and DWCONV weight address)
    // ========================================================================
    wire [15:0] k_pf = (state == S_PRE)  ? 16'd0 :
                       (state == S_BIAS) ? 16'd1 :
                                          (k_ctr + 16'd1);

    // ========================================================================
    // Pre-fetch (kh, kw) decomposition for DWCONV/POOL input addressing
    // ========================================================================
    wire kw_wrap = (kw_ctr == KW_r - 8'd1) || (KW_r == 8'd0);
    wire [7:0] kh_next = kw_wrap ? kh_ctr + 8'd1 : kh_ctr;
    wire [7:0] kw_next = kw_wrap ? 8'd0       : kw_ctr + 8'd1;

    wire [7:0] kh_pf = (state == S_PRE) ? 8'd0 : kh_next;
    wire [7:0] kw_pf = (state == S_PRE) ? 8'd0 : kw_next;

    // ========================================================================
    // Pre-fetch input row/col and validity (DWCONV/POOL)
    // ========================================================================
    wire signed [17:0] row_pf =
        $signed({2'b0, oy_sh}) + $signed({10'b0, kh_pf}) - $signed({10'b0, PH_r});
    wire signed [17:0] col_pf =
        $signed({2'b0, ox_sw}) + $signed({10'b0, kw_pf}) - $signed({10'b0, PW_r});

    wire row_valid_pf = (row_pf >= 0) && (row_pf < $signed({2'b0, in_h_r}));
    wire col_valid_pf = (col_pf >= 0) && (col_pf < $signed({2'b0, in_w_r}));
    wire valid_pf = is_gemm ? 1'b1 : (row_valid_pf & col_valid_pf);

    // Pre-fetch input address (DWCONV/POOL): chan_base + row*IW + col
    wire [15:0] row_idx_pf = row_pf[15:0];
    wire [15:0] col_idx_pf = col_pf[15:0];
    wire [IN_AW-1:0] dw_in_addr_pf =
        in_chan_base + (row_idx_pf * in_w_r) + col_idx_pf;

    // ========================================================================
    // Pre-fetch read addresses (combinational, selected by op)
    // ========================================================================
    wire [WT_AW-1:0] k_pf_wt = {{(WT_AW-16){1'b0}}, k_pf};
    wire [IN_AW-1:0] k_pf_in = {{(IN_AW-16){1'b0}}, k_pf};
    wire [WT_AW-1:0] wt_raddr = wt_base + k_pf_wt;
    wire [IN_AW-1:0]  in_raddr = is_gemm ? (in_base + k_pf_in)
                                        : dw_in_addr_pf;

    // ========================================================================
    // Weight BRAM (int8, dual-port: ext write / internal read)
    // Banked at 32K entries per bank to avoid RAMB36 depth cascades.
    // ========================================================================
    localparam WT_BANK_AW = 15;
    localparam WT_BANKS   = (1 << (WT_AW - WT_BANK_AW));

    wire [WT_BANK_AW-1:0] wt_waddr_bank = wt_waddr[WT_BANK_AW-1:0];
    wire [WT_BANK_AW-1:0] wt_raddr_bank = wt_raddr[WT_BANK_AW-1:0];
    wire [WT_AW-WT_BANK_AW-1:0] wt_wbank = wt_waddr[WT_AW-1:WT_BANK_AW];
    wire [WT_AW-WT_BANK_AW-1:0] wt_rbank = wt_raddr[WT_AW-1:WT_BANK_AW];

    reg [WT_AW-WT_BANK_AW-1:0] wt_rbank_q;
    reg [7:0] wt_bank_rdata [0:WT_BANKS-1];
    wire [7:0] wt_rdata = wt_bank_rdata[wt_rbank_q];

    genvar wt_b;
    generate
        for (wt_b = 0; wt_b < WT_BANKS; wt_b = wt_b + 1) begin : g_wt_mem
            (* ram_style = "block" *)
            reg [7:0] mem [0:(1<<WT_BANK_AW)-1];
            always @(posedge clk) begin
                if (wt_wen && (wt_wbank == wt_b[WT_AW-WT_BANK_AW-1:0]))
                    mem[wt_waddr_bank] <= wt_wdata;
                wt_bank_rdata[wt_b] <= mem[wt_raddr_bank];
            end
        end
    endgenerate

    always @(posedge clk) begin
        wt_rbank_q <= wt_rbank;
    end

    // ========================================================================
    // Bias array (int32, dual-port: ext write / internal read)
    // ========================================================================
    (* ram_style = "block" *)
    reg signed [31:0] bs_mem [0:(1<<BS_AW)-1];
    reg signed [31:0] bs_rdata;
    wire [BS_AW-1:0] bs_raddr = m_ctr[BS_AW-1:0];
    always @(posedge clk) begin
        if (bs_wen) bs_mem[bs_waddr] <= bs_wdata;
        bs_rdata <= bs_mem[bs_raddr];
    end

    // ========================================================================
    // Input BRAM (int8, dual-port: ext write / internal read)
    // Banked at 32K entries per bank to avoid RAMB36 depth cascades.
    // ========================================================================
    localparam IN_BANK_AW = 15;
    localparam IN_BANKS   = (1 << (IN_AW - IN_BANK_AW));

    wire [IN_BANK_AW-1:0] in_waddr_bank = in_waddr[IN_BANK_AW-1:0];
    wire [IN_BANK_AW-1:0] in_raddr_bank = in_raddr[IN_BANK_AW-1:0];
    wire [IN_AW-IN_BANK_AW-1:0] in_wbank = in_waddr[IN_AW-1:IN_BANK_AW];
    wire [IN_AW-IN_BANK_AW-1:0] in_rbank = in_raddr[IN_AW-1:IN_BANK_AW];

    reg [IN_AW-IN_BANK_AW-1:0] in_rbank_q;
    reg [7:0] in_bank_rdata [0:IN_BANKS-1];
    wire [7:0] in_rdata = in_bank_rdata[in_rbank_q];

    genvar in_b;
    generate
        for (in_b = 0; in_b < IN_BANKS; in_b = in_b + 1) begin : g_in_mem
            (* ram_style = "block" *)
            reg [7:0] mem [0:(1<<IN_BANK_AW)-1];
            always @(posedge clk) begin
                if (in_wen && (in_wbank == in_b[IN_AW-IN_BANK_AW-1:0]))
                    mem[in_waddr_bank] <= in_wdata;
                in_bank_rdata[in_b] <= mem[in_raddr_bank];
            end
        end
    endgenerate

    always @(posedge clk) begin
        in_rbank_q <= in_rbank;
    end

    // ========================================================================
    // Valid flag (registered alongside BRAM read, 1-cycle latency)
    // ========================================================================
    reg valid_r;

    // ========================================================================
    // Output BRAM (int8, dual-port: internal write / ext read)
    // ========================================================================
    (* ram_style = "block" *)
    reg [7:0] out_mem [0:(1<<OUT_AW)-1];
    reg [7:0] out_rdata_r;
    always @(posedge clk) begin
        if (out_wen_int) out_mem[out_waddr_int] <= out_wdata_int;
        if (out_ren)     out_rdata_r <= out_mem[out_raddr];
    end
    assign out_rdata = out_rdata_r;

    // ========================================================================
    // MAC pipeline — 2-cycle (product registered, then accumulate)
    // Used by GEMM and DWCONV.
    // ========================================================================
    reg signed [31:0] acc_r;
    reg signed [15:0] product_r;     // int8 × int8 = int16
    reg               en_r1;

    // MAC control signals
    reg        mac_clr, mac_en;
    reg signed [7:0] mac_a, mac_b;
    reg signed [31:0] mac_bias;

    wire signed [15:0] prod = mac_a * mac_b;

    always @(posedge clk or posedge rst) begin
        if (rst) begin
            acc_r     <= 0;
            product_r <= 0;
            en_r1     <= 0;
        end else if (mac_clr) begin
            acc_r     <= mac_bias;             // load bias (pre-folded)
            product_r <= 0;
            en_r1     <= 0;
        end else begin
            product_r <= mac_en ? prod : 16'sd0;
            en_r1     <= mac_en;
            if (en_r1)
                acc_r <= acc_r + $signed({{16{product_r[15]}}, product_r});
        end
    end

    // ========================================================================
    // Pool reduction registers
    // ========================================================================
    reg signed [7:0] max_r;      // MAXPOOL running max
    reg signed [31:0] sum_r;     // AVGPOOL running sum

    // Adjusted input for AVGPOOL: in - in_zp
    wire signed [15:0] adj_in =
        $signed({{8{in_rdata[7]}}, in_rdata}) - $signed({{8{in_zp_r[7]}}, in_zp_r});

    // ========================================================================
    // Requantization unit (shared by GEMM, DWCONV, AVGPOOL)
    // ========================================================================
    wire signed [7:0] rq_out;
    wire              rq_valid;
    reg               rq_valid_in;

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
    // MAXPOOL direct output (bypass requant, simple zp adjustment + clamp)
    // ========================================================================
    wire signed [7:0] lo_rq = (act_min == 8'sd0) ? -8'sd128 : act_min;
    wire signed [7:0] hi_rq = (act_max == 8'sd0) ?  8'sd127 : act_max;

    wire signed [16:0] max_adj =
        $signed({{9{max_r[7]}}, max_r})
      - $signed({{9{in_zp_r[7]}}, in_zp_r})
      + $signed({{9{out_zp[7]}},  out_zp});

    wire signed [7:0] max_out =
        (max_adj < $signed({{9{lo_rq[7]}}, lo_rq})) ? lo_rq :
        (max_adj > $signed({{9{hi_rq[7]}}, hi_rq})) ? hi_rq :
        max_adj[7:0];

    // ========================================================================
    // Internal output write port
    // ========================================================================
    reg                   out_wen_int;
    reg [OUT_AW-1:0]      out_waddr_int;
    reg [7:0]             out_wdata_int;

    // ========================================================================
    // FSM
    // ========================================================================
    always @(posedge clk or posedge rst) begin
        if (rst) begin
            state       <= S_IDLE;
            done        <= 0;
            op_r        <= 0;
            M_r <= 0; N_r <= 0; K_r <= 0; has_bias_r <= 0;
            in_h_r <= 0; in_w_r <= 0;
            KH_r <= 0; KW_r <= 0; SH_r <= 0; SW_r <= 0; PH_r <= 0; PW_r <= 0;
            OH_r <= 0; OW_r <= 0; in_pix_per_chan_r <= 0; in_zp_r <= 0;
            m_ctr <= 0; n_ctr <= 0; k_ctr <= 0;
            oy_ctr <= 0; ox_ctr <= 0; kh_ctr <= 0; kw_ctr <= 0;
            wt_base <= 0; in_base <= 0; out_base <= 0;
            in_chan_base <= 0; oy_sh <= 0; ox_sw <= 0;
            out_wen_int <= 0; out_waddr_int <= 0; out_wdata_int <= 0;
            mac_clr <= 0; mac_en <= 0; mac_a <= 0; mac_b <= 0; mac_bias <= 0;
            rq_valid_in <= 0;
            max_r <= 0; sum_r <= 0;
            valid_r <= 0;
        end else begin
            // Defaults
            done        <= 0;
            mac_clr     <= 0;
            mac_en      <= 0;
            out_wen_int <= 0;
            rq_valid_in <= 0;
            valid_r     <= valid_pf;

            case (state)
            // --------------------------------------------------------------
            S_IDLE: begin
                if (start) begin
                    op_r   <= op;
                    M_r    <= M;
                    has_bias_r <= has_bias;
                    in_zp_r <= in_zp;
                    m_ctr  <= 0;
                    n_ctr  <= 0;
                    wt_base  <= 0;
                    out_base <= 0;

                    if (op == OP_GEMM) begin
                        N_r <= N;
                        K_r <= K;
                        in_base <= 0;
                        state <= S_PRE;
                    end else begin
                        // DWCONV / POOL: compute derived params
                        in_h_r <= in_h;
                        in_w_r <= in_w;
                        KH_r   <= kernel_h;
                        KW_r   <= kernel_w;
                        SH_r   <= stride_h;
                        SW_r   <= stride_w;
                        PH_r   <= pad_h;
                        PW_r   <= pad_w;
                        in_chan_base <= 0;
                        oy_sh <= 0;
                        ox_sw <= 0;
                        oy_ctr <= 0;
                        ox_ctr <= 0;
                        state <= S_CALC;
                    end
                end
            end

            // --------------------------------------------------------------
            // Compute derived params for DWCONV/POOL.
            // OH/OW use shift for stride 1/2 (covers target models).
            // K_r, N_r, in_pix_per_chan computed combinationally.
            // --------------------------------------------------------------
            S_CALC: begin
                K_r              <= KH_r * KW_r;
                in_pix_per_chan_r <= in_h_r * in_w_r;
                OH_r             <= oh_calc;
                OW_r             <= ow_calc;
                N_r               <= oh_calc * ow_calc;
                state             <= S_PRE;
            end

            // --------------------------------------------------------------
            // Issue k=0 read addresses (data arrives in S_BIAS).
            // Bias read (addr = m_ctr) also issued here for GEMM/DWCONV.
            // --------------------------------------------------------------
            S_PRE: begin
                k_ctr  <= 0;
                kh_ctr <= 0;
                kw_ctr <= 0;
                state  <= S_BIAS;
            end

            // --------------------------------------------------------------
            // w[0]/in[0] data arrived.  Initialize accumulator and feed
            // first element.  Pre-fetch k=1.
            // --------------------------------------------------------------
            S_BIAS: begin
                if (is_mac_op) begin
                    // GEMM / DWCONV: load bias, feed w[0]*in[0] to MAC
                    mac_clr  <= 1;
                    mac_bias <= has_bias_r ? bs_rdata : 32'sd0;
                    mac_a    <= $signed(wt_rdata);
                    mac_b    <= valid_r ? $signed(in_rdata) : 8'sd0;
                    mac_en   <= 1;
                end else if (is_avgpool) begin
                    // AVGPOOL: init sum, process k=0
                    sum_r <= valid_r ? $signed({{16{adj_in[15]}}, adj_in}) : 32'sd0;
                end else begin
                    // MAXPOOL: init max, process k=0
                    max_r <= valid_r ? $signed(in_rdata) : -8'sd128;
                end

                // Advance k decomposition for k=1
                if (kw_wrap) begin
                    kh_ctr <= kh_ctr + 8'd1;
                    kw_ctr <= 8'd0;
                end else begin
                    kw_ctr <= kw_ctr + 8'd1;
                end

                if (K_r <= 16'd1) begin
                    state <= S_DRAIN;
                end else begin
                    k_ctr <= 16'd1;
                    state <= S_MAC;
                end
            end

            // --------------------------------------------------------------
            // MAC / reduction loop: k=1..K-1
            // --------------------------------------------------------------
            S_MAC: begin
                if (is_mac_op) begin
                    // GEMM / DWCONV: feed w[k]*in[k], pre-fetch k+1
                    mac_a  <= $signed(wt_rdata);
                    mac_b  <= valid_r ? $signed(in_rdata) : 8'sd0;
                    mac_en <= 1;
                end else if (is_avgpool) begin
                    // AVGPOOL: accumulate adjusted input
                    if (valid_r)
                        sum_r <= sum_r + $signed({{16{adj_in[15]}}, adj_in});
                end else begin
                    // MAXPOOL: running max
                    if (valid_r && ($signed(in_rdata) > max_r))
                        max_r <= $signed(in_rdata);
                end

                if (k_ctr == K_r - 16'd1) begin
                    state <= S_DRAIN;
                end else begin
                    k_ctr <= k_ctr + 16'd1;
                    if (kw_wrap) begin
                        kh_ctr <= kh_ctr + 8'd1;
                        kw_ctr <= 8'd0;
                    end else begin
                        kw_ctr <= kw_ctr + 8'd1;
                    end
                end
            end

            // --------------------------------------------------------------
            // Drain / settle
            //   GEMM/DWCONV: accumulate last product, feed acc to requant
            //   AVGPOOL:     feed sum to requant
            //   MAXPOOL:     compute direct output, write to output BRAM
            // --------------------------------------------------------------
            S_DRAIN: begin
                if (is_maxpool) begin
                    // Direct output (no requant), write immediately
                    out_wen_int  <= 1;
                    out_waddr_int <= out_base + n_ctr[OUT_AW-1:0];
                    out_wdata_int <= max_out;
                    state <= S_STORE;
                end else begin
                    // GEMM/DWCONV/AVGPOOL: feed accumulator to requant
                    rq_valid_in <= 1;
                    state <= S_RQ;
                end
            end

            // --------------------------------------------------------------
            // Requant wait (GEMM/DWCONV/AVGPOOL)
            // --------------------------------------------------------------
            S_RQ: begin
                if (rq_valid) begin
                    out_wen_int  <= 1;
                    out_waddr_int <= out_base + n_ctr[OUT_AW-1:0];
                    out_wdata_int <= rq_out;
                    state <= S_STORE;
                end
            end

            // --------------------------------------------------------------
            // Store done — advance to next output element
            // --------------------------------------------------------------
            S_STORE: begin
                if (n_ctr == N_r - 16'd1) begin
                    // Last n for this m → advance m
                    n_ctr <= 0;
                    if (is_gemm)
                        in_base <= 0;
                    if (is_pool || is_dwconv) begin
                        oy_ctr <= 0;
                        ox_ctr <= 0;
                        oy_sh  <= 0;
                        ox_sw  <= 0;
                        in_chan_base <= in_chan_base + in_pix_per_chan_r;
                    end
                    if (m_ctr == M_r - 16'd1) begin
                        state <= S_DONE;
                    end else begin
                        m_ctr   <= m_ctr + 16'd1;
                        wt_base <= wt_base + K_r;
                        out_base <= out_base + N_r[OUT_AW-1:0];
                        state <= S_PRE;
                    end
                end else begin
                    // Advance n
                    n_ctr <= n_ctr + 16'd1;
                    if (is_gemm)
                        in_base <= in_base + K_r;
                    if (is_pool || is_dwconv) begin
                        if (ox_ctr == OW_r - 16'd1) begin
                            ox_ctr <= 0;
                            ox_sw  <= 0;
                            oy_ctr <= oy_ctr + 16'd1;
                            oy_sh  <= oy_sh + {8'd0, SH_r};
                        end else begin
                            ox_ctr <= ox_ctr + 16'd1;
                            ox_sw  <= ox_sw + {8'd0, SW_r};
                        end
                    end
                    state <= S_PRE;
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
