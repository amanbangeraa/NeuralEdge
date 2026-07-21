# Builds and programs the loopback bitstream for UART testing
set part "xc7a35tcpg236-1"
set out_dir "build"

file mkdir $out_dir

create_project -in_memory -part $part

add_files [list \
    rtl/uart/uart_rx.v \
    rtl/uart/uart_tx.v \
    rtl/top_loopback_basys3.v \
]

add_files -fileset constrs_1 syn/basys3.xdc
set_property top top_loopback_basys3 [current_fileset]

synth_design -top top_loopback_basys3 -part $part
opt_design
place_design
route_design
write_bitstream -force $out_dir/loopback.bit

puts "Done — loopback bitstream at $out_dir/loopback.bit"
