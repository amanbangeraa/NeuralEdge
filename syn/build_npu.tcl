# build_npu.tcl — Vivado batch build script for NeuralEdge NPU (top_npu)
# Usage — run from the NeuralEdge/ directory:
#   vivado -mode batch -source syn/build_npu.tcl

set project_name "npu_basys3"
set part         "xc7a35tcpg236-1"
set top          "top_npu"

set rtl_dir  "rtl"
set syn_dir  "syn"
set out_dir  "build_npu"

file mkdir $out_dir

# In-memory project (no .xpr written)
create_project -in_memory -part $part

# RTL sources for NPU path
add_files [list \
    $rtl_dir/top_npu.v \
    $rtl_dir/uart/uart_rx.v \
    $rtl_dir/uart/uart_tx.v \
    $rtl_dir/spi/spi_slave.v \
    $rtl_dir/npu/cmd_parser.v \
    $rtl_dir/npu/sequencer.v \
    $rtl_dir/npu/npu_core.v \
    $rtl_dir/npu/requant.v \
]

# NPU constraints (UART + SPI pins on JA header)
add_files -fileset constrs_1 $syn_dir/basys3_npu.xdc

set_property top $top [current_fileset]

# Synthesise
synth_design -top $top -part $part
write_checkpoint -force $out_dir/post_synth.dcp

# Implement
opt_design
place_design
route_design
write_checkpoint -force $out_dir/post_route.dcp

# Reports
report_timing_summary -file $out_dir/timing.rpt
report_utilization    -file $out_dir/utilization.rpt

# Bitstream
write_bitstream -force $out_dir/$top.bit

puts "Done — bitstream at $out_dir/$top.bit"
