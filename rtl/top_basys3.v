// top_basys3.v — Basys3 top-level (100 MHz, 115200 baud)
`default_nettype none

module top_basys3 #(
    parameter CLK_HZ = 100_000_000,
    parameter BAUD   = 115_200
)(
    input  wire       clk,      // 100 MHz onboard oscillator (W5)
    input  wire       btnC,     // centre button = reset
    input  wire       RsRx,     // USB-UART RX (pin B18)
    output wire       RsTx,     // USB-UART TX (pin A18)
    input  wire       JA1,      // PMOD JA1 - ESP32 TX -> FPGA RX
    output wire       JA2,      // PMOD JA2 - FPGA TX -> ESP32 RX
    output wire [1:0] led       // LD0-LD1: 0=no human, 1=human detected
);
    wire rst = btnC;

    // UART RX from ESP32 (via PMOD JA1)
    wire [7:0] rx_data;
    wire       rx_valid;

    uart_rx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_rx (
        .clk(clk), .rst(rst),
        .rx_pin(JA1),           // Use PMOD JA1 for ESP32 communication
        .rx_data(rx_data), .rx_valid(rx_valid)
    );
    
    // Optional: USB-UART RX (for debugging via USB)
    wire [7:0] usb_rx_data;
    wire       usb_rx_valid;
    
    uart_rx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_usb_rx (
        .clk(clk), .rst(rst),
        .rx_pin(RsRx),
        .rx_data(usb_rx_data), .rx_valid(usb_rx_valid)
    );

    reg [7:0] pix_buf [0:1023];
    reg [9:0] wr_ptr;
    reg       start;

    always @(posedge clk) begin
        start <= 0;
        if (rst) wr_ptr <= 0;
        else if (rx_valid) begin
            pix_buf[wr_ptr] <= rx_data;
            if (wr_ptr == 1023) begin wr_ptr <= 0; start <= 1; end
            else wr_ptr <= wr_ptr + 1;
        end
    end

    wire [9:0] pix_addr;
    wire [1:0] result;
    wire       done;

    reg [7:0] pix_data;
    always @(posedge clk) pix_data <= pix_buf[pix_addr];

    mlp_accel u_mlp (
        .clk(clk), .rst(rst),
        .start(start), .done(done),
        .result(result),
        .pix_addr(pix_addr),
        .pix_data(pix_data)
    );

    reg [1:0] result_r;
    reg       tx_pending;

    // Declare tx_busy wires before use in tx_start_r
    wire tx_busy_esp32, tx_busy_usb;

    // Fire tx_start for one cycle when done, wait for TX to be idle
    wire tx_start_r = tx_pending && !tx_busy_esp32;

    always @(posedge clk) begin
        if (rst) begin
            tx_pending <= 0;
            result_r   <= 0;
        end else begin
            if (done) begin
                result_r   <= result;
                tx_pending <= 1;
            end else if (tx_pending && !tx_busy_esp32) begin
                tx_pending <= 0;
            end
        end
    end

    uart_tx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_tx_esp32 (
        .clk(clk), .rst(rst),
        .tx_data({6'b0, result_r}),
        .tx_start(tx_start_r),
        .tx_busy(tx_busy_esp32),
        .tx_pin(JA2)            // Send to ESP32 via PMOD JA2
    );

    uart_tx #(.CLK_HZ(CLK_HZ), .BAUD(BAUD)) u_tx_usb (
        .clk(clk), .rst(rst),
        .tx_data({6'b0, result_r}),
        .tx_start(tx_start_r),
        .tx_busy(tx_busy_usb),
        .tx_pin(RsTx)           // Also send to USB for debugging
    );

    assign led = result_r;

endmodule

`default_nettype wire
