# TCL script to program Basys3 with runtime NPU bitstream

open_hw_manager
connect_hw_server -allow_non_jtag
open_hw_target
current_hw_device [get_hw_devices xc7a35t_0]
refresh_hw_device -update_hw_probes false [lindex [get_hw_devices xc7a35t_0] 0]

# Set the NPU bitstream
set_property PROGRAM.FILE {build_npu/top_npu.bit} [get_hw_devices xc7a35t_0]

puts "Programming Basys3 with runtime NPU bitstream..."
program_hw_devices [get_hw_devices xc7a35t_0]

refresh_hw_device [lindex [get_hw_devices xc7a35t_0] 0]
puts "Programming complete! Runtime NPU with SPI weight loading ready."

close_hw_target
disconnect_hw_server
close_hw_manager
