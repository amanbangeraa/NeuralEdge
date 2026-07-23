# Basys3 NPU Accelerator Protocol & Command ABI

This document defines the wire protocol and command ABI between the ESP32 host/runtime and the Basys3 FPGA soft-NPU accelerator.

## Wire Physical Layer
- **Interface**: UART2 (ESP32 GPIO25 TX -> FPGA RX, ESP32 GPIO26 RX <- FPGA TX)
- **Baud Rate**: 2,000,000 baud
- **Format**: 8N1 (8 data bits, no parity, 1 stop bit)
- **Secondary Data Channel**: SPI (HSPI at 8 MHz for weight loading into BRAM)

## Protocol State Machine (`cmd_parser.v`)
1. **IDLE**: Waiting for command opcode byte.
2. **HEADER**: Reading layer dimensions, data length, and layer parameters.
3. **WEIGHT_STREAM**: Receiving weight matrix over SPI or UART into BRAM.
4. **BIAS_STREAM**: Receiving bias vector into BRAM.
5. **ACTIVATION_STREAM**: Receiving input vector over UART.
6. **COMPUTE**: `sequencer.v` triggers `npu_core.v` matrix-vector MAC execution.
7. **REQUANTIZE**: `requant.v` scales fixed-point accumulator back to uint8/int8 output.
8. **TRANSMIT_RESPONSE**: Transmits 1-byte class index (or output tensor vector) back over UART.

## `FpgaNpuCommand` Packet ABI

```
+-------------------+-------------------+-------------------+-------------------+
|  Opcode (1 Byte)  |  Layer ID (1 Byte)|  Input Size (2B)  | Output Size (2B)  |
+-------------------+-------------------+-------------------+-------------------+
|               Quantization Scale (4 Bytes Float32 LE)                         |
+-------------------------------------------------------------------------------+
|               Quantization Zero-Point (4 Bytes Int32 LE)                      |
+-------------------------------------------------------------------------------+
|               Payload (Input Activations / Weights / Biases)                  |
+-------------------------------------------------------------------------------+
```

### Opcodes
- `0x01`: `CMD_INIT_LAYER` - Set layer dimensions and quantization parameters.
- `0x02`: `CMD_WRITE_WEIGHTS` - Stream weight parameters into BRAM.
- `0x03`: `CMD_WRITE_BIAS` - Stream bias parameters into BRAM.
- `0x04`: `CMD_RUN_INFERENCE` - Send input activations and execute MAC computation.
- `0x05`: `CMD_PING` - Echo handshake test (`0xA5`).

## Compatibility & Compiler Target (NEBIN)
Future compiler pipeline targets:
1. `TFLite/ONNX` -> `NEBIN Compiler`
2. Generates binary bitstream/weights + `NEBIN` execution schedule.
3. Firmware `nebin_loader` streams lowering plans directly to `cmd_parser.v`.
