// fpga_accel.cpp — UART legacy stub (no longer used)
//
// The UART2 transport has been replaced by the full-SPI spi_transport.
// This file is kept so that any lingering references compile, but all
// functions are no-ops.  fpga_offload.cpp / fpga_spi.cpp handle
// everything now.
#include "fpga_accel.h"

void fpga_accel_init()                                      {}
bool fpga_accel_ready()                                     { return false; }
bool fpga_accel_send_input(const uint8_t*, size_t)          { return false; }
bool fpga_accel_read_class(uint8_t*, uint32_t)              { return false; }
void fpga_accel_flush_rx()                                  {}
bool fpga_accel_ping()                                      { return false; }
