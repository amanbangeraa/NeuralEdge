import serial, time

PORT = "COM5"
BAUD = 115200

print(f"Opening {PORT} at {BAUD} baud...")
s = serial.Serial(PORT, BAUD, timeout=2)
time.sleep(0.5)

test_bytes = [0xA5, 0x01, 0xFF, 0x42]
all_passed = True

for b in test_bytes:
    s.reset_input_buffer()
    s.write(bytes([b]))
    resp = s.read(1)
    if resp and resp[0] == b:
        print(f"  PASS: sent 0x{b:02X}  got 0x{resp[0]:02X}")
    else:
        got = f"0x{resp[0]:02X}" if resp else "NO RESPONSE"
        print(f"  FAIL: sent 0x{b:02X}  got {got}")
        all_passed = False

s.close()
print()
print("Loopback OK — wiring and UART are good." if all_passed else "Loopback FAILED — check wiring on JA1/JA2/GND.")
