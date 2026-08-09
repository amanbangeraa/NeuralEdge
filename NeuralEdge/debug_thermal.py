"""
debug_thermal.py — Upload model, run one inference, capture serial debug output.
Usage: python debug_thermal.py
"""
import serial, time, struct, threading, requests, sys
import numpy as np
from PIL import Image

IP      = '10.26.250.44'
PORT    = 'COM5'
BAUD    = 115200
MODEL   = 'model_thermal_int8.tflite'
IMAGE   = '190001.jpg'   # expected: human

serial_lines = []
stop_serial  = threading.Event()

def serial_reader():
    try:
        s = serial.Serial(PORT, BAUD, timeout=0.5)
        while not stop_serial.is_set():
            line = s.readline().decode('utf-8', errors='replace').strip()
            if line:
                serial_lines.append(line)
                print(f'[UART] {line}')
        s.close()
    except Exception as e:
        print(f'[UART error] {e}')

t = threading.Thread(target=serial_reader, daemon=True)
t.start()

# Wait until ESP32 is up — try both STA and AP IPs
print('Waiting for ESP32 to come online...')
active_ip = None
for _ in range(40):
    for candidate in ['10.26.250.44', '192.168.4.1']:
        try:
            r = requests.get(f'http://{candidate}/status', timeout=2)
            if r.status_code == 200:
                active_ip = candidate
                break
        except Exception:
            pass
    if active_ip:
        break
    time.sleep(2)
else:
    print('ESP32 did not come online in time')
    stop_serial.set(); sys.exit(1)

IP = active_ip
print(f'ESP32 ready at {IP}.')

# Step 1: upload model
print(f'\n--- Uploading {MODEL} ---')
with open(MODEL, 'rb') as f:
    r = requests.post(f'http://{IP}/upload',
                      files={'file': (MODEL, f, 'application/octet-stream')},
                      timeout=30)
print(f'Upload: {r.status_code} {r.text}')
time.sleep(1)

# Step 2: run inference with the test image
print(f'\n--- Running inference on {IMAGE} ---')
img    = Image.open(IMAGE).convert('L').resize((32, 32))
pixels = np.array(img, dtype=np.float32).flatten() / 255.0
data   = struct.pack('1024f', *pixels.tolist())

try:
    r = requests.post(f'http://{IP}/infer', data=data, timeout=30)
    print(f'Infer:  {r.status_code} {r.text}')
except Exception as e:
    print(f'Infer error: {e}')

time.sleep(2)  # let FPGA finish and serial drain

stop_serial.set()
t.join(timeout=2)

print('\n--- Serial log ---')
for l in serial_lines:
    print(l)
