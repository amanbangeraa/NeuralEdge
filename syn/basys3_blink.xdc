## Digilent Basys 3, Artix-7 XC7A35T-1CPG236C
## Minimal LED blink test.

## 100 MHz onboard oscillator.
set_property -dict { PACKAGE_PIN W5 IOSTANDARD LVCMOS33 } [get_ports clk]
create_clock -add -name sys_clk_pin -period 10.00 -waveform {0 5} [get_ports clk]

## LD0, green user LED.
set_property -dict { PACKAGE_PIN U16 IOSTANDARD LVCMOS33 } [get_ports led]
