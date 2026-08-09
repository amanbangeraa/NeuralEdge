# NeuralEdge FPGA NPU Integration

This guide brings up the runtime-configurable FPGA NPU path:

- UART2 carries 64-byte command packets, activations, ACK bytes, DONE bytes, and output activations.
- SPI carries runtime int8 weights and int32 biases from the ESP32 to FPGA BRAM.
- The FPGA bitstream is fixed. Models are exported as full-int8 TFLite and are interpreted/offloaded layer-by-layer by the ESP32 transport code.

For the byte-level protocol, see `docs/FPGA_PROTOCOL.md`.

## Hardware Wiring

Connect ESP32 and Basys3 ground together. All signals are 3.3 V logic.

| ESP32 pin | Basys3 PMOD | Basys3 pin | Signal |
| --- | --- | --- | --- |
| GPIO25 | JA1 | J1 | UART TX to FPGA RX |
| GPIO26 | JA2 | L2 | UART RX from FPGA TX |
| GPIO14 | JA3 | J2 | SPI SCK |
| GPIO13 | JA4 | G2 | SPI MOSI |
| GPIO12 | JA7 | H1 | SPI MISO, unused in v1 |
| GPIO15 | JA8 | K2 | SPI CS_n |
| GND | GND | GND | Common ground |

## FPGA Build

Use the runtime NPU top and constraints:

```text
rtl/top_npu.v
rtl/uart/uart_rx.v
rtl/uart/uart_tx.v
rtl/spi/spi_slave.v
rtl/npu/cmd_parser.v
rtl/npu/sequencer.v
rtl/npu/npu_core.v
rtl/npu/requant.v
syn/basys3_npu.xdc
```

Set the Vivado top module to:

```text
top_npu
```

The top-level UART baud parameter defaults to `2_000_000`, matching `FPGA_UART_BAUD` in `firmware/include/config.h`.

## ESP32 Firmware Settings

The relevant defaults are in `firmware/include/config.h`:

```c
#define FPGA_UART_BAUD     2000000
#define FPGA_SPI_CLOCK_HZ  8000000
#define FPGA_SPI_MAX_TRANSFER_BYTES 4096
```

The SPI driver is implemented in:

```text
firmware/include/fpga_spi.h
firmware/src/fpga_spi.cpp
```

The low-level NPU offload transport is implemented in:

```text
firmware/include/fpga_offload.h
firmware/src/fpga_offload.cpp
```

`inference_engine_fpga_link_ready()` reports true when the legacy FPGA UART path or the NPU offload transport is initialized.

## Host Workflow

Train and export a full-int8 model:

```bash
python "host (1).py" train --model cnn
python "host (1).py" export --model cnn --quantize --int8-samples 100
```

Upload to the ESP32:

```bash
python "host (1).py" upload --ip <ESP32_IP> --model-path model_cnn_int8.tflite
```

Run inference:

```bash
python "host (1).py" infer --ip <ESP32_IP> --input "0.0,0.0,0.0"
```

Compare device output with a local TFLite reference:

```bash
python "host (1).py" verify \
  --ip <ESP32_IP> \
  --model-path model_cnn_int8.tflite \
  --input-file input_values.txt
```

If the active firmware backend returns only a class id, `verify` checks class agreement. If raw outputs are present, it also reports max and mean absolute difference.

## Current Verification

Static RTL lint for the NPU path:

```bash
verilator --lint-only -Wall -Wno-UNUSEDSIGNAL -Wno-SYNCASYNCNET \
  rtl/top_npu.v rtl/uart/uart_rx.v rtl/uart/uart_tx.v \
  rtl/spi/spi_slave.v \
  rtl/npu/cmd_parser.v rtl/npu/sequencer.v rtl/npu/npu_core.v rtl/npu/requant.v
```

Python host syntax check:

```bash
python -m py_compile "host (1).py"
```

End-to-end validation still requires programmed Basys3 and ESP32 hardware:

1. Program `top_npu`.
2. Flash the ESP32 firmware.
3. Confirm `/status` shows `fpga_link: true`.
4. Upload an int8 `.tflite`.
5. Run `verify` against the same input.
