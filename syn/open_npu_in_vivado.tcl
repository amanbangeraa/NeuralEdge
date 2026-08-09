# open_npu_in_vivado.tcl — Opens the NPU project in Vivado GUI
# Run from the NeuralEdge/ directory:
#   vivado -mode gui -source syn/open_npu_in_vivado.tcl

set project_name "npu_basys3"
set part         "xc7a35tcpg236-1"
set top          "top_npu"

# Creates a proper on-disk project under vivado_gui/
create_project $project_name vivado_gui/$project_name -part $part -force

# RTL sources
add_files [list \
    rtl/top_npu.v \
    rtl/uart/uart_rx.v \
    rtl/uart/uart_tx.v \
    rtl/spi/spi_slave.v \
    rtl/npu/cmd_parser.v \
    rtl/npu/sequencer.v \
    rtl/npu/npu_core.v \
    rtl/npu/requant.v \
]

# NPU constraints
add_files -fileset constrs_1 syn/basys3_npu.xdc

set_property top $top [current_fileset]

# Load existing checkpoint if a build already ran
if {[file exists build_npu/post_route.dcp]} {
    open_checkpoint build_npu/post_route.dcp
    puts "INFO: Loaded post-route checkpoint."
} else {
    puts "INFO: No checkpoint yet — run Synthesis + Implementation from Flow Navigator."
}

puts "NPU project ready: $project_name"
