# TCL script to program Basys3 with thermal MLP bitstream

# Open hardware manager
open_hw_manager

# Connect to hardware server
connect_hw_server -allow_non_jtag

# Open target and auto-connect
open_hw_target

# Get the device (Basys3 has xc7a35t)
current_hw_device [get_hw_devices xc7a35t_0]
refresh_hw_device -update_hw_probes false [lindex [get_hw_devices xc7a35t_0] 0]

# Set the bitstream file (thermal MLP with baked-in weights)
set_property PROGRAM.FILE {vivado_gui/mlp_accel_basys3/mlp_accel_basys3.runs/impl_1/top_basys3.bit} [get_hw_devices xc7a35t_0]

# Program the device
puts "Programming Basys3 with thermal MLP bitstream..."
program_hw_devices [get_hw_devices xc7a35t_0]

# Verify
refresh_hw_device [lindex [get_hw_devices xc7a35t_0] 0]

puts "Programming complete!"
puts "The FPGA now has thermal human detection weights (1024->64->32->2)"
puts "Ready to test with: python run_thermal_test.py"

close_hw_target
disconnect_hw_server
close_hw_manager
