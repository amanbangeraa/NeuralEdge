# ESP32 to FPGA UART: Simple Steps

Use this order:

1. Wire the boards.
2. Test simple UART loopback.
3. Test the real FPGA accelerator.

Do not skip the loopback test.

## 1. Connect The Pins

Connect only 3 wires:

| ESP32 pin | Basys3 pin | Meaning |
| --- | --- | --- |
| GPIO25 TX | JA1 | ESP32 sends data to FPGA |
| GPIO26 RX | JA2 | ESP32 receives data from FPGA |
| GND | GND | Common ground |

Wiring:

```text
ESP32 GPIO25 TX  ->  Basys3 JA1
ESP32 GPIO26 RX  <-  Basys3 JA2
ESP32 GND        --  Basys3 GND
```

Both boards use 3.3 V logic, so do not connect 5 V to these pins.

## 2. Use This XDC File

In Vivado, add this constraints file:

```text
syn/basys3.xdc
```

Important mappings inside that file:

```text
clk  -> W5   Basys3 100 MHz clock
btnC -> U18  reset button
JA1  -> J1   Basys3 JA1, receives from ESP32 GPIO25
JA2  -> L2   Basys3 JA2, sends to ESP32 GPIO26
```

## 3. First Test: Loopback

This test checks only UART communication.

### Add These Files In Vivado

```text
rtl/uart/uart_rx.v
rtl/uart/uart_tx.v
rtl/top_loopback_basys3.v
syn/basys3.xdc
```

Set top module:

```text
top_loopback_basys3
```

Then run:

1. Synthesis
2. Implementation
3. Generate bitstream
4. Program FPGA

### What Should Happen

If ESP32 sends one byte, FPGA sends the same byte back.

Example:

```text
ESP32 sends:  0xA5
FPGA returns: 0xA5
```

If this does not work, fix wiring or pin constraints before moving ahead.

## 4. ESP32 UART Settings

The ESP32 firmware should use:

```text
UART  : UART2
TX pin: GPIO25
RX pin: GPIO26
Baud  : 115200
Mode  : 8N1
```

This matches:

```c
#define FPGA_UART_NUM      UART_NUM_2
#define FPGA_UART_TX_PIN   25
#define FPGA_UART_RX_PIN   26
#define FPGA_UART_BAUD     115200
```

Upload and monitor ESP32:

```bash
pio run --target upload
pio device monitor
```

## 5. Second Test: Real Accelerator

Only do this after loopback works.

### Add These Files In Vivado

```text
rtl/uart/uart_rx.v
rtl/uart/uart_tx.v
rtl/mlp_accel.v
rtl/top_basys3.v
syn/basys3.xdc
```

Set top module:

```text
top_basys3
```

Then run:

1. Synthesis
2. Implementation
3. Generate bitstream
4. Program FPGA

## 6. Very Important: Send 1024 Bytes

Your current FPGA top starts the accelerator only after receiving 1024 bytes.

So the ESP32 descriptor must use:

```text
input_size = 1024
```

If ESP32 sends only 784 bytes, FPGA will keep waiting and ESP32 will time out.

Upload descriptor:

```bash
python host/host.py fpga-descriptor \
  --ip <ESP32_IP> \
  --name "thermal-mlp" \
  --input-size 1024 \
  --input-scale 1.0 \
  --input-zero-point 0 \
  --num-classes 2 \
  --labels no-human,human
```

Run one test inference:

```bash
python host/host.py infer \
  --ip <ESP32_IP> \
  --input "$(python -c "print(','.join(['0.0']*1024))")"
```

## 7. Expected Final Result

When everything is correct:

1. ESP32 sends 1024 bytes.
2. FPGA receives all bytes.
3. FPGA runs the MLP.
4. FPGA sends back one byte.
5. ESP32 shows class `0` or `1`.

## 8. If It Fails

Check these first:

1. ESP32 GND is connected to Basys3 GND.
2. ESP32 GPIO25 goes to Basys3 JA1.
3. ESP32 GPIO26 goes to Basys3 JA2.
4. Vivado uses `syn/basys3.xdc`.
5. Top module is correct.
6. Baud rate is `115200`.
7. Loopback works before accelerator test.
8. Accelerator input size is `1024`.
