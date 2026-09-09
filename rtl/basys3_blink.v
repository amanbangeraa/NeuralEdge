`default_nettype none

module basys3_blink (
    input  wire clk,
    output reg  led
);
    // Toggle every 0.5 s from the 100 MHz board clock: 1 Hz full blink cycle.
    reg [25:0] counter = 26'd0;

    always @(posedge clk) begin
        if (counter == 26'd49_999_999) begin
            counter <= 26'd0;
            led <= ~led;
        end else begin
            counter <= counter + 1'b1;
        end
    end
endmodule

`default_nettype wire
