## Basys3 constraints for runtime-configurable NeuralEdge NPU
## Artix-7 XC7A35T-1CPG236C

## Clock - 100 MHz
set_property -dict { PACKAGE_PIN W5   IOSTANDARD LVCMOS33 } [get_ports clk]
create_clock -add -name sys_clk_pin -period 20.00 -waveform {0 10} [get_ports clk]
## NOTE: Targeting 50 MHz (period=20ns) due to large BRAM multiplier path in npu_core.
## The 100 MHz clock is present on the board; the design runs at half rate.
## To return to 100 MHz, use period=10.00 and optimize npu_core's multiply pipeline.

## Reset - centre button
set_property -dict { PACKAGE_PIN U18   IOSTANDARD LVCMOS33 } [get_ports btnC]

## USB-RS232 Interface (debug mirror)
set_property -dict { PACKAGE_PIN B18   IOSTANDARD LVCMOS33 } [get_ports RsRx]
set_property -dict { PACKAGE_PIN A18   IOSTANDARD LVCMOS33 } [get_ports RsTx]

## PMOD JA to ESP32
## JA1 = ESP32 UART TX  -> FPGA UART RX
## JA2 = FPGA UART TX   -> ESP32 UART RX
## JA3 = ESP32 SPI SCK  -> FPGA SPI SCK
## JA4 = ESP32 SPI MOSI -> FPGA SPI MOSI
## JA7 = FPGA SPI MISO  -> ESP32 SPI MISO
## JA8 = ESP32 SPI CS_n -> FPGA SPI CS_n
set_property -dict { PACKAGE_PIN J1   IOSTANDARD LVCMOS33 } [get_ports JA1]
set_property -dict { PACKAGE_PIN L2   IOSTANDARD LVCMOS33 } [get_ports JA2]
set_property -dict { PACKAGE_PIN J2   IOSTANDARD LVCMOS33 } [get_ports JA3]
set_property -dict { PACKAGE_PIN G2   IOSTANDARD LVCMOS33 } [get_ports JA4]
set_property -dict { PACKAGE_PIN H1   IOSTANDARD LVCMOS33 } [get_ports JA7]
set_property -dict { PACKAGE_PIN K2   IOSTANDARD LVCMOS33 } [get_ports JA8]

## LEDs - protocol/debug status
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

## Configuration options
set_property CONFIG_VOLTAGE 3.3 [current_design]
set_property CFGBVS VCCO [current_design]
set_property BITSTREAM.GENERAL.COMPRESS TRUE [current_design]
set_property BITSTREAM.CONFIG.CONFIGRATE 33 [current_design]
set_property CONFIG_MODE SPIx4 [current_design]
