# NeuralEdge

NeuralEdge is an ESP32 + Basys3 FPGA edge-inference project. The ESP32 provides Wi-Fi, a REST API, model storage, and runtime orchestration. The Basys3 FPGA implements a small neural-processing unit (NPU) that accelerates int8 layers over UART/SPI.

The repository contains firmware, RTL, host tools, training/export scripts, synthesis scripts, and example models for MNIST-style digit classification and thermal human detection.

## System Overview

```text
Host PC
  |  HTTP upload/infer/status
  v
ESP32 firmware
  |  UART commands + activations
  |  SPI weights/bias tensors
  v
Basys3 FPGA runtime NPU
  |  ACK/DONE/status/output bytes
  v
ESP32 returns JSON result to host
```

Main responsibilities:

- Host PC trains/exports models, uploads models or FPGA descriptors, and sends inference inputs.
- ESP32 stores `/model.tflite` or `/model.json` in LittleFS, exposes the web dashboard/API, and selects the best available inference backend.
- FPGA receives runtime commands, optional weights over SPI, activation bytes over UART, computes supported layers, and returns output bytes.

## Repository Layout

```text
firmware/                 ESP32 PlatformIO firmware
  include/config.h        Wi-Fi, LittleFS, UART/SPI, limits, feature flags
  src/main.cpp            Boot, filesystem, Wi-Fi, backend init, HTTP start
  src/http_server.cpp     Dashboard and REST API
  src/inference_engine.cpp Backend facade and routing
  src/fpga_offload.cpp    Runtime FPGA NPU command/transport layer
  src/tflite_graph.cpp    Lightweight TFLite FlatBuffer graph walker
  src/fpga_accel.cpp      Legacy UART-only FPGA accelerator driver
  src/fpga_spi.cpp        ESP32 SPI master for weight transfers
  src/model_descriptor.cpp JSON descriptor parser/persistence

rtl/                      Verilog FPGA designs
  top_npu.v               Runtime configurable NPU top-level
  npu/                    Command parser, sequencer, core, requantizer
  spi/                    SPI slave
  uart/                   UART RX/TX
  mlp_accel.v             Legacy fixed MLP accelerator
  top_basys3.v            Legacy Basys3 top-level

syn/                      Vivado constraints and build/program scripts
host/                     Python host-side CLI and demos
tools/                    Conversion helpers
training/                 MNIST and thermal training/quantization scripts
models/                   Example trained/exported models
assets/                   Sample images
```

## Hardware

Tested target hardware:

- ESP32 development board supported by PlatformIO `esp32dev`.
- Digilent Basys3 FPGA board with Artix-7 `xc7a35tcpg236-1`.
- PMOD JA connection between ESP32 and FPGA.

### ESP32 to Basys3 Wiring

The runtime NPU uses PMOD JA on Basys3:

| Signal | ESP32 pin | Basys3 PMOD | Direction |
| --- | --- | --- | --- |
| UART TX | GPIO25 | JA1 | ESP32 to FPGA UART RX |
| UART RX | GPIO26 | JA2 | FPGA UART TX to ESP32 |
| SPI SCK | GPIO14 | JA3 | ESP32 to FPGA |
| SPI MOSI | GPIO13 | JA4 | ESP32 to FPGA |
| SPI MISO | GPIO12 | JA7 | FPGA to ESP32 |
| SPI CS_n | GPIO15 | JA8 | ESP32 to FPGA |
| GND | GND | PMOD GND | common ground |

Important: both boards must share ground. Basys3 PMOD I/O is 3.3 V LVCMOS, compatible with typical ESP32 GPIO levels.

## Firmware Configuration

Edit `firmware/include/config.h` before flashing:

- `WIFI_SSID` / `WIFI_PASSWORD`: station-mode Wi-Fi credentials.
- `AP_SSID` / `AP_PASSWORD`: fallback access point if station connection fails.
- `MODEL_PATH`: LittleFS path for uploaded TFLite model, default `/model.tflite`.
- `DESCRIPTOR_PATH`: LittleFS path for legacy FPGA JSON descriptor, default `/model.json`.
- `MODEL_MAX_BYTES`: maximum uploaded model size, default 512 KB.
- `HTTP_PORT`: HTTP API port, default 80.
- `FPGA_UART_*`: UART2 pins, baud rate, buffer sizes, and timeout.
- `FPGA_SPI_*`: SPI host, pins, clock, and max transfer size.
- `ESP32_ENABLE_TFLITE`: optional compile flag for TensorFlow Lite Micro fallback; disabled by default.

Default firmware startup behavior:

1. Start serial at 115200 baud.
2. Mount LittleFS, formatting on mount failure.
3. Connect to configured Wi-Fi; if it cannot connect, start fallback AP mode.
4. Initialize inference backends.
5. If `/model.json` exists, load legacy FPGA descriptor first.
6. Otherwise, if `/model.tflite` exists, load the TFLite model and prefer FPGA offload.
7. Start the HTTP dashboard and REST API.

## ESP32 Firmware Build and Upload

Install PlatformIO, then run:

```bash
cd firmware
pio run
pio run --target upload
pio device monitor
```

Upload LittleFS data if you add files under a PlatformIO data directory:

```bash
cd firmware
pio run --target uploadfs
```

The firmware declares these Arduino dependencies in `firmware/platformio.ini`:

- AsyncTCP for ESP32.
- ESPAsyncWebServer.
- ArduinoJson.

## FPGA Build, Bitstream, and Programming

The runtime NPU bitstream is built with Vivado in batch mode:

```bash
vivado -mode batch -source syn/build_npu.tcl
```

Expected output:

```text
build_npu/top_npu.bit
```

Program the Basys3 through Vivado Hardware Manager or project scripts. The repository also includes programming/open scripts in `syn/`, including:

```bash
vivado -mode batch -source syn/program_basys3.tcl
vivado -mode batch -source syn/open_npu_in_vivado.tcl
```

The runtime NPU constraints are in `syn/basys3_npu.xdc`. Although the board clock is 100 MHz, the constraint targets a 20 ns period, so the design is closed for 50 MHz because of the current NPU multiplier/BRAM timing path.

## REST API

The ESP32 serves a simple web dashboard at:

```text
http://<ESP32_IP>/
```

### GET /status

Returns firmware/model/backend status.

Example:

```bash
curl http://<ESP32_IP>/status
```

Typical JSON fields:

```json
{
  "ok": true,
  "ready": true,
  "backend": "fpga_offload",
  "model_info": "...",
  "fpga_link": true
}
```

### POST /upload

Uploads either:

- a `.tflite` model as multipart form data, or
- a legacy FPGA JSON descriptor body.

TFLite upload example:

```bash
curl -F "model=@models/model_mlp_int8.tflite" http://<ESP32_IP>/upload
```

Legacy FPGA descriptor upload example:

```bash
curl -X POST http://<ESP32_IP>/upload \
  -H "Content-Type: application/json" \
  -d '{"name":"mnist-fpga","input_size":784,"input_scale":1.0,"input_zero_point":0,"num_classes":10,"labels":["0","1","2","3","4","5","6","7","8","9"]}'
```

### POST /infer

Runs inference. The request body must be raw little-endian `float32` values, not JSON.

Example with the host CLI:

```bash
python host/host.py infer --ip <ESP32_IP> --input "0.0,0.1,0.2"
```

The firmware body limit is 4096 bytes, so `/infer` accepts up to 1024 `float32` values per request.

Typical response:

```json
{
  "ok": true,
  "latency_us": 12345,
  "backend": "fpga_offload",
  "class_id": 7,
  "label": "7",
  "confidence": 0.91,
  "raw_outputs": [0.01, 0.02, 0.91]
}
```

### DELETE /model

Deletes the saved model/descriptor and resets inference state.

```bash
curl -X DELETE http://<ESP32_IP>/model
```

## Inference Backends

The firmware uses a backend facade in `firmware/src/inference_engine.cpp`.

### Runtime FPGA Offload Backend

This is the preferred `.tflite` path when the FPGA link is ready.

Flow:

1. ESP32 loads the full-int8 `.tflite` file from LittleFS.
2. `tflite_graph.cpp` manually walks FlatBuffer tables and tensors.
3. Float32 HTTP input is quantized to int8/uint8 according to tensor scale and zero point.
4. Supported layers are sent to the FPGA NPU using 64-byte UART command packets.
5. Weights/biases are sent through SPI when a layer needs them.
6. Activations are streamed over UART.
7. FPGA computes and returns output bytes.
8. ESP32 handles simple non-accelerated steps such as softmax and final argmax.

Supported TFLite operators include:

- `FULLY_CONNECTED`
- `DEPTHWISE_CONV_2D`
- `MAX_POOL_2D`
- `AVERAGE_POOL_2D`
- `RESHAPE`
- `SOFTMAX`
- limited graph handling for `ADD`

The offload path is intended for full-int8 models. Unsupported operators or unsupported tensor layouts can cause model load/run failure.

### Legacy FPGA Descriptor Backend

This path uses `/model.json` and the older UART-only accelerator interface.

Descriptor fields:

```json
{
  "name": "fpga-model",
  "input_size": 784,
  "input_scale": 1.0,
  "input_zero_point": 0,
  "num_classes": 10,
  "labels": ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]
}
```

Runtime behavior:

1. ESP32 receives raw float32 input.
2. Each value is quantized to uint8 using `round(x / input_scale + input_zero_point)`.
3. The byte vector is sent over UART to FPGA.
4. FPGA returns a single class byte.
5. ESP32 maps the class byte to the descriptor label.

### Optional TensorFlow Lite Micro Backend

If `ESP32_ENABLE_TFLITE` is enabled and TFLite Micro sources/libraries are available, the firmware can run a `.tflite` model locally on ESP32 as a fallback. This path loads the model into heap/PSRAM and uses a tensor arena defined by `TENSOR_ARENA_SIZE`.

## FPGA Runtime NPU Architecture

The runtime top-level is `rtl/top_npu.v`.

Key RTL blocks:

- `cmd_parser.v`: receives exactly 64 UART bytes, validates magic/version/op/checksum, and exposes decoded command fields.
- `sequencer.v`: protocol controller that sends ACK/NACK/DONE, controls SPI weight loading, streams input/output bytes, and starts the NPU core.
- `spi_slave.v`: receives weight and bias bytes from ESP32 SPI.
- `npu_core.v`: shared compute datapath for GEMM, depthwise convolution, max pool, and average pool.
- `requant.v`: applies integer requantization, zero-point adjustment, and activation clamp.
- `uart_rx.v` / `uart_tx.v`: serial link to ESP32.

Main NPU storage resources:

- Weight BRAM: 128 KB.
- Input activation BRAM: 64 KB.
- Output activation BRAM: 16 KB.
- Bias memory: 8 KB.

Supported hardware ops:

| Op | Purpose |
| --- | --- |
| GEMM | fully connected / matrix-vector layer |
| DWCONV | depthwise convolution |
| MAXPOOL | max pooling |
| AVGPOOL | average pooling |
| LOAD_WEIGHTS/control | weight-loading and protocol control |

## UART/SPI Protocol

The ESP32 sends a 64-byte command packet over UART.

Packet summary:

- Byte 0: magic, `0xA5`.
- Byte 1: version, `0x01`.
- Byte 2: operation code.
- Byte 3: flags.
- Bytes 4..62: dimensions, sizes, quantization parameters, padding, activation clamp, and reserved fields.
- Byte 63: XOR checksum.

Protocol status bytes:

| Byte | Meaning |
| --- | --- |
| `0x06` | ACK OK |
| `0x15` | NACK / error |
| `0x0D` | DONE |

Typical layer transaction:

1. ESP32 flushes UART RX.
2. ESP32 sends command packet.
3. FPGA validates packet and replies ACK or NACK.
4. If weights are expected, ESP32 sends weight/bias payload over SPI.
5. ESP32 streams input activation bytes over UART.
6. FPGA computes the layer.
7. ESP32 reads output activation bytes over UART.
8. FPGA sends DONE.

## Host CLI

Main host tool:

```bash
python host/host.py <command> [options]
```

Commands:

```bash
python host/host.py train --model mlp
python host/host.py train --model cnn
python host/host.py export --model mlp --quantize
python host/host.py export --model cnn --quantize
python host/host.py upload --ip <ESP32_IP> --model-path models/model_mlp_int8.tflite
python host/host.py fpga-descriptor --ip <ESP32_IP> --input-size 784 --num-classes 10 --labels 0,1,2,3,4,5,6,7,8,9
python host/host.py infer --ip <ESP32_IP> --input "0.0,0.1,0.2"
python host/host.py verify --ip <ESP32_IP> --model-path models/model_mlp_int8.tflite --input "0.0,0.1,0.2"
python host/host.py status --ip <ESP32_IP>
```

Install common Python dependencies as needed:

```bash
pip install requests numpy torch torchvision tensorflow onnx onnx2tf opencv-python pyserial
```

Only install heavy ML dependencies for training/export workflows. Upload/status/infer over Wi-Fi mainly need `requests` and `numpy`.

## Training and Model Export

### MNIST MLP Path

Standalone PyTorch training:

```bash
cd training
python train.py
python quantize.py
```

This trains a compact MLP:

```text
784 -> 64 -> 32 -> 10
```

Outputs:

- `training/weights/mlp_mnist.pt`
- fixed-point RTL hex files under `rtl/hex/` after quantization.

Host CLI training/export path:

```bash
python host/host.py train --model mlp
python host/host.py export --model mlp --quantize
```

Expected model artifacts are stored under `models/`, including `.pt`, `.onnx`, `.tflite`, and full-int8 `.tflite` variants.

### Thermal Human Detection Path

Thermal training uses 32x32 patches and a binary MLP:

```text
1024 -> 64 -> 32 -> 2
```

Prepare data, train, and quantize:

```bash
python training/thermal/prepare_dataset.py --llvip_dir /path/to/LLVIP
python training/thermal/train_thermal.py
python training/thermal/quantize_thermal.py
```

The repository also includes `tools/thermal_to_tflite.py` for converting thermal models to TFLite.

## Demo Scripts

### Wi-Fi Image Folder Inference

`host/infer_folder.py` preprocesses images by center-cropping, converting to grayscale, resizing to 32x32, normalizing to float32, and posting to `/infer`.

Before use, update the hardcoded ESP32 URL in the script or modify it to accept an argument.

```bash
python host/infer_folder.py assets/sample_images
```

### Direct Serial Webcam Digit Demo

This bypasses the ESP32 REST API and talks to a legacy UART FPGA accelerator directly:

```bash
python host/webcam_detect.py --port /dev/ttyUSB0 --baud 115200
```

Controls:

- Space: run inference on the current frame.
- Q: quit.

### Direct Serial Thermal Demo

This also targets the legacy UART-only accelerator directly:

```bash
python host/thermal_detect.py --port /dev/ttyUSB0 --image path/to/thermal.jpg
python host/thermal_detect.py --port /dev/ttyUSB0 --folder path/to/images
python host/thermal_detect.py --port /dev/ttyUSB0
```

## End-to-End Quick Start

1. Build the FPGA runtime NPU bitstream:

```bash
vivado -mode batch -source syn/build_npu.tcl
```

2. Program `build_npu/top_npu.bit` to Basys3.

3. Wire ESP32 to Basys3 PMOD JA as shown in this README.

4. Configure Wi-Fi and pins in `firmware/include/config.h`.

5. Build and flash ESP32 firmware:

```bash
cd firmware
pio run --target upload
pio device monitor
```

6. Find the ESP32 IP address from the serial monitor.

7. Upload a full-int8 model:

```bash
python host/host.py upload --ip <ESP32_IP> --model-path models/model_mlp_int8.tflite
```

8. Check status:

```bash
python host/host.py status --ip <ESP32_IP>
```

9. Run inference:

```bash
python host/host.py infer --ip <ESP32_IP> --input "0.0,0.0,0.0"
```

For real MNIST input, pass the full flattened input vector expected by the model.

## Known Caveats

- `/infer` accepts raw little-endian float32 bytes, not JSON arrays.
- Runtime FPGA offload expects compatible full-int8 TFLite graphs and only supports a limited operator set.
- The default `/infer` body limit is 4096 bytes, which limits inputs to 1024 float32 values.
- The runtime NPU Vivado constraint targets 50 MHz timing even though Basys3 supplies a 100 MHz board clock.
- `tools/make_int8.py` should be reviewed before relying on it: the PyTorch model shape in that file appears to differ from the Keras conversion shape.
- `host/infer_folder.py` currently has a hardcoded ESP32 IP address.
- Wi-Fi credentials in `firmware/include/config.h` are plaintext and should be changed before sharing firmware.

## Troubleshooting

- ESP32 starts AP mode: check `WIFI_SSID` and `WIFI_PASSWORD`, then reset the ESP32.
- `backend` is not `fpga_offload`: check FPGA bitstream, UART/SPI wiring, common ground, and baud rate.
- Upload fails: check `MODEL_MAX_BYTES`, LittleFS mount logs, and available ESP32 memory.
- Inference times out: verify Basys3 is programmed, PMOD JA wiring is correct, and FPGA UART baud matches firmware.
- NACK from FPGA: command packet failed validation or requested dimensions/sizes exceed supported hardware limits.
- Wrong labels: verify descriptor labels or TFLite output tensor order.

## License

See `LICENSE`.
