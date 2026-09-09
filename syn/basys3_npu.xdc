## Basys3 constraints for NeuralEdge NPU — full-SPI revision
## Artix-7 XC7A35T-1CPG236C

## Clock - Basys3 100 MHz oscillator
set_property -dict { PACKAGE_PIN W5   IOSTANDARD LVCMOS33 } [get_ports clk]
create_clock -add -name sys_clk_pin -period 10.00 -waveform {0 5} [get_ports clk]

## Reset - centre button
set_property -dict { PACKAGE_PIN U18   IOSTANDARD LVCMOS33 } [get_ports btnC]

## USB-RS232 (kept in XDC so file compiles; pins no longer used in RTL)
set_property -dict { PACKAGE_PIN B18   IOSTANDARD LVCMOS33 } [get_ports RsRx]
set_property -dict { PACKAGE_PIN A18   IOSTANDARD LVCMOS33 } [get_ports RsTx]

## PMOD JA — full-SPI interface to ESP32
## JA1 = SPI MOSI  (ESP32 -> FPGA)
## JA2 = SPI MISO  (FPGA -> ESP32)
## JA3 = SPI SCK   (ESP32 -> FPGA)
## JA4 = SPI CS_n  (ESP32 -> FPGA, active low)
## JA7 = spare output (driven 0)
## JA8 = spare output (driven 0)
set_property -dict { PACKAGE_PIN J1   IOSTANDARD LVCMOS33 } [get_ports JA1]
set_property -dict { PACKAGE_PIN L2   IOSTANDARD LVCMOS33 } [get_ports JA2]
set_property -dict { PACKAGE_PIN J2   IOSTANDARD LVCMOS33 } [get_ports JA3]
set_property -dict { PACKAGE_PIN G2   IOSTANDARD LVCMOS33 } [get_ports JA4]
set_property -dict { PACKAGE_PIN H1   IOSTANDARD LVCMOS33 } [get_ports JA7]
set_property -dict { PACKAGE_PIN K2   IOSTANDARD LVCMOS33 } [get_ports JA8]

## SPI input timing (8 MHz SCK, 100 MHz system clock)
## SCK period = 125 ns; synchroniser adds 2 cycles = 20 ns delay.
set_input_delay  -clock sys_clk_pin -max 5.0 [get_ports {JA1 JA3 JA4}]
set_input_delay  -clock sys_clk_pin -min 1.0 [get_ports {JA1 JA3 JA4}]
set_output_delay -clock sys_clk_pin -max 5.0 [get_ports JA2]
set_output_delay -clock sys_clk_pin -min 1.0 [get_ports JA2]

## LEDs
set_property -dict { PACKAGE_PIN U16   IOSTANDARD LVCMOS33 } [get_ports {led[0]}]
set_property -dict { PACKAGE_PIN E19   IOSTANDARD LVCMOS33 } [get_ports {led[1]}]
set_property -dict { PACKAGE_PIN U19   IOSTANDARD LVCMOS33 } [get_ports {led[2]}]
set_property -dict { PACKAGE_PIN V19   IOSTANDARD LVCMOS33 } [get_ports {led[3]}]
set_property -dict { PACKAGE_PIN W18   IOSTANDARD LVCMOS33 } [get_ports {led[4]}]
set_property -dict { PACKAGE_PIN U15   IOSTANDARD LVCMOS33 } [get_ports {led[5]}]
set_property -dict { PACKAGE_PIN U14   IOSTANDARD LVCMOS33 } [get_ports {led[6]}]
set_property -dict { PACKAGE_PIN V14   IOSTANDARD LVCMOS33 } [get_ports {led[7]}]
set_property -dict { PACKAGE_PIN V13   IOSTANDARD LVCMOS33 } [get_ports {led[8]}]
set_property -dict { PACKAGE_PIN V3    IOSTANDARD LVCMOS33 } [get_ports {led[9]}]
set_property -dict { PACKAGE_PIN W3    IOSTANDARD LVCMOS33 } [get_ports {led[10]}]
set_property -dict { PACKAGE_PIN U3    IOSTANDARD LVCMOS33 } [get_ports {led[11]}]
set_property -dict { PACKAGE_PIN P3    IOSTANDARD LVCMOS33 } [get_ports {led[12]}]
set_property -dict { PACKAGE_PIN N3    IOSTANDARD LVCMOS33 } [get_ports {led[13]}]
set_property -dict { PACKAGE_PIN P1    IOSTANDARD LVCMOS33 } [get_ports {led[14]}]
set_property -dict { PACKAGE_PIN L1    IOSTANDARD LVCMOS33 } [get_ports {led[15]}]

## Configuration
set_property CONFIG_VOLTAGE 3.3          [current_design]
set_property CFGBVS VCCO                 [current_design]
set_property BITSTREAM.GENERAL.COMPRESS TRUE [current_design]
set_property BITSTREAM.CONFIG.CONFIGRATE 33  [current_design]
set_property CONFIG_MODE SPIx4           [current_design]
