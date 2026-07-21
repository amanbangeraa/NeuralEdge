# open_in_vivado.tcl — Opens the mlp_accel project in Vivado GUI
# Run from NN_Digits/ directory:
#   vivado -mode gui -source syn/open_in_vivado.tcl

set project_name "mlp_accel_basys3"
set part         "xc7a35tcpg236-1"
set top          "top_basys3"

# Create a proper project on disk so you can browse sources, run DRC, etc.
create_project $project_name vivado_gui/$project_name -part $part -force

# Add RTL sources
add_files [list \
    rtl/top_basys3.v \
    rtl/mlp_accel.v \
    rtl/uart/uart_rx.v \
    rtl/uart/uart_tx.v \
]

# Add hex weight files
add_files [list \
    rtl/hex/thermal/weight_l1.hex \
    rtl/hex/thermal/weight_l2.hex \
    rtl/hex/thermal/weight_l3.hex \
    rtl/hex/thermal/bias_l1.hex \
    rtl/hex/thermal/bias_l2.hex \
    rtl/hex/thermal/bias_l3.hex \
]

# Add constraints
add_files -fileset constrs_1 syn/basys3.xdc

# Set top module
set_property top $top [current_fileset]

# If the bitstream already exists, load the post-route checkpoint so
# you can open timing/utilization reports without re-running everything
if {[file exists build/post_route.dcp]} {
    open_checkpoint build/post_route.dcp
    puts "INFO: Loaded post-route checkpoint — design is fully implemented."
    puts "INFO: You can run report_timing_summary or open Hardware Manager to program."
} else {
    puts "INFO: No checkpoint found — run Synthesis + Implementation from the Flow Navigator."
}

puts "Project ready: $project_name"
