// top_loopback_basys3.v — UART echo test for Basys3
// Receives any byte on PMOD JA1 (ESP32 TX) and echoes it back on JA2 (ESP32 RX).
// If this works, UART is fine and the problem is in the MLP logic.
// If this times out too, the problem is pin mapping or clock.
`default_nettype none

module top_loopback_basys3 (
    input  wire       clk,
    input  wire       btnC,
    input  wire       JA1,      // PMOD JA1 - ESP32 TX -> FPGA RX
    output wire       JA2,      // PMOD JA2 - FPGA TX -> ESP32 RX
    output wire [1:0] led
);
    wire rst = btnC;

    wire [7:0] rx_data;
    wire       rx_valid;

    uart_rx #(.CLK_HZ(100_000_000), .BAUD(115_200)) u_rx (
        .clk(clk), .rst(rst),
        .rx_pin(JA1),
        .rx_data(rx_data), .rx_valid(rx_valid)
    );

    wire tx_busy;
    uart_tx #(.CLK_HZ(100_000_000), .BAUD(115_200)) u_tx (
        .clk(clk), .rst(rst),
        .tx_data(rx_data),
        .tx_start(rx_valid),
        .tx_busy(tx_busy),
        .tx_pin(JA2)
    );

    reg [1:0] led_r;
    always @(posedge clk)
        if (rx_valid) led_r <= rx_data[1:0];
    assign led = led_r;

endmodule

`default_nettype wire
