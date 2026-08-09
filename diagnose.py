"""
diagnose.py - Step by step FPGA inference trace
Run AFTER reprogramming the FPGA bitstream.
"""
import requests, struct, numpy as np, json, time
from PIL import Image

IP = '10.26.250.44'

def get(url, **kw):
    return requests.get(f'http://{IP}{url}', timeout=5, **kw)

def post(url, **kw):
    return requests.post(f'http://{IP}{url}', timeout=20, **kw)

print("=" * 60)
print("STEP 1: Check ESP32 status")
r = get('/status')
s = r.json()
print(json.dumps(s, indent=2))
print()

print("=" * 60)
print("STEP 2: FPGA PING (does FPGA respond at all?)")
r = get('/ping_fpga')
p = r.json()
print(json.dumps(p, indent=2))
if not p.get('ok'):
    print("FPGA NOT RESPONDING - reprogram bitstream first!")
    exit(1)
print()

print("=" * 60)
print("STEP 3: Upload model (triggers FPGA RESET + PING)")
with open('model_thermal_int8.tflite', 'rb') as f:
    r = post('/upload', files={'file': ('model.tflite', f, 'application/octet-stream')})
u = r.json()
print(json.dumps(u, indent=2))
print()

print("=" * 60)
print("STEP 4: FPGA PING again (after RESET)")
r = get('/ping_fpga')
p = r.json()
print(json.dumps(p, indent=2))
print()

print("=" * 60)
print("STEP 5: Single inference - 190001.jpg")
img = Image.open('190001.jpg').convert('L').resize((32, 32))
pixels = np.array(img, dtype=np.float32).flatten() / 255.0
print(f"  Input: 1024 floats, min={pixels.min():.3f} max={pixels.max():.3f} mean={pixels.mean():.3f}")

data = struct.pack('1024f', *pixels.tolist())
print(f"  Sending {len(data)} bytes to /infer ...")
t0 = time.time()
r = post('/infer', data=data)
elapsed = (time.time() - t0) * 1000
print(f"  HTTP took {elapsed:.0f} ms")
print(f"  Status: {r.status_code}")
print(f"  Response: {r.text}")
print()

print("=" * 60)
print("STEP 6: FPGA PING after inference attempt (is FPGA still alive?)")
r = get('/ping_fpga')
print(json.dumps(r.json(), indent=2))
