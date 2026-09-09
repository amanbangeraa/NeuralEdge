open_hw_manager
connect_hw_server
open_hw_target
set dev [get_hw_devices xc7a35t_0]
current_hw_device $dev
set_property PROGRAM.FILE {build_npu/top_npu.bit} $dev
program_hw_devices $dev
puts "FPGA programmed successfully"
close_hw_target
